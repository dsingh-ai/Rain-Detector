// Weather Office Editorial: locations are a calm, useful wayfinding layer. Keep weather data human-readable and let live values replace these sensible fallbacks when available.
export type WeatherPlace = {
  id: string;
  name: string;
  country: string;
  latitude: number;
  longitude: number;
  emoji: string;
  summary: string;
  temperature: number;
  humidity: number;
  wind: number;
  /** Probability of precipitation for the current hour, in per cent. */
  rainChance: number;
  /** Current rain rate in mm per hour (Open-Meteo reports a 15-minute total; it is converted). */
  precipitation: number;
  timezone: string;
  locationDetail?: string;
  locationDetailType?: "society" | "neighborhood" | "street" | "postcode";
  locationDetailSource?: "google" | "openstreetmap" | "bigdatacloud";
  /** WMO weather code of the current observation. */
  weatherCode?: number;
  /** Local time of the observation at the place, e.g. "2026-11-15T17:45". Absent until live data arrives. */
  observedAt?: string;
  /** The current hour and the hours after it, in the place's local time. */
  hourly?: HourForecast[];
};

export type HourForecast = {
  time: string;
  probability: number;
  precipitation: number;
  code: number;
};

export type RainLevelKey = "NO_RAIN" | "LIGHT" | "MODERATE" | "HEAVY";

const LEVEL_ORDER: RainLevelKey[] = ["NO_RAIN", "LIGHT", "MODERATE", "HEAVY"];

// Standard rain-rate bands (mm per hour): light below 2.5, moderate below 7.6, heavy from 7.6.
export function rainRateToLevel(millimetresPerHour: number): RainLevelKey {
  if (millimetresPerHour < 0.1) return "NO_RAIN";
  if (millimetresPerHour < 2.5) return "LIGHT";
  if (millimetresPerHour < 7.6) return "MODERATE";
  return "HEAVY";
}

// Rain intensity implied by the WMO weather code itself (snow and fog are not rain).
export function weatherCodeToRainLevel(code: number | undefined): RainLevelKey {
  if (code === undefined) return "NO_RAIN";
  if ([51, 53, 55, 56, 57, 61, 66, 80].includes(code)) return "LIGHT";
  if ([63, 67, 81, 95].includes(code)) return "MODERATE";
  if ([65, 82, 96, 99].includes(code)) return "HEAVY";
  return "NO_RAIN";
}

/** The stronger of what the measured rate and the reported weather code say. */
export function currentRainLevel(place: Pick<WeatherPlace, "precipitation" | "weatherCode">): RainLevelKey {
  const byRate = LEVEL_ORDER.indexOf(rainRateToLevel(place.precipitation));
  const byCode = LEVEL_ORDER.indexOf(weatherCodeToRainLevel(place.weatherCode));
  return LEVEL_ORDER[Math.max(byRate, byCode)];
}

export function isThunderstorm(code: number | undefined) {
  return code !== undefined && code >= 95;
}

type OpenMeteoResponse = {
  current?: { time?: string; interval?: number; temperature_2m?: number; relative_humidity_2m?: number; precipitation?: number; weather_code?: number; wind_speed_10m?: number };
  hourly?: { time?: string[]; precipitation_probability?: number[]; precipitation?: number[]; weather_code?: number[] };
  timezone?: string;
};

