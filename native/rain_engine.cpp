// RainDetector native engine (C++17).
// The interface is React/TypeScript; this process owns the rain data: the reading
// queues, smoothing, level classification, trend analysis and advisories.
// It emits one JSON line per reading. server/rainEngine.ts runs it with --listen
// and streams its output to the dashboard.
//
// Each reading comes from the first available source:
//   1. a hardware rain sensor (READING commands, while they keep arriving)
//   2. live weather (REAL_SYNC: follows the observed rain rate, no added noise)
//   3. storm test (SIMULATION: synthetic storms with simulated sensor noise)
//
// With --listen the engine reads one command per line on stdin:
//   MODE SIMULATION | MODE REAL_SYNC   switch between live weather and the storm test
//   BASELINE <0-100>                   live-weather intensity to follow in REAL_SYNC
//   READING <0-100>                    one reading from a hardware rain sensor
// and exits when stdin closes (i.e. when the parent server stops).

#include <algorithm>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <ctime>
#include <deque>
#include <iomanip>
#include <iostream>
#include <mutex>
#include <optional>
#include <random>
#include <sstream>
#include <string>
#include <thread>
#include <utility>
#include <vector>

namespace {

constexpr double kTickIntervalMs = 3000.0;
constexpr std::size_t kHistoryMax = 1200;
constexpr std::size_t kDebounceWindow = 5;
constexpr double kMomentumDecay = 0.85;
constexpr double kBaseDriftScale = 1.2;
constexpr double kNoiseScale = 1.5;
constexpr double kLiveFollowRate = 0.2;   // share of the gap to the live value closed per tick
constexpr int kSensorStaleTicks = 10;      // sensor counts as connected for 10 ticks (30 s) after a reading
constexpr double kPi = 3.14159265358979323846;

struct Level {
  std::string key;
  std::string label;
  std::string color;
  double max;
};

const Level kNoRain{"NO_RAIN", "No Rain", "#22c55e", 15.0};
const Level kLight{"LIGHT", "Light", "#eab308", 40.0};
const Level kModerate{"MODERATE", "Moderate", "#f97316", 65.0};
const Level kHeavy{"HEAVY", "Heavy", "#ef4444", 100.0};

const Level& classify(double intensity) {
  if (intensity < kNoRain.max) return kNoRain;
  if (intensity < kLight.max) return kLight;
  if (intensity < kModerate.max) return kModerate;
  return kHeavy;
}

int levelIndex(const std::string& key) {
  if (key == "NO_RAIN") return 0;
  if (key == "LIGHT") return 1;
  if (key == "MODERATE") return 2;
  if (key == "HEAVY") return 3;
  return 0;
}

double clamp(double value, double low, double high) {
  return std::min(high, std::max(low, value));
}

std::string jsonEscape(const std::string& value) {
  std::string output;
  output.reserve(value.size() + 8);
  for (const char character : value) {
    switch (character) {
      case '"': output += "\\\""; break;
      case '\\': output += "\\\\"; break;
      case '\n': output += "\\n"; break;
      case '\r': output += "\\r"; break;
      case '\t': output += "\\t"; break;
      default: output += character; break;
    }
  }
  return output;
}

std::string isoNow() {
  const auto now = std::chrono::system_clock::now();
  const std::time_t time = std::chrono::system_clock::to_time_t(now);
  std::tm utc{};
#if defined(_WIN32)
  gmtime_s(&utc, &time);
#else
  gmtime_r(&time, &utc);
#endif
  std::ostringstream stream;
  stream << std::put_time(&utc, "%Y-%m-%dT%H:%M:%SZ");
  return stream.str();
}

std::string number(double value, int precision = 2) {
  std::ostringstream stream;
  stream << std::fixed << std::setprecision(precision) << value;
  return stream.str();
}

struct Reading {
  std::string timestamp;
  double raw{};
  double smoothed{};
  const Level* level{&kNoRain};
  bool stormActive{false};
  std::string syncMode{"REAL_SYNC"};
  double realBaseline{};
};

struct Event {
  std::string id;
  std::string timestamp;
  std::string deviceId;
  std::string deviceName;
  std::string icon;
  std::string message;
  std::string type;
  std::string voiceAlert;
};

struct Advisory {
  std::string id;
  std::string name;
  std::string icon;
  int triggerIndex;
  std::string activeState;
  std::string inactiveState;
  std::string activeAdvice;
  std::string clearedAdvice;
  std::string voiceAlert;
  bool active{false};
};

class RainEngine {
 public:
  explicit RainEngine(std::string mode, double baseline)
      : mode_(std::move(mode)), realBaseline_(clamp(baseline, 0.0, 100.0)),
        random_(std::random_device{}()), unit_(0.0, 1.0) {
    advisories_ = {
        {"umbrella", "Carry Umbrella", "umbrella", 1, "RECOMMENDED", "NOT NEEDED",
         "Carry an umbrella if heading outdoors", "No umbrella needed — clear skies",
         "Light rain detected. Please carry an umbrella if heading outside."},
        {"windows", "Close All Windows", "windows", 2, "ACTION REQUIRED", "SAFE TO OPEN",
         "Close home & balcony windows immediately", "Safe to open windows for ventilation",
         "Attention! Heavy rain detected. Please close all home windows immediately."},
        {"laundry", "Bring Laundry In", "laundry", 1, "BRING INDOORS", "SAFE OUTDOORS",
         "Bring wet clothes inside off the line", "Outdoor clothesline clear",
         "Rain expected. Please bring outdoor clothes inside."},
        {"driving", "Drive With Caution", "driving", 3, "HIGH RISK", "NORMAL ROADS",
         "Slippery roads & reduced visibility", "Normal driving conditions",
         "Warning! Heavy rainfall causing slippery roads. Drive with extreme caution."},
    };
  }

