import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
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

// Land dots never change, so they are cached per browser after the first visit.
const DOTS_CACHE_KEY = "raindetector:globe-dots:v1";

function readCachedDots(): number[] | null {
  try {
    const raw = window.localStorage.getItem(DOTS_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedDots(flat: number[]) {
  try {
    window.localStorage.setItem(DOTS_CACHE_KEY, JSON.stringify(flat.map((value) => Math.round(value * 100) / 100)));
  } catch {
    // Storage may be full or blocked; the dots are simply rebuilt next time.
  }
}

// Unit vectors let each frame skip the far side of the globe with one dot product per land dot.
type DotField = { x: Float32Array; y: Float32Array; z: Float32Array; count: number };

function buildDotField(flat: number[]): DotField {
  const count = Math.floor(flat.length / 2);
  const field: DotField = { x: new Float32Array(count), y: new Float32Array(count), z: new Float32Array(count), count };
  for (let index = 0; index < count; index++) {
    const lambda = (flat[index * 2] * Math.PI) / 180;
    const phi = (flat[index * 2 + 1] * Math.PI) / 180;
    field.x[index] = Math.cos(phi) * Math.cos(lambda);
    field.y[index] = Math.cos(phi) * Math.sin(lambda);
    field.z[index] = Math.sin(phi);
  }
  return field;
}

const GRATICULE = d3.geoGraticule()();
const AUTO_ROTATE_DEGREES_PER_SECOND = 2.7;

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
    let dotField: DotField | null = null;
    let isVisible = true;
    let lastFrameTime = 0;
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
        context.beginPath();
        path(GRATICULE);
        context.strokeStyle = "rgba(250,250,250,.18)";
        context.lineWidth = Math.max(.5, scaleFactor);
        context.stroke();

        context.beginPath();
        landFeatures.features.forEach((feature: any) => path(feature));
        context.strokeStyle = "rgba(250,250,250,.84)";
        context.lineWidth = Math.max(.6, scaleFactor);
        context.stroke();
      }

      if (dotField) {
        // Only the hemisphere facing the viewer is drawn, and all dots go into one path and one fill.
        // Same result as projection([lng, lat]) for an orthographic projection with rotate([λ, φ, 0]),
        // but done with precomputed unit vectors instead of trigonometry per dot.
        const [rotateLambda, rotatePhi] = projection.rotate();
        const [translateX, translateY] = projection.translate();
        const lambda = (rotateLambda * Math.PI) / 180;
        const phi = (rotatePhi * Math.PI) / 180;
        const cosLambda = Math.cos(lambda);
        const sinLambda = Math.sin(lambda);
        const cosPhi = Math.cos(phi);
        const sinPhi = Math.sin(phi);
        const size = Math.max(1.3, 1.9 * scaleFactor);
        const half = size / 2;
        const { x, y, z, count } = dotField;
        context.beginPath();
        for (let index = 0; index < count; index++) {
          const x1 = x[index] * cosLambda - y[index] * sinLambda;
          if (x1 * cosPhi - z[index] * sinPhi <= 0.02) continue; // far side of the globe
          const y1 = x[index] * sinLambda + y[index] * cosLambda;
          const k = z[index] * cosPhi + x1 * sinPhi;
          context.rect(translateX + currentScale * y1 - half, translateY - currentScale * k - half, size, size);
        }
        context.fillStyle = "rgba(212,212,216,.82)";
        context.fill();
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
        if (disposed) return;
        // Coastlines appear straight away; the dots follow without freezing the page.
        setIsLoading(false);
        render();
        let flat = readCachedDots();
        if (!flat) {
          flat = [];
          for (const feature of landFeatures.features) {
            if (disposed) return;
            for (const dot of generateDotsInFeature(feature)) flat.push(dot.lng, dot.lat);
            // Yield between land masses so scrolling and clicks stay responsive.
            await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
          }
          writeCachedDots(flat);
        }
        if (disposed) return;
        dotField = buildDotField(flat);
        render();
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

    // Pause the spin while the globe is scrolled out of view.
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      isVisible = entry?.isIntersecting ?? true;
    });
    visibilityObserver.observe(shell);

    // Scrolling over the globe zooms it instead of scrolling the page (needs a non-passive listener).
    const handleWheel = (event: WheelEvent) => {
      const projection = projectionRef.current;
      if (!projection) return;
      event.preventDefault();
      const nextScale = projection.scale() * (event.deltaY > 0 ? 0.92 : 1.08);
      projection.scale(Math.max(scaleRef.current * 0.72, Math.min(scaleRef.current * 1.7, nextScale)));
      renderRef.current();
    };
    canvas.addEventListener("wheel", handleWheel, { passive: false });

    const animate = (time: number) => {
      // Time-based spin keeps the same speed on 60 Hz, 120 Hz and slower screens.
      const elapsed = lastFrameTime ? Math.min(time - lastFrameTime, 100) : 16.7;
      lastFrameTime = time;
      // Spins even when Windows "Animation effects" is off, as the globe always did.
      if (!pausedRef.current && isVisible) {
        rotationRef.current[0] += (AUTO_ROTATE_DEGREES_PER_SECOND * elapsed) / 1000;
        projectionRef.current?.rotate(rotationRef.current);
        render();
      }
      animationFrame = window.requestAnimationFrame(animate);
    };
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      observer.disconnect();
      visibilityObserver.disconnect();
      canvas.removeEventListener("wheel", handleWheel);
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

  // Redraw the selection marker straight away, even while the spin is paused.
  useEffect(() => {
    renderRef.current();
  }, [selectedPlace]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    const { width: canvasWidth, height: canvasHeight } = centerRef.current;
    pickFromPoint(canvasWidth / 2 + (canvasRef.current?.getBoundingClientRect().left ?? 0), canvasHeight / 2 + (canvasRef.current?.getBoundingClientRect().top ?? 0));
  };

  return (
    <div ref={shellRef} className={`dotted-globe-shell ${className}`}>
      <canvas ref={canvasRef} className="dotted-globe-canvas" role="button" tabIndex={0} aria-busy={isLoading} aria-label="Click anywhere on the dotted earth to view weather for that location" onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp} onKeyDown={handleKeyDown} />
      {isLoading && <div className="dotted-globe-status">Loading land signal…</div>}
      {error && <div className="dotted-globe-status is-error">{error}</div>}
      <div className="globe-caption"><span><i /> Click the earth for live weather</span><span>Drag to rotate · Scroll to zoom</span></div>
    </div>
  );
}