/** Live conditions and the next hours for a place, from Open-Meteo (no key needed). */
export async function fetchPlaceWeather(place: WeatherPlace): Promise<WeatherPlace> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(place.latitude));
  url.searchParams.set("longitude", String(place.longitude));
  url.searchParams.set("current", "temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m");
  url.searchParams.set("hourly", "precipitation_probability,precipitation,weather_code");
  // Two days so "the next few hours" still works late in the evening.
  url.searchParams.set("forecast_days", "2");
  url.searchParams.set("timezone", "auto");
  const response = await fetch(url);
  if (!response.ok) throw new Error("Weather service unavailable");
  const data = (await response.json()) as OpenMeteoResponse;
  const current = data.current ?? {};
  if (current.temperature_2m === undefined || !current.time) throw new Error("Weather service returned no current conditions");

  // Hourly arrays start at local midnight, so find the row for the current hour.
  const times = data.hourly?.time ?? [];
  const currentHour = current.time.slice(0, 13);
  const startIndex = Math.max(0, times.findIndex((time) => time.slice(0, 13) === currentHour));
  const hourly: HourForecast[] = times.slice(startIndex, startIndex + 12).map((time, offset) => ({
    time,
    probability: Math.round(data.hourly?.precipitation_probability?.[startIndex + offset] ?? 0),
    precipitation: Number((data.hourly?.precipitation?.[startIndex + offset] ?? 0).toFixed(1)),
    code: data.hourly?.weather_code?.[startIndex + offset] ?? 0,
  }));

  // `current.precipitation` is the total over the last `interval` seconds (15 minutes); scale it to mm per hour.
  const intervalSeconds = current.interval && current.interval > 0 ? current.interval : 900;
  const rainRate = (current.precipitation ?? 0) * (3600 / intervalSeconds);

  return {
    ...place,
    emoji: weatherCodeToEmoji(current.weather_code),
    summary: weatherCodeToSummary(current.weather_code),
    weatherCode: current.weather_code,
    temperature: Math.round(current.temperature_2m),
    humidity: Math.round(current.relative_humidity_2m ?? place.humidity),
    wind: Math.round(current.wind_speed_10m ?? place.wind),
    rainChance: hourly[0]?.probability ?? 0,
    precipitation: Number(rainRate.toFixed(1)),
    timezone: data.timezone ?? place.timezone,
    observedAt: current.time,
    hourly,
  };
}

/** "17:45" from a local ISO time such as "2026-11-15T17:45". */
export function localClock(isoLocal: string | undefined) {
  return isoLocal ? isoLocal.slice(11, 16) : "";
}

export const WEATHER_PLACES: WeatherPlace[] = [
  { id: "new-delhi", name: "New Delhi", country: "IN", latitude: 28.61, longitude: 77.21, emoji: "🌦️", summary: "Passing showers", temperature: 31, humidity: 68, wind: 14, rainChance: 42, precipitation: .1, timezone: "Asia/Kolkata" },
  { id: "london", name: "London", country: "GB", latitude: 51.51, longitude: -0.13, emoji: "🌧️", summary: "Light rain", temperature: 17, humidity: 79, wind: 18, rainChance: 64, precipitation: .4, timezone: "Europe/London" },
  { id: "new-york", name: "New York", country: "US", latitude: 40.71, longitude: -74.01, emoji: "⛅", summary: "Bright intervals", temperature: 23, humidity: 59, wind: 11, rainChance: 18, precipitation: 0, timezone: "America/New_York" },
  { id: "tokyo", name: "Tokyo", country: "JP", latitude: 35.68, longitude: 139.65, emoji: "🌤️", summary: "Warm and bright", temperature: 27, humidity: 62, wind: 9, rainChance: 22, precipitation: 0, timezone: "Asia/Tokyo" },
  { id: "sydney", name: "Sydney", country: "AU", latitude: -33.87, longitude: 151.21, emoji: "🌊", summary: "Coastal breeze", temperature: 19, humidity: 71, wind: 22, rainChance: 31, precipitation: .1, timezone: "Australia/Sydney" },
  { id: "nairobi", name: "Nairobi", country: "KE", latitude: -1.29, longitude: 36.82, emoji: "⛈️", summary: "Storm risk", temperature: 22, humidity: 73, wind: 12, rainChance: 58, precipitation: .7, timezone: "Africa/Nairobi" },
  { id: "reykjavik", name: "Reykjavik", country: "IS", latitude: 64.15, longitude: -21.94, emoji: "🌨️", summary: "Cold showers", temperature: 8, humidity: 83, wind: 27, rainChance: 61, precipitation: .3, timezone: "Atlantic/Reykjavik" },
  { id: "sao-paulo", name: "São Paulo", country: "BR", latitude: -23.55, longitude: -46.63, emoji: "🌧️", summary: "Afternoon rain", temperature: 21, humidity: 76, wind: 15, rainChance: 52, precipitation: .4, timezone: "America/Sao_Paulo" },
  { id: "cairo", name: "Cairo", country: "EG", latitude: 30.04, longitude: 31.24, emoji: "🌞", summary: "Clear and hot", temperature: 35, humidity: 29, wind: 16, rainChance: 2, precipitation: 0, timezone: "Africa/Cairo" },
  { id: "singapore", name: "Singapore", country: "SG", latitude: 1.35, longitude: 103.82, emoji: "🌦️", summary: "Tropical showers", temperature: 29, humidity: 81, wind: 8, rainChance: 66, precipitation: .6, timezone: "Asia/Singapore" },
  { id: "vancouver", name: "Vancouver", country: "CA", latitude: 49.28, longitude: -123.12, emoji: "☁️", summary: "Cloud cover", temperature: 15, humidity: 72, wind: 13, rainChance: 37, precipitation: .1, timezone: "America/Vancouver" },
  { id: "santiago", name: "Santiago", country: "CL", latitude: -33.45, longitude: -70.67, emoji: "☀️", summary: "Clear skies", temperature: 25, humidity: 38, wind: 10, rainChance: 5, precipitation: 0, timezone: "America/Santiago" },
];

