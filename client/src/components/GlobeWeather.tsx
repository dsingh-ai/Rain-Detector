/* Weather Office Editorial / supplied globe: a tactile rotating earth texture that turns a click into a weather lookup. */
import { useMemo } from "react";
import type { WeatherPlace } from "../lib/weather";
import RotatingEarth from "./ui/wireframe-dotted-globe";

type GlobeWeatherProps = {
  places: WeatherPlace[];
  selectedId: string;
  onSelect: (place: WeatherPlace) => void;
  onPickCoordinates: (latitude: number, longitude: number) => void;
};

export function GlobeWeather({ places, selectedId, onPickCoordinates }: GlobeWeatherProps) {
  const selectedPlace = useMemo(() => places.find((place) => place.id === selectedId), [places, selectedId]);
  return (
    <div className="globe-visual dotted-globe" aria-label="Interactive world weather globe">
      <RotatingEarth selectedPlace={selectedPlace} onPickCoordinates={onPickCoordinates} />
    </div>
  );
}
