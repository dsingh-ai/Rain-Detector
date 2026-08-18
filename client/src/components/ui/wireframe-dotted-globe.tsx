import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
// Vercel/shadcn monochrome globe: black sphere, white cartographic hierarchy, graphite grid, and a white selected-location signal.
import * as d3 from "d3";
import type { WeatherPlace } from "../../lib/weather";

type RotatingEarthProps = {
  width?: number;
  height?: number;
  className?: string;
  selectedPlace?: WeatherPlace;
  onPickCoordinates: (latitude: number, longitude: number) => void;
};

type DotData = { lng: number; lat: number };

const WORLD_DATA_URL = "https://raw.githubusercontent.com/martynafford/natural-earth-geojson/refs/heads/master/110m/physical/ne_110m_land.json";

function pointInPolygon(point: [number, number], polygon: number[][]) {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInFeature(point: [number, number], feature: any) {
  const geometry = feature.geometry;
  if (geometry.type === "Polygon") {
    if (!pointInPolygon(point, geometry.coordinates[0])) return false;
    return geometry.coordinates.slice(1).every((ring: number[][]) => !pointInPolygon(point, ring));
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.some((polygon: number[][][]) => {
      if (!pointInPolygon(point, polygon[0])) return false;
      return polygon.slice(1).every((ring) => !pointInPolygon(point, ring));
    });
  }
  return false;
}

function generateDotsInFeature(feature: any, dotSpacing = 16): DotData[] {
  const dots: DotData[] = [];
  const [[minLng, minLat], [maxLng, maxLat]] = d3.geoBounds(feature);
  const stepSize = Math.max(1, dotSpacing * 0.08);
  for (let lng = minLng; lng <= maxLng; lng += stepSize) {
    for (let lat = minLat; lat <= maxLat; lat += stepSize) {
      const point: [number, number] = [lng, lat];
      if (pointInFeature(point, feature)) dots.push({ lng, lat });
    }
  }
  return dots;
}

export default function RotatingEarth({ width = 800, height = 600, className = "", selectedPlace, onPickCoordinates }: RotatingEarthProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const projectionRef = useRef<d3.GeoProjection | null>(null);
  const pathRef = useRef<any>(null);
  const renderRef = useRef<() => void>(() => undefined);
  const rotationRef = useRef<[number, number, number]>([0, 0, 0]);
  const scaleRef = useRef(1);
  const centerRef = useRef({ width: 0, height: 0 });
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const draggedRef = useRef(false);
  const pausedRef = useRef(false);
  const selectedPlaceRef = useRef<WeatherPlace | undefined>(selectedPlace);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  selectedPlaceRef.current = selectedPlace;

  useEffect(() => {
    const canvas = canvasRef.current;
    const shell = shellRef.current;
    if (!canvas || !shell) return undefined;
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Canvas rendering is not available in this browser.");
      return undefined;
    }

    let disposed = false;
    let animationFrame = 0;
    let resizeFrame = 0;
    let landFeatures: any = null;
    let allDots: DotData[] = [];
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      resizeFrame = 0;
      const availableWidth = shell.clientWidth || width;
      const containerWidth = Math.min(width, Math.max(280, availableWidth));
      const containerHeight = Math.min(height, Math.max(300, Math.round(containerWidth * 0.76)));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const bitmapWidth = Math.round(containerWidth * dpr);
      const bitmapHeight = Math.round(containerHeight * dpr);
      const hasStableBounds = centerRef.current.width === containerWidth && centerRef.current.height === containerHeight && canvas.width === bitmapWidth && canvas.height === bitmapHeight;
      if (hasStableBounds) return;
      canvas.width = bitmapWidth;
      canvas.height = bitmapHeight;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      centerRef.current = { width: containerWidth, height: containerHeight };
      const radius = Math.min(containerWidth, containerHeight) / 2.24;
      const projection = d3.geoOrthographic().scale(radius).translate([containerWidth / 2, containerHeight / 2]).clipAngle(90).rotate(rotationRef.current);
      projectionRef.current = projection;
      pathRef.current = d3.geoPath().projection(projection).context(context);
      scaleRef.current = radius;
      renderRef.current();
    };

    const scheduleResize = () => {
      if (resizeFrame || disposed) return;
      resizeFrame = window.requestAnimationFrame(resize);
    };

    const render = () => {
      const projection = projectionRef.current;
      const path = pathRef.current;
      if (!projection || !path) return;
      const { width: canvasWidth, height: canvasHeight } = centerRef.current;
      const currentScale = projection.scale();
      const scaleFactor = currentScale / Math.max(scaleRef.current, 1);
      context.clearRect(0, 0, canvasWidth, canvasHeight);

      context.beginPath();
      context.arc(canvasWidth / 2, canvasHeight / 2, currentScale, 0, Math.PI * 2);
      context.fillStyle = "#0a0a0a";
      context.fill();
      context.strokeStyle = "#fafafa";
      context.lineWidth = Math.max(1, 1.5 * scaleFactor);
      context.stroke();

      if (landFeatures) {
        const graticule = d3.geoGraticule();
        context.beginPath();
        path(graticule());
        context.strokeStyle = "rgba(250,250,250,.18)";
        context.lineWidth = Math.max(.5, scaleFactor);
        context.stroke();

        context.beginPath();
        landFeatures.features.forEach((feature: any) => path(feature));
        context.strokeStyle = "rgba(250,250,250,.84)";
        context.lineWidth = Math.max(.6, scaleFactor);
        context.stroke();

        allDots.forEach((dot) => {
          const projected = projection([dot.lng, dot.lat]);
          if (!projected) return;
          context.beginPath();
          context.arc(projected[0], projected[1], Math.max(.7, 1.05 * scaleFactor), 0, Math.PI * 2);
          context.fillStyle = "rgba(212,212,216,.82)";
          context.fill();
        });
      }

      const selected = selectedPlaceRef.current;
      if (selected) {
        const projected = projection([selected.longitude, selected.latitude]);
        if (projected) {
          context.beginPath();
          context.arc(projected[0], projected[1], 5.5 * scaleFactor, 0, Math.PI * 2);
          context.fillStyle = "#fafafa";
          context.shadowColor = "rgba(250,250,250,.7)";
          context.shadowBlur = 14;
          context.fill();
          context.shadowBlur = 0;
          context.beginPath();
          context.arc(projected[0], projected[1], 11 * scaleFactor, 0, Math.PI * 2);
          context.strokeStyle = "rgba(250,250,250,.7)";
          context.lineWidth = Math.max(1, scaleFactor);
          context.stroke();
        }
      }
    };
    renderRef.current = render;

    const loadWorldData = async () => {
      try {
        setIsLoading(true);
        setError(null);
        const response = await fetch(WORLD_DATA_URL);
        if (!response.ok) throw new Error("Failed to load land data");
        landFeatures = await response.json();
        allDots = landFeatures.features.flatMap((feature: any) => generateDotsInFeature(feature));
        if (!disposed) {
          setIsLoading(false);
          render();
        }
      } catch {
        if (!disposed) {
          setError("The land map could not load. Weather lookup is still available from the search and location controls.");
          setIsLoading(false);
          render();
        }
      }
    };

    scheduleResize();
    const observer = new ResizeObserver(scheduleResize);
    observer.observe(shell);
    loadWorldData();

    const animate = () => {
      if (!pausedRef.current) {
        rotationRef.current[0] += 0.045;
        projectionRef.current?.rotate(rotationRef.current);
        render();
      }
      animationFrame = window.requestAnimationFrame(animate);
    };
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      observer.disconnect();
      window.cancelAnimationFrame(animationFrame);
      window.cancelAnimationFrame(resizeFrame);
    };
  }, [height, width]);

  const pickFromPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const projection = projectionRef.current;
    if (!canvas || !projection || !projection.invert) return;
    const rect = canvas.getBoundingClientRect();
    const point = projection.invert([clientX - rect.left, clientY - rect.top]);
    if (point) onPickCoordinates(Number(point[1].toFixed(4)), Number(point[0].toFixed(4)));
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    pointerStartRef.current = { x: event.clientX, y: event.clientY };
    draggedRef.current = false;
    pausedRef.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const start = pointerStartRef.current;
    const projection = projectionRef.current;
    if (!start || !projection) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.hypot(dx, dy) <= 6) return;
    draggedRef.current = true;
    rotationRef.current[0] += dx * 0.24;
    rotationRef.current[1] = Math.max(-70, Math.min(70, rotationRef.current[1] - dy * 0.16));
    pointerStartRef.current = { x: event.clientX, y: event.clientY };
    projection.rotate(rotationRef.current);
    renderRef.current();
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const wasClick = Boolean(pointerStartRef.current) && !draggedRef.current;
    pointerStartRef.current = null;
    pausedRef.current = false;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (wasClick) pickFromPoint(event.clientX, event.clientY);
  };

  const handleWheel = (event: ReactWheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const projection = projectionRef.current;
    if (!projection) return;
    const nextScale = projection.scale() * (event.deltaY > 0 ? 0.92 : 1.08);
    projection.scale(Math.max(scaleRef.current * 0.72, Math.min(scaleRef.current * 1.7, nextScale)));
    renderRef.current();
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    const { width: canvasWidth, height: canvasHeight } = centerRef.current;
    pickFromPoint(canvasWidth / 2 + (canvasRef.current?.getBoundingClientRect().left ?? 0), canvasHeight / 2 + (canvasRef.current?.getBoundingClientRect().top ?? 0));
  };

  return (
    <div ref={shellRef} className={`dotted-globe-shell ${className}`}>
      <canvas ref={canvasRef} className="dotted-globe-canvas" role="button" tabIndex={0} aria-busy={isLoading} aria-label="Click anywhere on the dotted earth to view weather for that location" onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp} onWheel={handleWheel} onKeyDown={handleKeyDown} />
      {isLoading && <div className="dotted-globe-status">Loading land signal…</div>}
      {error && <div className="dotted-globe-status is-error">{error}</div>}
      <div className="globe-caption"><span><i /> Click the earth for live weather</span><span>Drag to rotate · Scroll to zoom</span></div>
    </div>
  );
}
