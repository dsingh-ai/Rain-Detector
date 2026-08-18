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
  rainChance: number;
  precipitation: number;
  timezone: string;
  locationDetail?: string;
  locationDetailType?: "society" | "neighborhood" | "street" | "postcode";
  locationDetailSource?: "google" | "openstreetmap" | "bigdatacloud";
};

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

export function weatherCodeToEmoji(code: number | undefined) {
  if (code === undefined) return "🌦️";
  if (code === 0) return "☀️";
  if (code <= 3) return "🌤️";
  if (code <= 48) return "🌫️";
  if (code <= 57) return "🌦️";
  if (code <= 67) return "🌧️";
  if (code <= 77) return "🌨️";
  if (code <= 82) return "🌦️";
  return "⛈️";
}

export function weatherCodeToSummary(code: number | undefined) {
  if (code === undefined) return "Conditions available";
  if (code === 0) return "Clear skies";
  if (code <= 3) return "Partly cloudy";
  if (code <= 48) return "Low visibility";
  if (code <= 57) return "Drizzle nearby";
  if (code <= 67) return "Rain in the area";
  if (code <= 77) return "Wintry showers";
  if (code <= 82) return "Passing showers";
  return "Thunderstorm risk";
}
