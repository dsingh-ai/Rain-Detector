// Vercel/shadcn monochrome Weather Office: black ground, white hierarchy, graphite surfaces, and red reserved for severe signals.
/* RainDetector editorial direction: Bodoni Moda and Pinyon Script lead the weather story, Inter serves data, and a visible silver storm layer remains behind—not over—the dashboard. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Preloader from "../components/ui/preloader";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  CloudDrizzle,
  CloudRain,
  Download,
  Gauge,
  Home as HomeIcon,
  MapPin,
  Menu,
  MoreHorizontal,
  Radio,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  SunMedium,
  Umbrella,
  Waves,
  Wind,
  X,
  Zap,
} from "lucide-react";
import { RainBackground } from "../components/RainBackground";
import { GlobeWeather } from "../components/GlobeWeather";
import { useWeatherVoiceAlerts } from "../hooks/useWeatherVoiceAlerts";
import { reverseGeocodeWithGoogle } from "../lib/googleGeocoding";
import { WEATHER_PLACES, currentRainLevel, fetchPlaceWeather, isThunderstorm, localClock, weatherCodeToSummary, type HourForecast, type WeatherPlace } from "../lib/weather";

type RainLevel = "NO_RAIN" | "LIGHT" | "MODERATE" | "HEAVY";
type Tone = "teal" | "saffron" | "rust" | "blue";
type LocationStatus = "idle" | "requesting" | "located" | "denied" | "unavailable";

type Reading = {
  value: number;
  time: string;
  timestamp: string;
  level: RainLevel;
  source: "REAL_SYNC" | "SIMULATION" | "SENSOR" | "BROWSER";
};

type Action = {
  id: string;
  icon: typeof Umbrella;
  title: string;
  detail: string;
  active: boolean;
  state: string;
  tone: Tone;
};

const HERO_URL = "/assets/raindetector-hero.webp";
const RADAR_URL = "/assets/raindetector-radar.webp";
const DRIZZLE_URL = "/assets/forecast-drizzle.webp";
const CLEAR_URL = "/assets/forecast-clear.webp";
const LOGO_URL = "/assets/raindetector-logo.webp";
// A stable object, so the memoised rain layer is not re-rendered on every reading.
const RAIN_DROP_SIZE = { min: 1.2, max: 2.5 };

const LEVEL_COPY: Record<RainLevel, { label: string; tone: Tone; note: string }> = {
  NO_RAIN: { label: "No rain", tone: "teal", note: "Clear enough to leave the windows open." },
  LIGHT: { label: "Light rain", tone: "saffron", note: "A light shower is moving through the area." },
  MODERATE: { label: "Moderate rain", tone: "saffron", note: "The wet-weather plan is now in effect." },
  HEAVY: { label: "Heavy rain", tone: "rust", note: "Visibility and road conditions may be affected." },
};

const EVENT_ICONS: Record<string, typeof Umbrella> = { umbrella: Umbrella, windows: HomeIcon, laundry: Waves, driving: Wind };
// The engine's advisory thresholds, shown next to each rule.
const RULE_TEXT: Record<string, string> = { umbrella: "On from light rain.", windows: "On from moderate rain.", laundry: "On from light rain.", driving: "On in heavy rain." };
const NAV_TARGETS: Record<string, string> = { Overview: "section-overview", "Live readings": "section-live", Automation: "section-automation", History: "section-history" };
const NAME_STORAGE_KEY = "raindetector:display-name";

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.length ? parts.slice(0, 2).map((part) => part[0]!.toUpperCase()).join("") : "RD");
}

// Keeps at most `limit` evenly spaced points so an hour of readings draws quickly.
function downsample<T>(items: T[], limit: number) {
  if (items.length <= limit) return items;
  const step = items.length / limit;
  return Array.from({ length: limit }, (_, index) => items[Math.min(items.length - 1, Math.round(index * step))]);
}

const navItems = [
  { label: "Overview", icon: HomeIcon },
  { label: "Live readings", icon: Activity },
  { label: "Automation", icon: SlidersHorizontal },
  { label: "History", icon: Waves },
];

function getLevel(value: number): RainLevel {
  if (value < 15) return "NO_RAIN";
  if (value < 40) return "LIGHT";
  if (value < 65) return "MODERATE";
  return "HEAVY";
}

function formatTime(date = new Date()) {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// Readings arrive every 3 seconds, so their timestamps need seconds to be told apart.
function formatReadingTime(date = new Date()) {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function distanceBetweenCoordinates(first: { latitude: number; longitude: number }, second: { latitude: number; longitude: number }) {
  const earthRadiusKm = 6371;
  const latitudeDelta = (second.latitude - first.latitude) * Math.PI / 180;
  const longitudeDelta = (second.longitude - first.longitude) * Math.PI / 180;
  const latitudeOne = first.latitude * Math.PI / 180;
  const latitudeTwo = second.latitude * Math.PI / 180;
  const haversine = Math.sin(latitudeDelta / 2) ** 2 + Math.cos(latitudeOne) * Math.cos(latitudeTwo) * Math.sin(longitudeDelta / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

type DetailedLocation = {
  name: string;
  country: string;
  detail?: string;
  detailType?: WeatherPlace["locationDetailType"];
  detailSource?: WeatherPlace["locationDetailSource"];
};

function chooseAddressDetail(address: Record<string, string | undefined>, mappedName?: string) {
  const candidates: Array<{ value?: string; type: NonNullable<WeatherPlace["locationDetailType"]> }> = [
    { value: mappedName, type: "society" },
    { value: address.residential || address.building, type: "society" },
    { value: address.neighbourhood || address.neighborhood || address.quarter, type: "neighborhood" },
    { value: address.road, type: "street" },
    { value: address.postcode, type: "postcode" },
  ];
  const match = candidates.find((candidate) => candidate.value?.trim());
  return match ? { detail: match.value!.trim(), detailType: match.type } : {};
}

async function reverseLookupCoordinates(latitude: number, longitude: number): Promise<DetailedLocation> {
  const coordinateLabel = `${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°`;
  let result: DetailedLocation = { name: "Your location", country: "GPS" };

  try {
    const reverseUrl = new URL("https://api.bigdatacloud.net/data/reverse-geocode-client");
    reverseUrl.searchParams.set("latitude", String(latitude));
    reverseUrl.searchParams.set("longitude", String(longitude));
    reverseUrl.searchParams.set("localityLanguage", "en");
    const response = await fetch(reverseUrl);
    if (response.ok) {
      const data = await response.json() as { city?: string; locality?: string; principalSubdivision?: string; countryName?: string; countryCode?: string };
      result.name = data.city || data.locality || data.principalSubdivision || result.name;
      result.country = data.countryCode || data.countryName || result.country;
    }
  } catch {
    result.name = coordinateLabel;
  }

  try {
    const googleResult = await reverseGeocodeWithGoogle(latitude, longitude);
    if (googleResult) {
      result.name = googleResult.name || result.name;
      result.country = googleResult.country || result.country;
      if (googleResult.detail) {
        result.detail = googleResult.detail;
        result.detailType = googleResult.detailType;
        result.detailSource = googleResult.source;
      }
    }
  } catch {
    // Continue to the public fallback providers when the Google proxy or key is unavailable.
  }

  try {
    const detailUrl = new URL("https://nominatim.openstreetmap.org/reverse");
    detailUrl.searchParams.set("lat", String(latitude));
    detailUrl.searchParams.set("lon", String(longitude));
    detailUrl.searchParams.set("format", "jsonv2");
    detailUrl.searchParams.set("addressdetails", "1");
    detailUrl.searchParams.set("zoom", "18");
    detailUrl.searchParams.set("layer", "address,poi");
    detailUrl.searchParams.set("accept-language", "en");
    const detailResponse = await fetch(detailUrl);
    if (detailResponse.ok) {
      const detailData = await detailResponse.json() as { name?: string; address?: Record<string, string | undefined> };
      const address = detailData.address ?? {};
      const fallbackName = address.city || address.town || address.village || address.municipality || address.county;
      const detail = chooseAddressDetail(address, detailData.name);
      result.name = fallbackName || result.name || detailData.name || coordinateLabel;
      result.country = address.country_code?.toUpperCase() || address.country || result.country;
      const openStreetDetail = [detail.detail, address.postcode].filter(Boolean).join(" · ");
      if (!result.detail && openStreetDetail) {
        result.detail = openStreetDetail;
        result.detailType = detail.detailType;
        result.detailSource = "openstreetmap";
      } else if (result.detail && address.postcode && !result.detail.includes(address.postcode)) {
        result.detail = `${result.detail} · ${address.postcode}`;
      }
    }
  } catch {
    // BigDataCloud or Google still supplies a locality when OpenStreetMap detail is unavailable.
  }

  return result;
}

function getToneClass(tone: Tone) {
  return `tone-${tone}`;
}

function buildChartPath(readings: Reading[], width: number, height: number, padding = 10) {
  if (!readings.length) return "";
  return readings
    .map((reading, index) => {
      const x = padding + (index / Math.max(readings.length - 1, 1)) * (width - padding * 2);
      const y = height - padding - (reading.value / 100) * (height - padding * 2);
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
}

function buildAreaPath(readings: Reading[], width: number, height: number, padding = 10) {
  const line = buildChartPath(readings, width, height, padding);
  if (!line) return "";
  return `${line} L${width - padding},${height - padding} L${padding},${height - padding} Z`;
}

// Messages produced by the C++ engine (native/rain_engine.cpp) and relayed by server/rainEngine.ts.
type SyncMode = "REAL_SYNC" | "SIMULATION";
// Where a reading came from: the engine's modes, a hardware sensor, or the browser fallback.
type ReadingSource = SyncMode | "SENSOR" | "BROWSER";
type EngineState = "starting" | "compiling" | "running" | "unavailable";
type Connection = "connecting" | "connected" | "reconnecting" | "offline";
type EngineDeviceState = { id: string; state: "active" | "inactive"; statusLabel: string };
type EngineUpdate = {
  type: "SENSOR_UPDATE";
  reading: { timestamp: string; smoothed: number; level: { key: RainLevel }; syncMode: ReadingSource };
  deviceStates?: EngineDeviceState[];
  newEvents?: EngineEvent[];
  stats?: { syncMode?: SyncMode };
};
type HistoryPoint = { timestamp: string; smoothed: number; level: RainLevel; source: ReadingSource };
type EngineMessage =
  | EngineUpdate
  | { type: "HISTORY"; readings: HistoryPoint[]; events: EngineEvent[]; latest: EngineUpdate | null }
  | { type: "ENGINE_STATUS"; state: EngineState; mode: SyncMode };

// One hour of readings at the 3-second tick, the same capacity as the engine's queue.
const HISTORY_CAPACITY = 1200;
const LIVE_WINDOW = 24;
const EVENT_LOG_LIMIT = 50;
const TICK_MS = 3000;
// Same rule as the engine's live-weather mode: close a fifth of the gap each tick.
const LIVE_FOLLOW_RATE = 0.2;

// Bounded FIFO: append at the rear, drop the oldest from the front once full.
function enqueueReading(queue: Reading[], reading: Reading) {
  const next = queue.length >= HISTORY_CAPACITY ? queue.slice(queue.length - HISTORY_CAPACITY + 1) : queue.slice();
  next.push(reading);
  return next;
}

// Newest first, capped.
function addEvents(current: EngineEvent[], incoming: EngineEvent[] | undefined) {
  if (!incoming?.length) return current;
  return [...[...incoming].reverse(), ...current].slice(0, EVENT_LOG_LIMIT);
}

function readingFromPoint(point: HistoryPoint): Reading {
  return { value: point.smoothed, time: formatReadingTime(new Date(point.timestamp)), timestamp: point.timestamp, level: point.level, source: point.source };
}

function readingFromUpdate(update: EngineUpdate): Reading {
  return readingFromPoint({ timestamp: update.reading.timestamp, smoothed: update.reading.smoothed, level: update.reading.level.key, source: update.reading.syncMode });
}

function sendEngineCommand(command: { type: "SET_MODE"; mode: SyncMode } | { type: "SET_BASELINE"; baseline: number }) {
  void fetch("/api/engine/command", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command) }).catch(() => {
    // The engine is offline; the browser fallback keeps following live weather meanwhile.
  });
}

// Maps a rain rate (mm per hour) onto the engine's 0–100 intensity scale,
// lining up with its level thresholds: light from 15, moderate from 40, heavy from 65.
function precipitationToIntensity(millimetresPerHour: number) {
  const points: Array<[number, number]> = [[0, 0], [0.1, 15], [2.5, 40], [7.6, 65], [20, 100]];
  if (millimetresPerHour <= 0) return 0;
  for (let index = 1; index < points.length; index++) {
    const [x1, y1] = points[index];
    if (millimetresPerHour <= x1) {
      const [x0, y0] = points[index - 1];
      return y0 + ((millimetresPerHour - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return 100;
}

function sentenceCase(label: string) {
  const lower = label.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * Live rain readings. The C++ engine is the source whenever it is running. If it cannot run
 * (no compiler, server offline), the browser follows the same live-weather value itself so the
 * dashboard still shows real data rather than invented numbers.
 */
