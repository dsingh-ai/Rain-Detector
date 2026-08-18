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
import { WEATHER_PLACES, weatherCodeToEmoji, weatherCodeToSummary, type WeatherPlace } from "../lib/weather";

type RainLevel = "NO_RAIN" | "LIGHT" | "MODERATE" | "HEAVY";
type Tone = "teal" | "saffron" | "rust" | "blue";
type LocationStatus = "idle" | "requesting" | "located" | "denied" | "unavailable";

type Reading = {
  value: number;
  time: string;
  level: RainLevel;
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

const LEVEL_COPY: Record<RainLevel, { label: string; tone: Tone; note: string }> = {
  NO_RAIN: { label: "No rain", tone: "teal", note: "Clear enough to leave the windows open." },
  LIGHT: { label: "Light rain", tone: "saffron", note: "A light shower is moving through the area." },
  MODERATE: { label: "Moderate rain", tone: "saffron", note: "The wet-weather plan is now in effect." },
  HEAVY: { label: "Heavy rain", tone: "rust", note: "Visibility and road conditions may be affected." },
};

const navItems = [
  { label: "Overview", icon: HomeIcon },
  { label: "Live readings", icon: Activity },
  { label: "Automation", icon: SlidersHorizontal },
  { label: "History", icon: Waves },
];

const baseReadings: Reading[] = [
  { value: 9, time: "10:42", level: "NO_RAIN" },
  { value: 12, time: "10:45", level: "NO_RAIN" },
  { value: 10, time: "10:48", level: "NO_RAIN" },
  { value: 18, time: "10:51", level: "LIGHT" },
  { value: 16, time: "10:54", level: "LIGHT" },
  { value: 21, time: "10:57", level: "LIGHT" },
  { value: 17, time: "11:00", level: "LIGHT" },
  { value: 14, time: "11:03", level: "NO_RAIN" },
  { value: 12, time: "11:06", level: "NO_RAIN" },
  { value: 15, time: "11:09", level: "LIGHT" },
  { value: 12, time: "11:12", level: "NO_RAIN" },
  { value: 11, time: "11:15", level: "NO_RAIN" },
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

function makeDemoReading(previous: number): Reading {
  const drift = (Math.random() - 0.54) * 9;
  const value = Math.max(3, Math.min(96, Number((previous + drift).toFixed(1))));
  return { value, time: formatTime(), level: getLevel(value) };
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

function useRainData() {
  const [readings, setReadings] = useState<Reading[]>(baseReadings);
  const [connection, setConnection] = useState<"connected" | "demo">("demo");
  const [location, setLocation] = useState("New Delhi, IN");
  const [mode, setMode] = useState<"REAL_SYNC" | "SIMULATION">("REAL_SYNC");

  useEffect(() => {
    let ws: WebSocket | null = null;
    let demoTimer: number | undefined;
    let hasLiveData = false;

    const startDemo = () => {
      if (demoTimer) return;
      setConnection("demo");
      demoTimer = window.setInterval(() => {
        setReadings((current) => [...current.slice(-23), makeDemoReading(current[current.length - 1]?.value ?? 12)]);
      }, 3400);
    };

    try {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${protocol}//${window.location.host}`);
      ws.onopen = () => setConnection("connected");
      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          if (message.type === "INIT" && message.userLocation?.city) setLocation(message.userLocation.city);
          if (message.type === "SENSOR_UPDATE") {
            hasLiveData = true;
            const reading = message.reading;
            setReadings((current) => [...current.slice(-23), { value: reading.smoothed, time: formatTime(new Date(reading.timestamp)), level: reading.level.key }]);
          }
        } catch {
          // Keep the dashboard readable even if an upstream message is malformed.
        }
      };
      ws.onerror = () => {
        if (!hasLiveData) startDemo();
      };
      ws.onclose = () => {
        if (!hasLiveData) startDemo();
      };
    } catch {
      startDemo();
    }

    return () => {
      if (demoTimer) window.clearInterval(demoTimer);
      ws?.close();
    };
  }, []);

  return { readings, connection, location, mode, setMode };
}

async function fetchPlaceWeather(place: WeatherPlace): Promise<WeatherPlace> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(place.latitude));
  url.searchParams.set("longitude", String(place.longitude));
  url.searchParams.set("current", "temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m");
  url.searchParams.set("hourly", "precipitation_probability");
  url.searchParams.set("forecast_days", "1");
  url.searchParams.set("timezone", "auto");
  const response = await fetch(url);
  if (!response.ok) throw new Error("Weather service unavailable");
  const data = await response.json() as { current?: Record<string, number>; hourly?: { precipitation_probability?: number[] }; timezone?: string };
  const current = data.current ?? {};
  return {
    ...place,
    emoji: weatherCodeToEmoji(current.weather_code),
    summary: weatherCodeToSummary(current.weather_code),
    temperature: Math.round(current.temperature_2m ?? place.temperature),
    humidity: Math.round(current.relative_humidity_2m ?? place.humidity),
    wind: Math.round(current.wind_speed_10m ?? place.wind),
    rainChance: Math.round(data.hourly?.precipitation_probability?.[0] ?? place.rainChance),
    precipitation: Number((current.precipitation ?? place.precipitation).toFixed(1)),
    timezone: data.timezone ?? place.timezone,
  };
}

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
      <div className="chart-x-labels"><span>10:00</span><span>10:30</span><span>11:00</span><span>Now</span></div>
    </div>
  );
}