  void setMode(const std::string& mode) {
    const std::string next = mode == "SIMULATION" ? "SIMULATION" : "REAL_SYNC";
    if (next == mode_) return;
    mode_ = next;
    // Switching to simulation kicks off a storm straight away so the change is visible;
    // switching back lets any running storm wind down toward the live baseline.
    if (mode_ == "SIMULATION" && !stormActive_) startStorm();
    if (mode_ == "REAL_SYNC" && stormActive_) endStorm();
  }

  void setBaseline(double baseline) { realBaseline_ = clamp(baseline, 0.0, 100.0); }

  // A reading from a physical rain sensor (0–100). While readings keep arriving they drive the
  // engine directly; if the sensor goes quiet for kSensorStaleTicks the engine falls back to its mode.
  void setSensorReading(double value) {
    sensorValue_ = clamp(value, 0.0, 100.0);
    sensorAge_ = 0;
  }

  bool sensorActive() const { return sensorAge_ < kSensorStaleTicks; }

  Reading tick() {
    std::string source = mode_;
    double raw = 0.0;
    if (sensorActive()) {
      // Hardware sensor: its value is the raw reading; the queue window below does the smoothing.
      raw = sensorValue_;
      trueIntensity_ = sensorValue_;
      momentum_ = 0.0;
      ++sensorAge_;
      source = "SENSOR";
    } else if (mode_ == "SIMULATION") {
      // Storm test: synthetic storms with simulated sensor noise.
      advanceSimulation();
      momentum_ = clamp(momentum_ * kMomentumDecay, -8.0, 8.0);
      trueIntensity_ = clamp(trueIntensity_ + momentum_, 0.0, 100.0);
      raw = clamp(trueIntensity_ + gaussianNoise(), 0.0, 100.0);
    } else {
      // Live weather: move a fixed share of the way to the observed value each tick. No random
      // noise is added and nothing overshoots, so the reading always reflects the real data.
      momentum_ = 0.0;
      trueIntensity_ = clamp(trueIntensity_ + (realBaseline_ - trueIntensity_) * kLiveFollowRate, 0.0, 100.0);
      raw = trueIntensity_;
    }
    rawHistory_.push_back(raw);
    if (rawHistory_.size() > kHistoryMax) rawHistory_.erase(rawHistory_.begin());

    const std::size_t start = rawHistory_.size() > kDebounceWindow
                                  ? rawHistory_.size() - kDebounceWindow
                                  : 0;
    double total = 0.0;
    for (std::size_t index = start; index < rawHistory_.size(); ++index) total += rawHistory_[index];
    const double smoothed = total / static_cast<double>(rawHistory_.size() - start);
    smoothedHistory_.push_back(smoothed);
    if (smoothedHistory_.size() > kHistoryMax) smoothedHistory_.erase(smoothedHistory_.begin());

    Reading reading{isoNow(), raw, smoothed, &classify(smoothed), stormActive_, source, realBaseline_};
    lastReading_ = reading;
    return reading;
  }