function useRainData(liveIntensity: number | null) {
  const [readings, setReadings] = useState<Reading[]>([]);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [engineState, setEngineState] = useState<EngineState>("starting");
  const [mode, setMode] = useState<SyncMode>("REAL_SYNC");
  const [deviceStates, setDeviceStates] = useState<Record<string, EngineDeviceState>>({});
  const [events, setEvents] = useState<EngineEvent[]>([]);
  const [lastUpdateAt, setLastUpdateAt] = useState<number | null>(null);
  const liveIntensityRef = useRef(liveIntensity);
  liveIntensityRef.current = liveIntensity;
  const engineLiveRef = useRef(false);

  useEffect(() => {
    let fallbackTimer: number | undefined;

    // Browser fallback: follows the live-weather intensity with the engine's rule. No random values.
    const startFallback = () => {
      engineLiveRef.current = false;
      setDeviceStates({});
      setConnection("offline");
      if (fallbackTimer) return;
      fallbackTimer = window.setInterval(() => {
        const target = liveIntensityRef.current;
        if (target === null) return;
        setReadings((current) => {
          const previous = current[current.length - 1]?.value ?? target;
          const value = Number((previous + (target - previous) * LIVE_FOLLOW_RATE).toFixed(2));
          const now = new Date();
          return enqueueReading(current, { value, time: formatReadingTime(now), timestamp: now.toISOString(), level: getLevel(value), source: "BROWSER" });
        });
        setLastUpdateAt(Date.now());
      }, TICK_MS);
    };

    const stopFallback = () => {
      if (fallbackTimer) window.clearInterval(fallbackTimer);
      fallbackTimer = undefined;
    };

    const showUpdate = (update: EngineUpdate) => {
      stopFallback();
      engineLiveRef.current = true;
      setConnection("connected");
      setEngineState("running");
      setLastUpdateAt(Date.now());
      if (update.stats?.syncMode) setMode(update.stats.syncMode);
      if (update.deviceStates) setDeviceStates(Object.fromEntries(update.deviceStates.map((device) => [device.id, device])));
    };

    if (typeof EventSource === "undefined") {
      startFallback();
      return stopFallback;
    }

    const source = new EventSource("/api/engine/stream");
    source.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data) as EngineMessage;
        if (message.type === "ENGINE_STATUS") {
          setEngineState(message.state);
          setMode(message.mode);
          if (message.state === "unavailable") startFallback();
        } else if (message.type === "HISTORY") {
          if (message.readings.length) setReadings(message.readings.slice(-HISTORY_CAPACITY).map(readingFromPoint));
          setEvents([...message.events].reverse().slice(0, EVENT_LOG_LIMIT));
          if (message.latest) showUpdate(message.latest);
        } else if (message.type === "SENSOR_UPDATE") {
          const reading = readingFromUpdate(message);
          // Readings made by the browser fallback are replaced once the engine is back.
          setReadings((current) => enqueueReading(engineLiveRef.current ? current : current.filter((item) => item.source !== "BROWSER"), reading));
          setEvents((current) => addEvents(current, message.newEvents));
          showUpdate(message);
        }
      } catch {
        // Ignore a malformed message; the next reading arrives in 3 seconds.
      }
    };
    // EventSource reconnects by itself. Keep the real series on screen while it does.
    source.onerror = () => {
      if (engineLiveRef.current) setConnection("reconnecting");
      else startFallback();
    };

    return () => {
      stopFallback();
      source.close();
    };
  }, []);

  const changeMode = useCallback((next: SyncMode) => {
    setMode(next);
    sendEngineCommand({ type: "SET_MODE", mode: next });
  }, []);

  return { readings, connection, engineState, mode, changeMode, deviceStates, events, lastUpdateAt };
}

