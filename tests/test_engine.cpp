// Automated tests for native/rain_engine.cpp. Build: g++ -std=c++17 -O2 -pthread -I native tests/test_engine.cpp -o tests/test_engine
#include <algorithm>
#include <deque>
#include <mutex>
#include <condition_variable>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <ctime>
#include <iomanip>
#include <iostream>
#include <optional>
#include <random>
#include <sstream>
#include <string>
#include <thread>
#include <utility>
#include <vector>
#define private public
#define main engine_main
#include "rain_engine.cpp"
#undef private
#undef main
#include <cassert>
#include <chrono>

static int passed = 0, total = 0;
void report(const std::string& id, const std::string& desc, const std::string& actual, bool ok) {
  ++total; if (ok) ++passed;
  std::cout << id << " | " << desc << " | " << actual << " | " << (ok ? "PASS" : "FAIL") << "\n";
}

int main() {
  // T1 classification boundaries (linear search over threshold array)
  {
    std::string out; bool ok = true;
    double vals[] = {0, 14.99, 15, 39.99, 40, 64.99, 65, 100};
    const char* exp[] = {"NO_RAIN","NO_RAIN","LIGHT","LIGHT","MODERATE","MODERATE","HEAVY","HEAVY"};
    for (int i = 0; i < 8; ++i) { out += classify(vals[i]).key + " "; ok &= classify(vals[i]).key == exp[i]; }
    report("T1", "Boundary classification", out, ok);
  }
  // T2 trend on empty queue
  {
    RainEngine e("REAL_SYNC", 0);
    std::string t = e.trendJson();
    report("T2", "Trend with empty history", t.substr(0, 40), t.find("Collecting") != std::string::npos);
  }
  // T3 smoothing = mean of last 5 raw readings (sliding window)
  {
    RainEngine e("REAL_SYNC", 30);
    Reading r{};
    for (int i = 0; i < 9; ++i) r = e.tick();
    double s = 0; for (size_t i = e.rawHistory_.size() - 5; i < e.rawHistory_.size(); ++i) s += e.rawHistory_[i];
    s /= 5;
    report("T3", "Smoothed = mean of last 5 raw", number(r.smoothed) + " vs " + number(s), std::fabs(s - r.smoothed) < 1e-9);
  }
  // T4 queue overflow: capacity stays 1200 and oldest element leaves first
  {
    RainEngine e("SIMULATION", 0);
    for (int i = 0; i < 1200; ++i) e.tick();
    double second = e.rawHistory_[1];
    e.tick();
    bool ok = e.rawHistory_.size() == 1200 && e.rawHistory_[0] == second;
    for (int i = 0; i < 99; ++i) e.tick();
    ok &= e.rawHistory_.size() == 1200 && e.smoothedHistory_.size() == 1200;
    report("T4", "1300 readings into 1200-slot queue", "size=" + std::to_string(e.rawHistory_.size()) + ", FIFO order kept", ok);
  }
  // T5 dry baseline -> no advisories
  {
    RainEngine e("REAL_SYNC", 0); int ev = 0;
    for (int i = 0; i < 50; ++i) { auto r = e.tick(); ev += (int)e.processAdvisories(r).size(); }
    report("T5", "Dry weather, 50 ticks", "events=" + std::to_string(ev) + ", level=" + e.lastReading_->level->label, ev == 0);
  }
  // T6 heavy baseline -> all 4 advisories fire exactly once
  {
    RainEngine e("REAL_SYNC", 85); int ev = 0, ticks = 0;
    for (int i = 0; i < 60; ++i) { auto r = e.tick(); auto v = e.processAdvisories(r); ev += (int)v.size(); if (r.level->key == "HEAVY" && !ticks) ticks = i + 1; }
    int active = 0; for (auto& a : e.advisories_) active += a.active;
    report("T6", "Heavy rain, 60 ticks", "HEAVY at tick " + std::to_string(ticks) + ", events=" + std::to_string(ev) + ", active=" + std::to_string(active), ev == 4 && active == 4);
  }
  // T7 hysteresis: advisories clear only after rain stops
  {
    RainEngine e("REAL_SYNC", 85);
    for (int i = 0; i < 40; ++i) { auto r = e.tick(); e.processAdvisories(r); }
    e.realBaseline_ = 0; int cleared = 0, firstClear = 0;
    for (int i = 0; i < 80; ++i) { auto r = e.tick(); for (auto& v : e.processAdvisories(r)) { if (v.type == "reverse") { ++cleared; if (!firstClear) firstClear = i + 1; } } }
    int active = 0; for (auto& a : e.advisories_) active += a.active;
    report("T7", "Rain stops after storm", "cleared=" + std::to_string(cleared) + " (first at tick " + std::to_string(firstClear) + "), active=" + std::to_string(active), cleared == 4 && active == 0);
  }
  // T8 invalid CLI values fall back to defaults
  {
    bool ok = parseInt("abc", 1) == 1 && parseInt("-5", 1) == 0 && parseDouble("xyz", 0.0) == 0.0;
    report("T8", "Invalid CLI input", "\"abc\"->1, \"-5\"->0, \"xyz\"->0.0", ok);
  }
  // T9 baseline clamped to 0..100
  {
    RainEngine e("REAL_SYNC", 250);
    report("T9", "Baseline 250 is clamped", "realBaseline=" + number(e.realBaseline_, 1), e.realBaseline_ == 100.0);
  }
  // T10 storm simulation reaches rain levels
  {
    RainEngine e("SIMULATION", 0); e.startStorm(); double peak = 0;
    for (int i = 0; i < 80; ++i) { auto r = e.tick(); peak = std::max(peak, r.smoothed); }
    report("T10", "Forced storm in SIMULATION", "peak smoothed=" + number(peak), peak >= 40.0);
  }
  // T11 command queue: commands from the dashboard are applied in FIFO order
  {
    RainEngine e("REAL_SYNC", 0);
    CommandQueue q;
    q.lines.push_back("BASELINE 40"); q.lines.push_back("BASELINE 250"); q.lines.push_back("MODE SIMULATION");
    std::deque<std::string> pending; pending.swap(q.lines);
    for (const auto& l : pending) applyCommand(e, l);
    bool ok = e.realBaseline_ == 100.0 && e.mode_ == "SIMULATION" && e.stormActive_ && q.lines.empty();
    report("T11", "Command queue drained in order", "baseline=" + number(e.realBaseline_, 1) + ", mode=" + e.mode_ + ", storm=" + (e.stormActive_ ? "on" : "off"), ok);
  }
  // T12 hardware sensor readings drive the engine, then it falls back when the sensor goes quiet
  {
    RainEngine e("REAL_SYNC", 0);
    double fed[] = {20, 60, 20, 60, 20};
    Reading r{};
    for (double v : fed) { applyCommand(e, "READING " + number(v, 1)); r = e.tick(); }
    bool ok = r.syncMode == "SENSOR" && std::fabs(r.smoothed - 36.0) < 1e-9;
    std::string first = "source=" + r.syncMode + ", smoothed=" + number(r.smoothed);
    for (int i = 0; i < 10; ++i) r = e.tick();
    ok &= r.syncMode == "REAL_SYNC";
    report("T12", "Hardware sensor input and fallback", first + "; after 30 s quiet: " + r.syncMode, ok);
  }
  // T13 live weather mode adds no random noise and settles on the real value
  {
    RainEngine a("REAL_SYNC", 40), b("REAL_SYNC", 40);
    Reading ra{}, rb{};
    bool identical = true;
    for (int i = 0; i < 40; ++i) { ra = a.tick(); rb = b.tick(); identical &= ra.raw == rb.raw; }
    report("T13", "Live weather mode is noise-free", "after 40 ticks: " + number(ra.smoothed) + " (target 40.00), runs identical=" + (identical ? "yes" : "no"),
           identical && std::fabs(ra.smoothed - 40.0) < 0.5);
  }
  // Timing: average tick cost with a full 1200-slot queue
  {
    RainEngine e("SIMULATION", 0);
    for (int i = 0; i < 1200; ++i) e.tick();
    auto t0 = std::chrono::steady_clock::now();
    const int N = 20000;
    for (int i = 0; i < N; ++i) { auto r = e.tick(); e.processAdvisories(r); }
    auto us = std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - t0).count() / N;
    std::cout << "TIMING | avg microseconds per tick (full queue) | " << number(us, 3) << "\n";
  }
  std::cout << "SUMMARY | " << passed << "/" << total << " passed\n";
  return passed == total ? 0 : 1;
}