  std::vector<Event> processAdvisories(const Reading& reading) {
    const int currentIndex = levelIndex(reading.level->key);
    std::vector<Event> events;
    for (auto& advisory : advisories_) {
      if (currentIndex >= advisory.triggerIndex && !advisory.active) {
        advisory.active = true;
        clearTicks_ = 0;
        events.push_back(makeEvent(advisory, advisory.activeAdvice, "action", advisory.voiceAlert));
      } else if (currentIndex < advisory.triggerIndex && advisory.active) {
        if (currentIndex == 0 || currentIndex == 1) ++clearTicks_;
        if (clearTicks_ >= 3) {
          advisory.active = false;
          events.push_back(makeEvent(advisory, advisory.clearedAdvice, "reverse",
                                     advisory.name + " status: " + advisory.clearedAdvice));
        }
      }
    }
    if (currentIndex >= 2) clearTicks_ = 0;
    return events;
  }

  std::string trendJson() const {
    if (smoothedHistory_.size() < 2) {
      return R"({"direction":"STABLE","slope":0,"message":"Collecting enough readings for a trend."})";
    }
    const std::size_t count = std::min<std::size_t>(20, smoothedHistory_.size());
    const std::size_t start = smoothedHistory_.size() - count;
    const double meanX = (static_cast<double>(count) - 1.0) / 2.0;
    double meanY = 0.0;
    for (std::size_t i = 0; i < count; ++i) meanY += smoothedHistory_[start + i];
    meanY /= static_cast<double>(count);
    double numerator = 0.0;
    double denominator = 0.0;
    for (std::size_t i = 0; i < count; ++i) {
      const double x = static_cast<double>(i) - meanX;
      numerator += x * (smoothedHistory_[start + i] - meanY);
      denominator += x * x;
    }
    const double slope = denominator == 0.0 ? 0.0 : numerator / denominator;
    const std::string direction = slope > 0.45 ? "INTENSIFYING" : slope < -0.45 ? "CLEARING" : "STABLE";
    const std::string message = direction == "INTENSIFYING"
                                    ? "Rain intensity is building."
                                    : direction == "CLEARING" ? "Rain intensity is easing."
                                                               : "Rain intensity is holding steady.";
    return "{\"direction\":\"" + direction + "\",\"slope\":" + number(slope, 3) +
           ",\"message\":\"" + message + "\"}";
  }

  std::string deviceStatesJson() const {
    std::string output = "[";
    for (std::size_t i = 0; i < advisories_.size(); ++i) {
      const auto& advisory = advisories_[i];
      if (i) output += ",";
      output += "{\"id\":\"" + advisory.id + "\",\"name\":\"" + advisory.name +
                "\",\"icon\":\"" + advisory.icon + "\",\"state\":\"" +
                (advisory.active ? "active" : "inactive") + "\",\"statusLabel\":\"" +
                (advisory.active ? advisory.activeState : advisory.inactiveState) +
                "\",\"adviceText\":\"" +
                jsonEscape(advisory.active ? advisory.activeAdvice : advisory.clearedAdvice) +
                "\",\"voiceAlert\":\"" + jsonEscape(advisory.voiceAlert) + "\"}";
    }
    return output + "]";
  }

  std::string statsJson() const {
    const double peak = smoothedHistory_.empty()
                            ? 0.0
                            : *std::max_element(smoothedHistory_.begin(), smoothedHistory_.end());
    return "{\"peak\":" + number(peak) + ",\"totalReadings\":" +
           std::to_string(smoothedHistory_.size()) + ",\"currentLevel\":\"" +
           (lastReading_ ? lastReading_->level->label : "No Rain") + "\",\"currentSmoothed\":" +
           number(lastReading_ ? lastReading_->smoothed : 0.0) +
           ",\"syncMode\":\"" + mode_ + "\",\"sensorConnected\":" + (sensorActive() ? "true" : "false") +
           ",\"realBaseline\":" + number(realBaseline_, 1) + "}";
  }