// WMO weather interpretation codes, as used by Open-Meteo.
const WMO_CODES: Record<number, { summary: string; emoji: string }> = {
  0: { summary: "Clear sky", emoji: "☀️" },
  1: { summary: "Mainly clear", emoji: "🌤️" },
  2: { summary: "Partly cloudy", emoji: "⛅" },
  3: { summary: "Overcast", emoji: "☁️" },
  45: { summary: "Fog", emoji: "🌫️" },
  48: { summary: "Freezing fog", emoji: "🌫️" },
  51: { summary: "Light drizzle", emoji: "🌦️" },
  53: { summary: "Drizzle", emoji: "🌦️" },
  55: { summary: "Dense drizzle", emoji: "🌧️" },
  56: { summary: "Light freezing drizzle", emoji: "🌧️" },
  57: { summary: "Freezing drizzle", emoji: "🌧️" },
  61: { summary: "Light rain", emoji: "🌦️" },
  63: { summary: "Moderate rain", emoji: "🌧️" },
  65: { summary: "Heavy rain", emoji: "🌧️" },
  66: { summary: "Light freezing rain", emoji: "🌧️" },
  67: { summary: "Heavy freezing rain", emoji: "🌧️" },
  71: { summary: "Light snow", emoji: "🌨️" },
  73: { summary: "Snow", emoji: "🌨️" },
  75: { summary: "Heavy snow", emoji: "❄️" },
  77: { summary: "Snow grains", emoji: "🌨️" },
  80: { summary: "Light rain showers", emoji: "🌦️" },
  81: { summary: "Rain showers", emoji: "🌧️" },
  82: { summary: "Violent rain showers", emoji: "⛈️" },
  85: { summary: "Light snow showers", emoji: "🌨️" },
  86: { summary: "Heavy snow showers", emoji: "❄️" },
  95: { summary: "Thunderstorm", emoji: "⛈️" },
  96: { summary: "Thunderstorm with hail", emoji: "⛈️" },
  99: { summary: "Thunderstorm with heavy hail", emoji: "⛈️" },
};

export function weatherCodeToEmoji(code: number | undefined) {
  return (code !== undefined && WMO_CODES[code]?.emoji) || "🌡️";
}

export function weatherCodeToSummary(code: number | undefined) {
  return (code !== undefined && WMO_CODES[code]?.summary) || "Conditions unavailable";
}