function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  return <div className="toast"><Check size={15} /><span>{message}</span><button className="icon-button toast-close" onClick={onClose} aria-label="Dismiss message"><X size={14} /></button></div>;
}

export default function Home() {
  const { readings, connection, location, mode, setMode } = useRainData();
  const [activeNav, setActiveNav] = useState("Overview");
  const [toast, setToast] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showPreloader, setShowPreloader] = useState(true);

  const handlePreloaderComplete = useCallback(() => {
    setShowPreloader(false);
  }, []);
  const [selectedPlace, setSelectedPlace] = useState<WeatherPlace>(WEATHER_PLACES[0]);
  const [selectedWeather, setSelectedWeather] = useState<WeatherPlace>(WEATHER_PLACES[0]);
  const [placeQuery, setPlaceQuery] = useState("");
  const [isWeatherLoading, setIsWeatherLoading] = useState(false);
  const [locationStatus, setLocationStatus] = useState<LocationStatus>("idle");
  const [liveLocationEnabled, setLiveLocationEnabled] = useState(false);
  const locationRequestedRef = useRef(false);
  const locationWatchRef = useRef<number | null>(null);
  const lastTrackedCoordinatesRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const liveLocationRequestRef = useRef(false);
  const current = readings[readings.length - 1] ?? baseReadings[baseReadings.length - 1];
  const level = LEVEL_COPY[current.level];
  const peak = Math.max(...readings.map((reading) => reading.value));
  const average = readings.reduce((sum, reading) => sum + reading.value, 0) / readings.length;
  const trend = current.value - (readings[readings.length - 4]?.value ?? current.value);
  const locationWeather = selectedWeather.summary;
  const selectedLevelKey: RainLevel = selectedWeather.rainChance >= 70 ? "HEAVY" : selectedWeather.rainChance >= 40 ? "MODERATE" : selectedWeather.rainChance >= 18 ? "LIGHT" : "NO_RAIN";
  const selectedLevel = LEVEL_COPY[selectedLevelKey];
  const globePlaces = useMemo(() => WEATHER_PLACES.some((place) => place.id === selectedPlace.id) ? WEATHER_PLACES : [...WEATHER_PLACES, selectedPlace], [selectedPlace]);
  const severeWeather = selectedWeather.summary.toLowerCase().includes("thunder") || current.value >= 65 || selectedWeather.rainChance >= 80;
  const voiceAlerts = useWeatherVoiceAlerts({
    locationKey: selectedWeather.id,
    locationName: selectedWeather.name,
    temperature: selectedWeather.temperature,
    summary: selectedWeather.summary,
    rainChance: selectedWeather.rainChance,
    rainIntensity: current.value,
    severe: severeWeather,
    isLoading: isWeatherLoading,
  });

  const actions: Action[] = useMemo(() => [
    { id: "umbrella", icon: Umbrella, title: "Carry an umbrella", detail: "Useful if you’re stepping out in the next hour.", active: current.value >= 15, state: current.value >= 15 ? "Recommended" : "Not needed", tone: "saffron" },
    { id: "windows", icon: HomeIcon, title: "Close the windows", detail: "Keep home and balcony windows protected.", active: current.value >= 40, state: current.value >= 40 ? "Action required" : "Safe to open", tone: "blue" },
    { id: "laundry", icon: Waves, title: "Bring laundry in", detail: "Outdoor clotheslines are exposed to rain.", active: current.value >= 15, state: current.value >= 15 ? "Bring indoors" : "Safe outdoors", tone: "teal" },
    { id: "driving", icon: Wind, title: "Drive with caution", detail: "Wet roads can reduce grip and visibility.", active: current.value >= 65, state: current.value >= 65 ? "High risk" : "Normal roads", tone: "rust" },
  ], [current.value]);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 3200);
  };

  const selectPlace = async (place: WeatherPlace, source: "manual" | "visitor" = "manual") => {
    setSelectedPlace(place);
    setSelectedWeather(place);
    setIsWeatherLoading(true);
    try {
      const liveWeather = await fetchPlaceWeather(place);
      setSelectedWeather(liveWeather);
      if (source === "visitor") setLocationStatus("located");
      notify(`Weather updated for ${place.name}`);
    } catch {
      if (source === "visitor") setLocationStatus("unavailable");
      notify(`Showing the last known outlook for ${place.name}`);
    } finally {
      setIsWeatherLoading(false);
    }
  };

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
    setMode(next);
    notify(next === "REAL_SYNC" ? "Live weather sync is active" : "Storm simulation is ready to run");
    try {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}`);
      ws.onopen = () => { ws.send(JSON.stringify({ type: "SET_MODE", mode: next })); ws.close(); };
    } catch {
      // Demo mode still reflects the chosen mode locally.
    }
  };

  const exportData = () => {
    const csv = ["Timestamp,Intensity (%),Level", ...readings.map((reading) => `${reading.time},${reading.value.toFixed(1)},${LEVEL_COPY[reading.level].label}`)].join("\n");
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
      <RainBackground intensity={228} speed={0.92} color="rgba(250, 250, 250, .84)" angle={10} dropSize={{ min: 1.2, max: 2.5 }} lightningEnabled lightningFrequency={5} thunderEnabled={false} className="rain-background-layer" />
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
            <button key={label} className={`nav-item ${activeNav === label ? "active" : ""}`} onClick={() => { setActiveNav(label); setMobileNavOpen(false); }}>
              <Icon size={17} strokeWidth={activeNav === label ? 2.2 : 1.8} /> <span>{label}</span>
              {label === "Live readings" && <span className="nav-live-dot" />}
            </button>
          ))}
        </nav>

        <div className="sidebar-section-label">System</div>
        <nav className="secondary-nav" aria-label="System navigation">
          <button className="nav-item" onClick={() => notify("Alert rules are already watching the current sensor") }><Bell size={17} /><span>Alert rules</span><span className="nav-count">4</span></button>
          <button className="nav-item" onClick={() => notify("Settings panel is ready for the next connection") }><Settings2 size={17} /><span>Settings</span></button>
        </nav>

        <div className="sidebar-status">
          <div className="radar-thumb"><img src={RADAR_URL} alt="Radar texture" /><span className="radar-scan" /></div>
          <div><small>System health</small><strong><span className="health-dot" /> All systems normal</strong></div>
        </div>
        <div className="sidebar-footer"><span>RD / 01</span><span>v1.0.0</span></div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation"><Menu size={20} /></button>
          <div className="breadcrumb"><span>Workspace</span><ChevronDown size={14} /><strong>{activeNav}</strong></div>
          <div className="topbar-actions">
            <div className="live-status"><span className={`live-pulse ${connection}`} /> <span>{connection === "connected" ? "Live connection" : "Demo stream"}</span></div>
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
            <button className="icon-button" aria-label="Notifications" onClick={() => notify("No new alerts — the system is quiet")}><Bell size={18} /></button>
            <div className="avatar">AD</div>
          </div>
        </header>

        <div className="content-wrap">
          <section className="page-intro">
            <div><p className="eyebrow">Monday, 12 August 2026 <span className="eyebrow-line" /></p><h1>Good afternoon, <em className="script-accent">Daksh.</em></h1><p className="intro-copy">Rain is quiet right now. We’re watching the horizon for you.</p></div>
            <div className="intro-controls"><button className={`mode-button ${mode === "SIMULATION" ? "simulation" : ""}`} onClick={switchMode}><Radio size={15} /> {mode === "REAL_SYNC" ? "Live weather sync" : "Storm simulation"}<span className="mode-switch-dot" /></button><button className="outline-button" onClick={exportData}><Download size={15} /> Export log</button></div>
          </section>

          <section className="hero-grid">
            <article className="hero-card" style={{ backgroundImage: `linear-gradient(90deg, rgba(8, 10, 12, .96) 0%, rgba(8, 10, 12, .82) 48%, rgba(8, 10, 12, .3) 100%), url(${HERO_URL})` }}>
              <div className="hero-copy"><div className="hero-kicker"><span className="kicker-marker" /> CURRENT CONDITIONS</div><div className="hero-status-row"><div><h2>{selectedLevel.label}</h2><p>{selectedWeather.temperature}° · {selectedLevel.note}</p></div><div className={`condition-pill ${getToneClass(selectedLevel.tone)}`}><CloudDrizzle size={15} /> {selectedWeather.rainChance < 18 ? "Calm" : "Active"}</div></div><div className="hero-bottom"><div className="hero-location"><MapPin size={14} /><span>{selectedWeather.name}, {selectedWeather.country}</span><span className="location-divider" /> <span>{locationWeather}</span></div><div className="last-updated">Updated {current.time}</div></div></div>
            </article>
            <article className="intensity-card"><div className="panel-heading"><div><p className="eyebrow">Sensor signal</p><h3>Rain intensity</h3></div><span className="status-tag">5 MIN AVG</span></div><MiniGauge value={current.value} /><div className="intensity-footer"><span className="trend-label"><span className={`trend-icon ${trend >= 0 ? "up" : "down"}`}>{trend >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}</span>{trend >= 0 ? "Building" : "Clearing"}</span><span className="muted-text">vs. previous reading</span></div></article>
          </section>

          <section className="metrics-grid" aria-label="Today summary">
            <article className="metric-card"><div className="metric-icon teal"><Gauge size={17} /></div><div><span>Peak intensity</span><strong>{peak.toFixed(1)}<small>%</small></strong></div><span className="metric-foot">Today</span></article>
            <article className="metric-card"><div className="metric-icon saffron"><Zap size={17} /></div><div><span>Auto events</span><strong>{actions.filter((action) => action.active).length}<small> active</small></strong></div><span className="metric-foot">Of 4 rules</span></article>
            <article className="metric-card"><div className="metric-icon blue"><Activity size={17} /></div><div><span>Average reading</span><strong>{average.toFixed(1)}<small>%</small></strong></div><span className="metric-foot">Last hour</span></article>
            <article className="metric-card"><div className="metric-icon rust"><ShieldCheck size={17} /></div><div><span>System health</span><strong className="health-value">Healthy</strong></div><span className="metric-foot"><span className="health-dot" /> Online</span></article>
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
              <div className="selected-weather-main"><div><span className="selected-temperature">{isWeatherLoading ? "—" : `${selectedWeather.temperature}°`}</span><strong>{selectedWeather.summary}</strong></div><span className="selected-weather-emoji" aria-hidden="true">{selectedWeather.emoji}</span></div>
              <div className="selected-weather-stats"><div><span>Humidity</span><strong>{isWeatherLoading ? "—" : `${selectedWeather.humidity}%`}</strong></div><div><span>Wind</span><strong>{isWeatherLoading ? "—" : `${selectedWeather.wind} km/h`}</strong></div><div><span>Rain chance</span><strong>{isWeatherLoading ? "—" : `${selectedWeather.rainChance}%`}</strong></div></div>
              <div className="city-rail" aria-label="Featured cities">{WEATHER_PLACES.slice(0, 6).map((place) => <button key={place.id} type="button" className={place.id === selectedPlace.id ? "active" : ""} onClick={() => void selectPlace(place)}>{place.name}</button>)}</div>
            </article>
          </section>

          <section className="data-grid">
            <article className="panel chart-panel"><div className="panel-heading panel-heading-large"><div><p className="eyebrow">Live telemetry</p><h3>Intensity over time</h3></div><div className="chart-controls"><button className="period-button active">1 hour</button><button className="period-button" onClick={() => notify("Longer history is available from the History view")}>24 hours</button><button className="icon-button" onClick={() => notify("Chart view is already optimized for the current screen")}><MoreHorizontal size={18} /></button></div></div><Chart readings={readings} /><div className="chart-legend"><span><i className="legend-line" /> Smoothed sensor signal</span><span><i className="legend-dot" /> Latest {current.value.toFixed(1)}%</span><span className="chart-source">Source: local rain sensor</span></div></article>

            <article className="panel outlook-panel"><div className="panel-heading"><div><p className="eyebrow">Local outlook</p><h3>Next few hours</h3></div><button className="icon-button" onClick={() => void selectPlace(selectedPlace)} aria-label="Refresh outlook"><CloudRain size={18} /></button></div><div className="outlook-location"><MapPin size={14} /> {selectedWeather.name}, {selectedWeather.country}<span className="outlook-time">{selectedWeather.timezone.replace(/_/g, " ")}</span></div><div className="outlook-main"><div><span className="outlook-temp">{selectedWeather.temperature}°</span><span className="outlook-weather">{selectedWeather.summary}</span></div><span className="outlook-weather-emoji" aria-hidden="true">{selectedWeather.emoji}</span></div><div className="outlook-ruler"><span>Now</span><div className="ruler-line"><i style={{ left: "15%" }} /><i style={{ left: "45%" }} /><i style={{ left: "76%" }} /></div><span>15:00</span></div><div className="outlook-meta"><div><span>Humidity</span><strong>{selectedWeather.humidity}%</strong></div><div><span>Wind</span><strong>{selectedWeather.wind} km/h</strong></div><div><span>Rain chance</span><strong>{selectedWeather.rainChance}%</strong></div></div></article>
          </section>

          <section className="lower-grid">
            <article className="panel actions-panel"><div className="panel-heading"><div><p className="eyebrow">Smart automations</p><h3>Useful next actions</h3></div><button className="text-button" onClick={() => { setActiveNav("Automation"); notify("Automation rules are now in focus"); }}>View rules <ArrowUpRight size={14} /></button></div><div className="actions-list">{actions.map(({ id, icon: Icon, title, detail, active, state, tone }) => <div key={id} className={`action-row ${active ? "is-active" : ""}`}><div className={`action-icon ${getToneClass(tone)}`}><Icon size={17} /></div><div className="action-copy"><strong>{title}</strong><span>{detail}</span></div><div className={`action-state ${active ? getToneClass(tone) : "quiet"}`}><span className="state-dot" />{state}</div></div>)}</div></article>

            <article className="panel log-panel"><div className="panel-heading"><div><p className="eyebrow">Activity</p><h3>Recent events</h3></div><button className="icon-button" onClick={() => notify("Event log is up to date")} aria-label="More event options"><MoreHorizontal size={18} /></button></div><div className="event-list"><div className="event-row"><div className="event-mark teal"><CloudDrizzle size={14} /></div><div><strong>Reading returned to calm</strong><span>Sensor signal below light rain threshold</span></div><time>11:09</time></div><div className="event-row"><div className="event-mark saffron"><Umbrella size={14} /></div><div><strong>Umbrella advisory enabled</strong><span>Light rain detected in the last reading</span></div><time>10:57</time></div><div className="event-row"><div className="event-mark blue"><Radio size={14} /></div><div><strong>Live sync connected</strong><span>Weather baseline updated for {location}</span></div><time>10:42</time></div></div><button className="log-footer" onClick={() => { setActiveNav("History"); notify("Full activity history is now in focus"); }}>View full activity <ArrowUpRight size={14} /></button></article>
          </section>

          <section className="forecast-strip"><div className="forecast-intro"><p className="eyebrow">Forecast ribbon</p><h3>Plan around the weather</h3><p>Small details that make the next decision easier.</p></div><div className="forecast-card"><img src={DRIZZLE_URL} alt="A quiet balcony in drizzle" /><div><span>12:00–14:00</span><strong>Light drizzle</strong><small>Carry an umbrella</small></div><CloudDrizzle size={20} /></div><div className="forecast-card"><img src={CLEAR_URL} alt="Sun breaking through after rain" /><div><span>15:00–17:00</span><strong>Clearing skies</strong><small>Good time for a walk</small></div><SunMedium size={20} /></div><button className="forecast-more" onClick={() => notify("Detailed forecast view is coming next")}><span>See details</span><ArrowUpRight size={17} /></button></section>

          <footer className="page-footer"><span>RainDetector / Calm weather intelligence for everyday decisions.</span><div><span className={`voice-footer-status ${voiceAlerts.isMuted ? "is-muted" : voiceAlerts.isSupported ? "is-active" : "is-unsupported"}`}><span className="voice-status-dot" />{voiceAlerts.isMuted ? "Voice alerts muted" : voiceAlerts.isSupported ? voiceAlerts.isArmed ? "Voice alerts armed" : "Voice alerts ready after first interaction" : "Voice alerts unavailable"}</span>{voiceAlerts.lastSpokenAlert && <span className="voice-last-alert" title={voiceAlerts.lastSpokenAlert}>Last spoken: {voiceAlerts.lastSpokenAlert}</span>}<span className="footer-divider" /><span>Data refreshes every 3 seconds</span></div></footer>
        </div>
      </main>
      {toast && <Toast message={toast} onClose={() => setToast("")} />}
    </div>
  );
}