// How often live weather is re-fetched; Open-Meteo updates current conditions every 15 minutes.
const WEATHER_REFRESH_MS = 10 * 60 * 1000;

function hourLabel(isoLocal: string) {
  return `${isoLocal.slice(11, 13)}:00`;
}

// Plain-language summary of a few forecast hours, used by the outlook and the forecast ribbon.
function describeHours(hours: HourForecast[]) {
  if (!hours.length) return { title: "No forecast yet", advice: "Waiting for live data", wet: false, peakChance: 0, total: 0 };
  const peakChance = Math.max(...hours.map((hour) => hour.probability));
  const total = Number(hours.reduce((sum, hour) => sum + hour.precipitation, 0).toFixed(1));
  // Hourly totals are mm per hour, so the wettest hour gives the expected intensity.
  const wettestHour = Math.max(...hours.map((hour) => hour.precipitation));
  const thunder = hours.some((hour) => isThunderstorm(hour.code));
  if (thunder) return { title: "Thunderstorms possible", advice: "Stay indoors if you can", wet: true, peakChance, total };
  if (total >= 0.1) {
    const title = wettestHour >= 7.6 ? "Heavy rain" : wettestHour >= 2.5 ? "Moderate rain" : "Light rain";
    return { title, advice: wettestHour >= 2.5 ? "Rain likely — plan indoors" : "Carry an umbrella", wet: true, peakChance, total };
  }
  if (peakChance >= 40) return { title: "Showers possible", advice: "Keep an umbrella handy", wet: true, peakChance, total };
  return { title: "Dry", advice: "Good time to head out", wet: false, peakChance, total };
}

function greetingFor(date: Date) {
  const hour = date.getHours();
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

type EngineEvent = { id: string; timestamp: string; deviceId: string; deviceName: string; message: string; type: "action" | "reverse" };

function MiniGauge({ value }: { value: number }) {
  const radius = 84;
  const circumference = Math.PI * radius;
  const progress = Math.min(1, Math.max(0, value / 100));
  const stroke = progress > 0.65 ? "#ff5c5c" : "#fafafa";
  return (
    <div className="mini-gauge" aria-label={`Current rain intensity ${value.toFixed(1)} percent`}>
      <svg viewBox="0 0 200 112" role="img">
        <path className="gauge-track" d="M 16 100 A 84 84 0 0 1 184 100" />
        <path className="gauge-progress" d="M 16 100 A 84 84 0 0 1 184 100" pathLength="1" style={{ stroke, strokeDasharray: `${progress} 1` }} />
        <line className="gauge-tick" x1="16" y1="100" x2="22" y2="95" />
        <line className="gauge-tick" x1="100" y1="16" x2="100" y2="24" />
        <line className="gauge-tick" x1="184" y1="100" x2="178" y2="95" />
      </svg>
      <div className="gauge-center">
        <span className="gauge-number">{value.toFixed(1)}</span>
        <span className="gauge-unit">%</span>
      </div>
    </div>
  );
}

function Chart({ readings }: { readings: Reading[] }) {
  const width = 720;
  const height = 230;
  const linePath = buildChartPath(readings, width, height, 16);
  const areaPath = buildAreaPath(readings, width, height, 16);
  const last = readings[readings.length - 1];
  return (
    <div className="chart-wrap">
      <div className="chart-y-labels"><span>100%</span><span>50%</span><span>0%</span></div>
      <svg className="intensity-chart" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="Rain intensity over the last hour">
        <defs>
          <linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#fafafa" stopOpacity=".24" />
            <stop offset="1" stopColor="#fafafa" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.2, 0.5, 0.8].map((ratio) => <line key={ratio} x1="16" x2="704" y1={height * ratio} y2={height * ratio} className="chart-grid" />)}
        <path d={areaPath} fill="url(#chart-fill)" />
        <path d={linePath} className="chart-line" />
        {last && <circle cx={width - 16} cy={height - 16 - (last.value / 100) * (height - 32)} r="5" className="chart-dot" />}
      </svg>
      {/* Real times of the readings on screen: oldest, one-third, two-thirds, newest. */}
      <div className="chart-x-labels">{[0, Math.round((readings.length - 1) / 3), Math.round(((readings.length - 1) * 2) / 3)].map((index, position) => <span key={position}>{readings[index]?.time ?? ""}</span>)}<span>Now</span></div>
    </div>
  );
}

function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  return <div className="toast"><Check size={15} /><span>{message}</span><button className="icon-button toast-close" onClick={onClose} aria-label="Dismiss message"><X size={14} /></button></div>;
}