  std::string eventsJson(const std::vector<Event>& events) const {
    std::string output = "[";
    for (std::size_t i = 0; i < events.size(); ++i) {
      const auto& event = events[i];
      if (i) output += ",";
      output += "{\"id\":\"" + event.id + "\",\"timestamp\":\"" + event.timestamp +
                "\",\"deviceId\":\"" + event.deviceId + "\",\"deviceName\":\"" +
                event.deviceName + "\",\"icon\":\"" + event.icon + "\",\"message\":\"" +
                jsonEscape(event.message) + "\",\"type\":\"" + event.type +
                "\",\"voiceAlert\":\"" + jsonEscape(event.voiceAlert) + "\"}";
    }
    return output + "]";
  }

  std::string updateJson(const Reading& reading, const std::vector<Event>& events) const {
    return std::string("{\"type\":\"SENSOR_UPDATE\",\"reading\":{") +
           "\"timestamp\":\"" + reading.timestamp + "\",\"raw\":" + number(reading.raw) +
           ",\"smoothed\":" + number(reading.smoothed) + ",\"level\":{\"key\":\"" +
           reading.level->key + "\",\"label\":\"" + reading.level->label + "\",\"color\":\"" +
           reading.level->color + "\",\"max\":" + number(reading.level->max, 0) +
           "},\"stormActive\":" + (reading.stormActive ? "true" : "false") +
           ",\"syncMode\":\"" + reading.syncMode + "\",\"realBaseline\":" +
           number(reading.realBaseline, 1) + "},\"trend\":" + trendJson() +
           ",\"newEvents\":" + eventsJson(events) + ",\"deviceStates\":" + deviceStatesJson() +
           ",\"stats\":" + statsJson() + "}";
  }

 private:
  double gaussianNoise() {
    const double u1 = std::max(1e-9, unit_(random_));
    const double u2 = unit_(random_);
    return std::sqrt(-2.0 * std::log(u1)) * std::cos(2.0 * kPi * u2) * kNoiseScale;
  }

  void startStorm() {
    stormActive_ = true;
    stormTarget_ = 45.0 + unit_(random_) * 55.0;
    stormPhase_ = 0;
    stormHoldTicks_ = 3 + static_cast<int>(unit_(random_) * 8.0);
  }

  void endStorm() {
    stormActive_ = false;
    stormPhase_ = 0;
    momentum_ = momentum_ < 0.0 ? momentum_ : -0.5;
  }

  void advanceSimulation() {
    if (stormActive_) {
      if (stormPhase_ == 0) {
        const double gap = stormTarget_ - trueIntensity_;
        momentum_ += gap * 0.15;
        if (trueIntensity_ >= stormTarget_ * 0.95) stormPhase_ = 1;
      } else if (stormPhase_ == 1) {
        momentum_ += (stormTarget_ - trueIntensity_) * 0.05;
        if (--stormHoldTicks_ <= 0) stormPhase_ = 2;
      } else {
        momentum_ -= 0.4;
        if (trueIntensity_ <= 8.0) endStorm();
      }
    } else {
      if (unit_(random_) < 0.004) startStorm();
      if (trueIntensity_ > 5.0 && unit_(random_) < 0.006) momentum_ -= 2.0;
      momentum_ += (unit_(random_) - 0.52) * kBaseDriftScale;
    }
  }

  Event makeEvent(const Advisory& advisory, const std::string& message, const std::string& type,
                  const std::string& voiceAlert) {
    const auto now = std::chrono::high_resolution_clock::now().time_since_epoch().count();
    return {std::to_string(now), isoNow(), advisory.id, advisory.name, advisory.icon, message, type, voiceAlert};
  }

  std::string mode_;
  double realBaseline_{};
  double trueIntensity_{5.0};
  double momentum_{};
  bool stormActive_{false};
  double stormTarget_{};
  int stormPhase_{0};
  int stormHoldTicks_{};
  int clearTicks_{};
  double sensorValue_{};
  int sensorAge_{kSensorStaleTicks};
  std::mt19937 random_;
  std::uniform_real_distribution<double> unit_;
  std::vector<double> rawHistory_;
  std::vector<double> smoothedHistory_;
  std::vector<Advisory> advisories_;
  std::optional<Reading> lastReading_;
};

int parseInt(const char* value, int fallback) {
  try {
    return std::max(0, std::stoi(value));
  } catch (...) {
    return fallback;
  }
}

double parseDouble(const char* value, double fallback) {
  try {
    return std::stod(value);
  } catch (...) {
    return fallback;
  }
}

// Commands arriving on stdin, filled by a reader thread and drained by the tick loop.
struct CommandQueue {
  std::mutex mutex;
  std::condition_variable ready;
  std::deque<std::string> lines;
  bool closed{false};
};

void readCommands(CommandQueue& queue) {
  std::string line;
  while (std::getline(std::cin, line)) {
    {
      std::lock_guard<std::mutex> lock(queue.mutex);
      queue.lines.push_back(line);
    }
    queue.ready.notify_one();
  }
  {
    std::lock_guard<std::mutex> lock(queue.mutex);
    queue.closed = true;
  }
  queue.ready.notify_one();
}

void applyCommand(RainEngine& engine, const std::string& line) {
  std::istringstream stream(line);
  std::string command;
  stream >> command;
  if (command == "MODE") {
    std::string mode;
    stream >> mode;
    engine.setMode(mode);
  } else if (command == "BASELINE") {
    double baseline = 0.0;
    if (stream >> baseline) engine.setBaseline(baseline);
  } else if (command == "READING") {
    double value = 0.0;
    if (stream >> value) engine.setSensorReading(value);
  }
}

}  // namespace

int main(int argc, char** argv) {
  std::string mode = "REAL_SYNC";
  double baseline = 0.0;
  int ticks = 1;
  int intervalMs = static_cast<int>(kTickIntervalMs);
  bool listen = false;

  for (int index = 1; index < argc; ++index) {
    const std::string argument = argv[index];
    if (argument == "--mode" && index + 1 < argc) mode = argv[++index];
    if (argument == "--baseline" && index + 1 < argc) baseline = parseDouble(argv[++index], 0.0);
    if (argument == "--ticks" && index + 1 < argc) ticks = parseInt(argv[++index], 1);
    if (argument == "--interval-ms" && index + 1 < argc) intervalMs = parseInt(argv[++index], 3000);
    if (argument == "--listen") listen = true;
  }

  if (mode != "SIMULATION") mode = "REAL_SYNC";
  RainEngine engine(mode, baseline);
  std::cout << "{\"type\":\"NATIVE_ENGINE_READY\",\"language\":\"C++17\",\"contract\":\"SENSOR_UPDATE\",\"mode\":\"" << mode << "\"}" << std::endl;

  CommandQueue queue;
  if (listen) std::thread(readCommands, std::ref(queue)).detach();

  for (int tick = 0; ticks == 0 || tick < ticks; ++tick) {
    const Reading reading = engine.tick();
    const auto events = engine.processAdvisories(reading);
    std::cout << engine.updateJson(reading, events) << std::endl;
    if (ticks != 0 && tick + 1 >= ticks) break;

    if (!listen) {
      std::this_thread::sleep_for(std::chrono::milliseconds(intervalMs));
      continue;
    }

    // Wait for the next tick, waking early when a command arrives so the
    // dashboard sees a mode change right away.
    std::deque<std::string> pending;
    bool closed = false;
    {
      std::unique_lock<std::mutex> lock(queue.mutex);
      queue.ready.wait_for(lock, std::chrono::milliseconds(intervalMs),
                           [&queue] { return !queue.lines.empty() || queue.closed; });
      pending.swap(queue.lines);
      closed = queue.closed;
    }
    for (const auto& line : pending) applyCommand(engine, line);
    if (closed) break;
  }
  return 0;
}