export default function Home() {
  const [selectedPlace, setSelectedPlace] = useState<WeatherPlace>(WEATHER_PLACES[0]);
  const [selectedWeather, setSelectedWeather] = useState<WeatherPlace>(WEATHER_PLACES[0]);
  // Live intensity for the selected place; null until a real observation has arrived.
  const liveIntensity = selectedWeather.observedAt ? precipitationToIntensity(selectedWeather.precipitation) : null;
  const { readings, connection, engineState, mode, changeMode, deviceStates, events, lastUpdateAt } = useRainData(liveIntensity);
  const [activeNav, setActiveNav] = useState("Overview");
  const [toast, setToast] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showPreloader, setShowPreloader] = useState(true);

  const handlePreloaderComplete = useCallback(() => {
    setShowPreloader(false);
  }, []);
  const [placeQuery, setPlaceQuery] = useState("");
  const [weatherError, setWeatherError] = useState(false);
  const [chartPeriod, setChartPeriod] = useState<"live" | "hour">("live");
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [showForecastDetails, setShowForecastDetails] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [seenEventCount, setSeenEventCount] = useState(0);
  const [displayName, setDisplayName] = useState(() => {
    try {
      return window.localStorage.getItem(NAME_STORAGE_KEY) || "Daksh";
    } catch {
      return "Daksh";
    }
  });
  // Re-render once a second so "last reading" ages and health stay current.
  const [clockTick, setClockTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setClockTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const [isWeatherLoading, setIsWeatherLoading] = useState(false);
  const [locationStatus, setLocationStatus] = useState<LocationStatus>("idle");
  const [liveLocationEnabled, setLiveLocationEnabled] = useState(false);
  const locationRequestedRef = useRef(false);
  const locationWatchRef = useRef<number | null>(null);
  const lastTrackedCoordinatesRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const liveLocationRequestRef = useRef(false);
  const hasReadings = readings.length > 0;
  const current: Reading = readings[readings.length - 1] ?? { value: 0, time: "—", timestamp: "", level: "NO_RAIN", source: "BROWSER" };
  const peak = hasReadings ? Math.max(...readings.map((reading) => reading.value)) : 0;
  const average = hasReadings ? readings.reduce((sum, reading) => sum + reading.value, 0) / readings.length : 0;
  const historyMinutes = Math.max(1, Math.round((readings.length * TICK_MS) / 60000));
  const trend = current.value - (readings[readings.length - 4]?.value ?? current.value);
  const locationWeather = selectedWeather.summary;
  // The headline level comes from what is actually falling (rain rate and weather code), not from the
  // probability of rain; the probability is shown separately as "Rain chance".
  const hasLiveWeather = Boolean(selectedWeather.observedAt);
  const selectedLevelKey: RainLevel = currentRainLevel(selectedWeather);
  const selectedLevel = LEVEL_COPY[selectedLevelKey];
  const nextThreeHours = describeHours(selectedWeather.hourly?.slice(1, 4) ?? []);
  const laterHours = describeHours(selectedWeather.hourly?.slice(4, 7) ?? []);
  const globePlaces = useMemo(() => WEATHER_PLACES.some((place) => place.id === selectedPlace.id) ? WEATHER_PLACES : [...WEATHER_PLACES, selectedPlace], [selectedPlace]);
  const severeWeather = isThunderstorm(selectedWeather.weatherCode) || selectedLevelKey === "HEAVY" || current.value >= 65;
  const now = new Date();
  const todayLabel = now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const sensorReadingNow = current.source === "SENSOR";
  // A connected rain sensor is the most local signal there is, so it leads the summary line.
  const introCopy = sensorReadingNow
    ? current.level === "NO_RAIN"
      ? "Your rain sensor is dry right now. We’re watching it for you."
      : `Your rain sensor reports ${LEVEL_COPY[current.level].label.toLowerCase()} right now. ${LEVEL_COPY[current.level].note}`
    : !hasLiveWeather
    ? "Fetching live weather for your area…"
    : selectedLevelKey === "NO_RAIN"
      ? nextThreeHours.wet ? `No rain right now, but ${nextThreeHours.title.toLowerCase()} in the next few hours.` : "Rain is quiet right now. We’re watching the horizon for you."
      : `${selectedLevel.label} in ${selectedWeather.name} right now. ${selectedLevel.note}`;
  const voiceAlerts = useWeatherVoiceAlerts({
    locationKey: selectedWeather.id,
    locationName: selectedWeather.name,
    temperature: selectedWeather.temperature,
    summary: selectedWeather.summary,
    rainChance: selectedWeather.rainChance,
    rainIntensity: current.value,
    severe: severeWeather,
    // Never announce the built-in sample values; wait for a live observation.
    isLoading: isWeatherLoading || !hasLiveWeather,
  });

  const actions: Action[] = useMemo(() => {
    // When the C++ engine is connected its advisory states (with their clear-down delay) win;
    // otherwise the same thresholds are applied to the browser's live-weather readings.
    const resolve = (id: string, threshold: number, activeLabel: string, inactiveLabel: string) => {
      const engine = deviceStates[id];
      if (engine) return { active: engine.state === "active", state: sentenceCase(engine.statusLabel) };
      const active = current.value >= threshold;
      return { active, state: active ? activeLabel : inactiveLabel };
    };
    return [
      { id: "umbrella", icon: Umbrella, title: "Carry an umbrella", detail: "Useful if you’re stepping out in the next hour.", ...resolve("umbrella", 15, "Recommended", "Not needed"), tone: "saffron" },
      { id: "windows", icon: HomeIcon, title: "Close the windows", detail: "Keep home and balcony windows protected.", ...resolve("windows", 40, "Action required", "Safe to open"), tone: "blue" },
      { id: "laundry", icon: Waves, title: "Bring laundry in", detail: "Outdoor clotheslines are exposed to rain.", ...resolve("laundry", 15, "Bring indoors", "Safe outdoors"), tone: "teal" },
      { id: "driving", icon: Wind, title: "Drive with caution", detail: "Wet roads can reduce grip and visibility.", ...resolve("driving", 65, "High risk", "Normal roads"), tone: "rust" },
    ];
  }, [current.value, deviceStates]);

  // In live-sync mode the engine follows the selected place's real precipitation.
  // Only live observations are sent, so the engine never follows the built-in sample values.
  useEffect(() => {
    if (!hasLiveWeather) return;
    sendEngineCommand({ type: "SET_BASELINE", baseline: precipitationToIntensity(selectedWeather.precipitation) });
  }, [hasLiveWeather, selectedWeather.precipitation]);

  // One timer per toast: a new message restarts the countdown instead of being cut short by the old one.
  const toastTimerRef = useRef<number | undefined>(undefined);
  const notify = (message: string) => {
    setToast(message);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 3200);
  };
  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);

  // Only the latest selection may update the panel; a slow reply for an earlier click is ignored.
  const selectionRequestRef = useRef(0);
  const selectPlace = async (place: WeatherPlace, source: "manual" | "visitor" | "startup" = "manual") => {
    const requestId = ++selectionRequestRef.current;
    setSelectedPlace(place);
    // Drop any earlier live fields so stale observations are never shown under a new place name.
    setSelectedWeather({ ...place, observedAt: undefined, hourly: undefined, weatherCode: undefined });
    setIsWeatherLoading(true);
    try {
      const liveWeather = await fetchPlaceWeather(place);
      if (requestId !== selectionRequestRef.current) return;
      setSelectedWeather(liveWeather);
      setWeatherError(false);
      if (source === "visitor") setLocationStatus("located");
      if (source !== "startup") notify(`Live weather loaded for ${place.name}`);
    } catch {
      if (requestId !== selectionRequestRef.current) return;
      setWeatherError(true);
      if (source === "visitor") setLocationStatus("unavailable");
      notify(`Live weather is unavailable for ${place.name} right now`);
    } finally {
      if (requestId === selectionRequestRef.current) setIsWeatherLoading(false);
    }
  };

  // Keep the selected place's weather current without interrupting the user.
  const selectedPlaceRef = useRef(selectedPlace);
  selectedPlaceRef.current = selectedPlace;
  useEffect(() => {
    const refresh = async () => {
      const place = selectedPlaceRef.current;
      const requestId = selectionRequestRef.current;
      try {
        const liveWeather = await fetchPlaceWeather(place);
        // Skip if the user picked another place while this was loading.
        if (requestId === selectionRequestRef.current && place.id === selectedPlaceRef.current.id) {
          setSelectedWeather(liveWeather);
          setWeatherError(false);
        }
      } catch {
        setWeatherError(true);
        // Keep the last good observation; the next refresh will try again.
      }
    };
    const timer = window.setInterval(() => void refresh(), WEATHER_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  const searchPlace = async () => {
    const query = placeQuery.trim();
    if (!query) return notify("Enter a city or country to search");
    setIsWeatherLoading(true);
    try {
      const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
      url.searchParams.set("name", query);
      url.searchParams.set("count", "1");
      url.searchParams.set("language", "en");
      url.searchParams.set("format", "json");
      const response = await fetch(url);
      const data = await response.json() as { results?: Array<{ id: number; name: string; latitude: number; longitude: number; country_code?: string; timezone?: string }> };
      const result = data.results?.[0];
      if (!result) throw new Error("Location not found");
      await selectPlace({ id: `search-${result.id}`, name: result.name, country: result.country_code ?? "WORLD", latitude: result.latitude, longitude: result.longitude, emoji: "🌦️", summary: "Conditions loading", temperature: 0, humidity: 0, wind: 0, rainChance: 0, precipitation: 0, timezone: result.timezone ?? "UTC" });
      setPlaceQuery("");
    } catch {
      setIsWeatherLoading(false);
      notify("That place could not be found. Try a city name or country.");
    }
  };

  const selectCoordinates = async (latitude: number, longitude: number) => {
    setIsWeatherLoading(true);
    const coordinateLabel = `${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°`;
    try {
      const resolved = await reverseLookupCoordinates(latitude, longitude);
      await selectPlace({ id: `coordinates-${latitude.toFixed(3)}-${longitude.toFixed(3)}`, name: resolved.name || coordinateLabel, country: resolved.country || "WORLD", locationDetail: resolved.detail, locationDetailType: resolved.detailType, locationDetailSource: resolved.detailSource, latitude, longitude, emoji: "🌍", summary: "Conditions loading", temperature: 0, humidity: 0, wind: 0, rainChance: 0, precipitation: 0, timezone: "auto" });
    } catch {
      await selectPlace({ id: `coordinates-${latitude.toFixed(3)}-${longitude.toFixed(3)}`, name: coordinateLabel, country: "WORLD", latitude, longitude, emoji: "🌍", summary: "Conditions loading", temperature: 0, humidity: 0, wind: 0, rainChance: 0, precipitation: 0, timezone: "auto" });
      notify("Weather loaded for the selected coordinates");
    }
  };

  const resolveVisitorLocation = async (latitude: number, longitude: number) => {
    const resolved = await reverseLookupCoordinates(latitude, longitude);
    await selectPlace({ id: `visitor-${latitude.toFixed(3)}-${longitude.toFixed(3)}`, name: resolved.name, country: resolved.country, locationDetail: resolved.detail, locationDetailType: resolved.detailType, locationDetailSource: resolved.detailSource, latitude, longitude, emoji: "🌍", summary: "Conditions loading", temperature: 0, humidity: 0, wind: 0, rainChance: 0, precipitation: 0, timezone: "auto" }, "visitor");
  };

  const handleVisitorCoordinates = (latitude: number, longitude: number) => {
    const coordinates = { latitude, longitude };
    const previousCoordinates = lastTrackedCoordinatesRef.current;
    if (previousCoordinates && distanceBetweenCoordinates(previousCoordinates, coordinates) < 0.35) return;
    if (liveLocationRequestRef.current) return;
    lastTrackedCoordinatesRef.current = coordinates;
    liveLocationRequestRef.current = true;
    void resolveVisitorLocation(latitude, longitude).finally(() => {
      liveLocationRequestRef.current = false;
    });
  };

  const requestVisitorLocation = (forcePrecise = false) => {
    if (!navigator.geolocation) {
      setLiveLocationEnabled(false);
      setLocationStatus("unavailable");
      notify("Location is not available in this browser — use search or the globe instead");
      return;
    }
    if (locationWatchRef.current !== null) {
      navigator.geolocation.clearWatch(locationWatchRef.current);
      locationWatchRef.current = null;
    }
    lastTrackedCoordinatesRef.current = null;
    setLocationStatus("requesting");
    setLiveLocationEnabled(true);
    const locationOptions: PositionOptions = { enableHighAccuracy: true, timeout: 20000, maximumAge: forcePrecise ? 0 : 30000 };
    locationWatchRef.current = navigator.geolocation.watchPosition(
      ({ coords }) => handleVisitorCoordinates(coords.latitude, coords.longitude),
      () => {
        if (locationWatchRef.current !== null) {
          navigator.geolocation.clearWatch(locationWatchRef.current);
          locationWatchRef.current = null;
        }
        setLiveLocationEnabled(false);
      },
      locationOptions,
    );
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => handleVisitorCoordinates(coords.latitude, coords.longitude),
      () => {
        setLiveLocationEnabled(false);
        setLocationStatus("denied");
        notify("Location access was unavailable — showing the default outlook");
      },
      locationOptions,
    );
  };

  useEffect(() => {
    if (locationRequestedRef.current) return;
    locationRequestedRef.current = true;
    // Live weather for the default city straight away; the visitor's own location replaces it if allowed.
    void selectPlace(WEATHER_PLACES[0], "startup");
    requestVisitorLocation();
    return () => {
      if (locationWatchRef.current !== null) {
        navigator.geolocation?.clearWatch(locationWatchRef.current);
        locationWatchRef.current = null;
      }
    };
  }, []);

  const switchMode = () => {
    const next = mode === "REAL_SYNC" ? "SIMULATION" : "REAL_SYNC";
    changeMode(next);
    notify(next === "REAL_SYNC" ? "Following live weather again" : "Storm test started — a synthetic storm is running");
  };

  // Navigation scrolls to the matching part of the dashboard.
  const scrollToSection = (sectionId: string, navLabel: string) => {
    setActiveNav(navLabel);
    setMobileNavOpen(false);
    document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const sensorConnected = current.source === "SENSOR" && connection === "connected";
  const readingAgeSeconds = lastUpdateAt ? Math.round((clockTick - lastUpdateAt) / 1000) : null;
  // System health from real signals: engine connection, reading freshness and the weather service.
  const health = connection === "connected" && readingAgeSeconds !== null && readingAgeSeconds <= 10
    ? weatherError ? { label: "Weather offline", detail: "Engine live, weather service unreachable", ok: false } : { label: "Healthy", detail: sensorConnected ? "Engine live · sensor connected" : "Engine live · weather synced", ok: true }
    : connection === "reconnecting" || (connection === "connected" && readingAgeSeconds !== null && readingAgeSeconds > 10)
      ? { label: "Reconnecting", detail: "Waiting for the next engine reading", ok: false }
      : connection === "offline"
        ? { label: "Engine offline", detail: engineState === "unavailable" ? "No C++ compiler found; browser fallback active" : "Server not reachable; browser fallback active", ok: false }
        : { label: "Starting", detail: engineState === "compiling" ? "Compiling the C++ engine" : "Connecting to the engine", ok: false };
  const sourceLabel = sensorConnected ? "Hardware rain sensor" : connection === "offline" ? "Browser fallback (live weather)" : mode === "SIMULATION" ? "Storm test (simulated)" : "Live weather";
  const chartReadings = chartPeriod === "live" ? readings.slice(-LIVE_WINDOW) : downsample(readings, 240);
  const unseenEvents = Math.max(0, events.length - seenEventCount);

  const saveDisplayName = (value: string) => {
    setDisplayName(value);
    try {
      window.localStorage.setItem(NAME_STORAGE_KEY, value);
    } catch {
      // Storage unavailable; the name still applies for this visit.
    }
  };

  const exportData = () => {
    const csv = ["Timestamp (ISO),Local time,Intensity (%),Level,Source", ...readings.map((reading) => `${reading.timestamp},${reading.time},${reading.value.toFixed(1)},${LEVEL_COPY[reading.level].label},${reading.source}`)].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "raindetector-reading-log.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    notify("Reading log exported as CSV");
  };

  return (
    <div className="app-shell">
      <RainBackground intensity={228} speed={0.92} color="rgba(250, 250, 250, .84)" angle={10} dropSize={RAIN_DROP_SIZE} lightningEnabled lightningFrequency={5} thunderEnabled={false} className="rain-background-layer" />
      {showPreloader && <Preloader onComplete={handlePreloaderComplete} />}
      <aside className={`sidebar ${mobileNavOpen ? "is-open" : ""}`}>
        <div className="sidebar-top">
          <div className="brand-lockup">
            <img src={LOGO_URL} alt="RainDetector mark" className="brand-mark" />
            <div><strong>Rain<span>Detector</span></strong><small>Climate intelligence</small></div>
          </div>
          <button className="icon-button sidebar-close" onClick={() => setMobileNavOpen(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>

        <div className="sidebar-section-label">Workspace</div>
        <nav className="primary-nav" aria-label="Dashboard navigation">
          {navItems.map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-item ${activeNav === label ? "active" : ""}`} onClick={() => scrollToSection(NAV_TARGETS[label], label)}>
              <Icon size={17} strokeWidth={activeNav === label ? 2.2 : 1.8} /> <span>{label}</span>
              {label === "Live readings" && <span className="nav-live-dot" />}
            </button>
          ))}
        </nav>

        <div className="sidebar-section-label">System</div>
        <nav className="secondary-nav" aria-label="System navigation">
          <button className="nav-item" onClick={() => scrollToSection("section-automation", "Automation")}><Bell size={17} /><span>Alert rules</span><span className="nav-count">{actions.filter((action) => action.active).length}/4</span></button>
          <button className="nav-item" onClick={() => { setSettingsOpen(true); setMobileNavOpen(false); }}><Settings2 size={17} /><span>Settings</span></button>
        </nav>

        <div className="sidebar-status">
          <div className="radar-thumb"><img src={RADAR_URL} alt="Radar texture" /><span className="radar-scan" /></div>
          <div><small>System health</small><strong><span className={`health-dot ${health.ok ? "" : "is-warning"}`} /> {health.label}</strong></div>
        </div>
        <div className="sidebar-footer"><span>RD / 01</span><span>v1.0.0</span></div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation"><Menu size={20} /></button>
          <div className="breadcrumb"><span>Workspace</span><ChevronDown size={14} /><strong>{activeNav}</strong></div>
          <div className="topbar-actions">
            <div className="live-status"><span className={`live-pulse ${connection}`} /> <span>{connection === "connected" ? (sensorConnected ? "C++ engine live · sensor" : "C++ engine live") : connection === "reconnecting" ? "Reconnecting…" : connection === "offline" ? "Engine offline" : "Connecting…"}</span></div>
            <button
              className={`voice-status-button ${voiceAlerts.isMuted ? "is-muted" : voiceAlerts.isSpeaking ? "is-speaking" : voiceAlerts.isSupported ? "is-ready" : "is-unsupported"}`}
              type="button"
              onClick={() => {
                if (!voiceAlerts.isSupported) return notify("Speech alerts are not supported in this browser");
                voiceAlerts.toggleMuted();
                notify(voiceAlerts.isMuted ? "Voice alerts enabled" : "Voice alerts muted");
              }}
              aria-pressed={!voiceAlerts.isMuted}
              aria-label={voiceAlerts.isSupported ? `Voice alerts ${voiceAlerts.isMuted ? "muted" : "active"}` : "Voice alerts unavailable"}
              title={voiceAlerts.isSupported ? "Toggle automatic spoken weather alerts" : "Speech alerts are not supported in this browser"}
            >
              {voiceAlerts.isMuted ? <BellOff size={14} /> : <Bell size={14} />}
              <span className="voice-status-label">Voice {voiceAlerts.isMuted ? "muted" : voiceAlerts.isSpeaking ? "speaking" : voiceAlerts.isSupported ? "on" : "unavailable"}</span>
              <span className="voice-status-dot" aria-hidden="true" />
            </button>
            <button className="icon-button notification-button" aria-label={`Notifications${unseenEvents ? `, ${unseenEvents} new` : ""}`} onClick={() => { setSeenEventCount(events.length); scrollToSection("section-history", "History"); }}><Bell size={18} />{unseenEvents > 0 && <span className="notification-badge">{unseenEvents > 9 ? "9+" : unseenEvents}</span>}</button>
            <button type="button" className="avatar" onClick={() => setSettingsOpen(true)} aria-label="Open settings">{initialsOf(displayName)}</button>
          </div>
        </header>

        <div className="content-wrap">
          <section className="page-intro" id="section-overview">
            <div><p className="eyebrow">{todayLabel} <span className="eyebrow-line" /></p><h1>{greetingFor(now)}, <em className="script-accent">{displayName || "there"}.</em></h1><p className="intro-copy">{introCopy}</p></div>
            <div className="intro-controls"><button className={`mode-button ${mode === "SIMULATION" ? "simulation" : ""}`} onClick={switchMode} title={mode === "REAL_SYNC" ? "Switch to the storm test" : "Return to live weather"}><Radio size={15} /> {mode === "REAL_SYNC" ? "Live weather" : "Storm test running"}<span className="mode-switch-dot" /></button><button className="outline-button" onClick={exportData}><Download size={15} /> Export log</button></div>
          </section>

          <section className="hero-grid">
            <article className="hero-card" style={{ backgroundImage: `linear-gradient(90deg, rgba(8, 10, 12, .96) 0%, rgba(8, 10, 12, .82) 48%, rgba(8, 10, 12, .3) 100%), url(${HERO_URL})` }}>
              <div className="hero-copy"><div className="hero-kicker"><span className="kicker-marker" /> CURRENT CONDITIONS</div><div className="hero-status-row"><div><h2>{hasLiveWeather ? selectedLevel.label : "Checking the sky…"}</h2><p>{hasLiveWeather ? `${selectedWeather.temperature}° · ${selectedLevel.note}` : "Loading live conditions"}</p></div><div className={`condition-pill ${getToneClass(selectedLevel.tone)}`}><CloudDrizzle size={15} /> {!hasLiveWeather ? "Loading" : selectedLevelKey === "NO_RAIN" ? "Dry" : `${selectedWeather.precipitation.toFixed(1)} mm/h`}</div></div><div className="hero-bottom"><div className="hero-location"><MapPin size={14} /><span>{selectedWeather.name}, {selectedWeather.country}</span><span className="location-divider" /> <span>{hasLiveWeather ? locationWeather : "—"}</span></div><div className="last-updated">{hasLiveWeather ? `Observed ${localClock(selectedWeather.observedAt)} local time` : "Waiting for Open-Meteo"}</div></div></div>
            </article>
            <article className="intensity-card"><div className="panel-heading"><div><p className="eyebrow">Sensor signal</p><h3>Rain intensity</h3></div><span className="status-tag">5-READING AVG</span></div><MiniGauge value={current.value} /><div className="intensity-footer"><span className="trend-label"><span className={`trend-icon ${trend >= 0 ? "up" : "down"}`}>{trend >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}</span>{trend >= 0 ? "Building" : "Clearing"}</span><span className="muted-text">{sourceLabel} · vs 9 s ago</span></div></article>
          </section>

          <section className="metrics-grid" aria-label="Today summary">
            <article className="metric-card"><div className="metric-icon teal"><Gauge size={17} /></div><div><span>Peak intensity</span><strong>{peak.toFixed(1)}<small>%</small></strong></div><span className="metric-foot">Last {historyMinutes} min</span></article>
            <article className="metric-card"><div className="metric-icon saffron"><Zap size={17} /></div><div><span>Auto events</span><strong>{actions.filter((action) => action.active).length}<small> active</small></strong></div><span className="metric-foot">Of 4 rules</span></article>
            <article className="metric-card"><div className="metric-icon blue"><Activity size={17} /></div><div><span>Average reading</span><strong>{average.toFixed(1)}<small>%</small></strong></div><span className="metric-foot">Last {historyMinutes} min</span></article>
            <article className="metric-card"><div className="metric-icon rust"><ShieldCheck size={17} /></div><div><span>System health</span><strong className="health-value">{health.label}</strong></div><span className="metric-foot" title={health.detail}><span className={`health-dot ${health.ok ? "" : "is-warning"}`} /> {readingAgeSeconds === null ? "No reading yet" : `Last reading ${readingAgeSeconds} s ago`}</span></article>
          </section>

          <section className="location-grid">
            <article className="panel globe-panel">
              <div className="panel-heading panel-heading-large"><div><p className="eyebrow">Global weather atlas</p><h3>Find the signal anywhere</h3></div><span className="status-tag">{globePlaces.length} PLACES</span></div>
              <GlobeWeather places={globePlaces} selectedId={selectedPlace.id} onSelect={selectPlace} onPickCoordinates={selectCoordinates} />
            </article>
            <article className="panel selected-location-panel">
              <div className="panel-heading"><div><p className="eyebrow">Selected location</p><h3>{selectedWeather.name}</h3></div><span className="location-emoji" aria-hidden="true">{selectedWeather.emoji}</span></div>
              <div className="location-country">{selectedWeather.country} <span className="location-divider" /> <span>{selectedWeather.timezone.replace(/_/g, " ")}</span></div>
              {selectedWeather.locationDetail && <div className="location-detail"><MapPin size={12} /><span>{selectedWeather.locationDetail}</span><small>{selectedWeather.locationDetailSource === "google" ? "Google Maps precision" : selectedWeather.locationDetailSource === "openstreetmap" ? "OpenStreetMap detail" : selectedWeather.locationDetailType === "society" ? "Mapped society / building" : selectedWeather.locationDetailType === "neighborhood" ? "Mapped neighbourhood" : selectedWeather.locationDetailType === "street" ? "Mapped street" : "Mapped postcode"}</small></div>}
              <div className={`location-source ${locationStatus}`} aria-live="polite"><span className="location-source-dot" />{locationStatus === "requesting" ? "Locating your precise area…" : locationStatus === "located" ? liveLocationEnabled ? "Live location tracking active" : "Using your current location" : locationStatus === "denied" ? "Location permission unavailable" : locationStatus === "unavailable" ? "Could not detect your location" : "Select a city or click the globe"}{(locationStatus === "denied" || locationStatus === "unavailable") && <button type="button" onClick={() => requestVisitorLocation(true)}>Use precise location</button>}{locationStatus === "located" && <button type="button" onClick={() => requestVisitorLocation(true)}>Refresh area</button>}</div>
              <form className="location-search-form" onSubmit={(event) => { event.preventDefault(); void searchPlace(); }}><Search size={15} /><input value={placeQuery} onChange={(event) => setPlaceQuery(event.target.value)} placeholder="Search any city or country" aria-label="Search any city or country" /><button type="submit" aria-label="Search location"><ArrowUpRight size={15} /></button></form>
              <div className="selected-weather-main"><div><span className="selected-temperature">{hasLiveWeather ? `${selectedWeather.temperature}°` : "—"}</span><strong>{hasLiveWeather ? selectedWeather.summary : isWeatherLoading ? "Loading live weather…" : "Live weather unavailable"}</strong></div><span className="selected-weather-emoji" aria-hidden="true">{hasLiveWeather ? selectedWeather.emoji : "🌡️"}</span></div>
              <div className="selected-weather-stats"><div><span>Humidity</span><strong>{hasLiveWeather ? `${selectedWeather.humidity}%` : "—"}</strong></div><div><span>Wind</span><strong>{hasLiveWeather ? `${selectedWeather.wind} km/h` : "—"}</strong></div><div><span>Rain now</span><strong>{hasLiveWeather ? `${selectedWeather.precipitation.toFixed(1)} mm/h` : "—"}</strong></div></div>
              <div className="location-country">{hasLiveWeather ? `Rain chance this hour ${selectedWeather.rainChance}% · observed ${localClock(selectedWeather.observedAt)} local · Open-Meteo` : "Source: Open-Meteo (refreshes every 10 minutes)"}</div>
              <div className="city-rail" aria-label="Featured cities">{WEATHER_PLACES.slice(0, 6).map((place) => <button key={place.id} type="button" className={place.id === selectedPlace.id ? "active" : ""} onClick={() => void selectPlace(place)}>{place.name}</button>)}</div>
            </article>
          </section>

          <section className="data-grid">
            <article className="panel chart-panel" id="section-live"><div className="panel-heading panel-heading-large"><div><p className="eyebrow">Live telemetry</p><h3>Intensity over time</h3></div><div className="chart-controls"><button className={`period-button ${chartPeriod === "live" ? "active" : ""}`} onClick={() => setChartPeriod("live")}>Last 72 s</button><button className={`period-button ${chartPeriod === "hour" ? "active" : ""}`} onClick={() => setChartPeriod("hour")}>Last hour</button></div></div><Chart readings={chartReadings} /><div className="chart-legend"><span><i className="legend-line" /> Smoothed sensor signal</span><span><i className="legend-dot" /> Latest {current.value.toFixed(1)}%</span><span className="chart-source">Source: {sourceLabel}{chartPeriod === "hour" ? ` · ${readings.length} readings` : ""}</span></div></article>

            <article className="panel outlook-panel"><div className="panel-heading"><div><p className="eyebrow">Local outlook</p><h3>Next few hours</h3></div><button className="icon-button" onClick={() => void selectPlace(selectedPlace)} aria-label="Refresh outlook"><CloudRain size={18} /></button></div><div className="outlook-location"><MapPin size={14} /> {selectedWeather.name}, {selectedWeather.country}<span className="outlook-time">{selectedWeather.timezone.replace(/_/g, " ")}</span></div><div className="outlook-main"><div><span className="outlook-temp">{hasLiveWeather ? `${selectedWeather.temperature}°` : "—"}</span><span className="outlook-weather">{hasLiveWeather ? nextThreeHours.title : "Loading forecast…"}</span></div><span className="outlook-weather-emoji" aria-hidden="true">{hasLiveWeather ? selectedWeather.emoji : "🌡️"}</span></div><div className="outlook-meta">{(selectedWeather.hourly?.slice(1, 4) ?? []).map((hour) => <div key={hour.time}><span>{hourLabel(hour.time)}</span><strong>{hour.probability}% · {hour.precipitation.toFixed(1)} mm</strong></div>)}{!selectedWeather.hourly && <div><span>Next hours</span><strong>—</strong></div>}</div><div className="outlook-meta"><div><span>Humidity</span><strong>{hasLiveWeather ? `${selectedWeather.humidity}%` : "—"}</strong></div><div><span>Wind</span><strong>{hasLiveWeather ? `${selectedWeather.wind} km/h` : "—"}</strong></div><div><span>Rain chance</span><strong>{hasLiveWeather ? `${selectedWeather.rainChance}%` : "—"}</strong></div></div></article>
          </section>

          <section className="lower-grid">
            <article className="panel actions-panel" id="section-automation"><div className="panel-heading"><div><p className="eyebrow">Smart automations</p><h3>Useful next actions</h3></div><span className="status-tag">{actions.filter((action) => action.active).length} OF 4 ACTIVE</span></div><div className="actions-list">{actions.map(({ id, icon: Icon, title, detail, active, state, tone }) => <div key={id} className={`action-row ${active ? "is-active" : ""}`}><div className={`action-icon ${getToneClass(tone)}`}><Icon size={17} /></div><div className="action-copy"><strong>{title}</strong><span>{detail} {RULE_TEXT[id]}</span></div><div className={`action-state ${active ? getToneClass(tone) : "quiet"}`}><span className="state-dot" />{state}</div></div>)}</div></article>

            <article className="panel log-panel" id="section-history"><div className="panel-heading"><div><p className="eyebrow">Activity</p><h3>Recent events</h3></div><span className="status-tag">{events.length} LOGGED</span></div><div className="event-list">{events.slice(0, showAllEvents ? EVENT_LOG_LIMIT : 4).map((event) => { const EventIcon = EVENT_ICONS[event.deviceId] ?? Radio; return <div key={event.id} className="event-row"><div className={`event-mark ${event.type === "action" ? "saffron" : "teal"}`}><EventIcon size={14} /></div><div><strong>{event.deviceName} {event.type === "action" ? "turned on" : "cleared"}</strong><span>{event.message}</span></div><time>{formatTime(new Date(event.timestamp))}</time></div>; })}{!events.length && <div className="event-row"><div className="event-mark blue"><Radio size={14} /></div><div><strong>{connection === "connected" ? "No advisory changes yet" : "Waiting for the C++ engine"}</strong><span>{connection === "connected" ? `Watching ${selectedWeather.name}; every advisory change is logged here` : "Advisory events are logged once the engine is live"}</span></div><time>{current.time}</time></div>}</div>{events.length > 4 && <button className="log-footer" onClick={() => setShowAllEvents((value) => !value)}>{showAllEvents ? "Show recent only" : `View all ${events.length} events`} <ArrowUpRight size={14} /></button>}</article>
          </section>

          <section className="forecast-strip"><div className="forecast-intro"><p className="eyebrow">Forecast ribbon</p><h3>Plan around the weather</h3><p>Small details that make the next decision easier.</p></div>{[{ key: "next", hours: selectedWeather.hourly?.slice(1, 4), outlook: nextThreeHours }, { key: "later", hours: selectedWeather.hourly?.slice(4, 7), outlook: laterHours }].map(({ key, hours, outlook }) => <div key={key} className="forecast-card"><img src={outlook.wet ? DRIZZLE_URL : CLEAR_URL} alt={outlook.wet ? "A balcony in the rain" : "Sun breaking through clouds"} /><div><span>{hours?.length ? `${hourLabel(hours[0].time)}–${hourLabel(hours[hours.length - 1].time)}` : "Loading"}</span><strong>{outlook.title}</strong><small>{hours?.length ? `${outlook.advice} · up to ${outlook.peakChance}%` : outlook.advice}</small></div>{outlook.wet ? <CloudDrizzle size={20} /> : <SunMedium size={20} />}</div>)}<button className="forecast-more" onClick={() => setShowForecastDetails((value) => !value)} aria-expanded={showForecastDetails}><span>{showForecastDetails ? "Hide details" : "12-hour table"}</span><ArrowUpRight size={17} /></button></section>
          {showForecastDetails && <section className="panel forecast-table-panel" aria-label="12-hour forecast"><div className="panel-heading"><div><p className="eyebrow">Hourly forecast · {selectedWeather.name}</p><h3>Next 12 hours</h3></div><span className="status-tag">OPEN-METEO</span></div>{selectedWeather.hourly?.length ? <table className="forecast-table"><thead><tr><th>Hour</th><th>Conditions</th><th>Rain chance</th><th>Rain</th></tr></thead><tbody>{selectedWeather.hourly.map((hour) => <tr key={hour.time}><td>{hourLabel(hour.time)}</td><td>{weatherCodeToSummary(hour.code)}</td><td>{hour.probability}%</td><td>{hour.precipitation.toFixed(1)} mm</td></tr>)}</tbody></table> : <p className="muted-text">The hourly forecast appears once live weather has loaded.</p>}</section>}

          <footer className="page-footer"><span>RainDetector / Calm weather intelligence for everyday decisions.</span><div><span className={`voice-footer-status ${voiceAlerts.isMuted ? "is-muted" : voiceAlerts.isSupported ? "is-active" : "is-unsupported"}`}><span className="voice-status-dot" />{voiceAlerts.isMuted ? "Voice alerts muted" : voiceAlerts.isSupported ? voiceAlerts.isArmed ? "Voice alerts armed" : "Voice alerts ready after first interaction" : "Voice alerts unavailable"}</span>{voiceAlerts.lastSpokenAlert && <span className="voice-last-alert" title={voiceAlerts.lastSpokenAlert}>Last spoken: {voiceAlerts.lastSpokenAlert}</span>}<span className="footer-divider" /><span>Sensor every 3 s · weather every 10 min</span></div></footer>
        </div>
      </main>
      {settingsOpen && (
        <div className="settings-backdrop" role="presentation" onClick={() => setSettingsOpen(false)}>
          <div className="settings-dialog" role="dialog" aria-modal="true" aria-label="Settings" onClick={(event) => event.stopPropagation()}>
            <div className="panel-heading"><div><p className="eyebrow">Settings</p><h3>Your dashboard</h3></div><button className="icon-button" onClick={() => setSettingsOpen(false)} aria-label="Close settings"><X size={18} /></button></div>
            <label className="settings-field"><span>Your name (used in the greeting)</span><input value={displayName} onChange={(event) => saveDisplayName(event.target.value)} maxLength={24} /></label>
            <div className="settings-field"><span>Voice alerts</span><button type="button" className="outline-button" onClick={() => voiceAlerts.isSupported && voiceAlerts.toggleMuted()} disabled={!voiceAlerts.isSupported}>{!voiceAlerts.isSupported ? "Not supported in this browser" : voiceAlerts.isMuted ? "Turn on" : "Turn off"}</button></div>
            <div className="settings-field"><span>Voice</span><small>{voiceAlerts.voiceProvider === "fish-audio" ? "Fish Audio custom voice (generated on the server)" : "Browser built-in voice"}</small><button type="button" className="outline-button" onClick={() => voiceAlerts.testVoice()}>Play a test alert</button></div>
            <div className="settings-field"><span>Reading source</span><strong>{sourceLabel}</strong></div>
            <div className="settings-field"><span>Hardware sensor</span><small>Send readings to <code>POST /api/sensor</code> with <code>{"{ \"value\": 0-100 }"}</code> or <code>{"{ \"wetness\": 0-1023 }"}</code>. See <code>hardware/README.md</code>.</small></div>
            <div className="settings-field"><span>System</span><small>{health.detail}</small></div>
          </div>
        </div>
      )}
      {toast && <Toast message={toast} onClose={() => setToast("")} />}
    </div>
  );
}
