// Weather Office Editorial: the rain layer is atmospheric evidence, never foreground UI. Keep it quiet, low-opacity, and below the dashboard story.
/* Monochrome Weather Office atmosphere: visible silver rain and restrained lightning add storm depth behind, never over, the operational dashboard. */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

type RainDrop = {
  id: number;
  left: number;
  duration: number;
  opacity: number;
  size: number;
  delay: number;
};

type Lightning = {
  id: number;
  type: "flash" | "bolt";
  intensity: number;
  duration: number;
};

type RainBackgroundProps = {
  intensity?: number;
  speed?: number;
  color?: string;
  angle?: number;
  dropSize?: { min: number; max: number };
  lightningEnabled?: boolean;
  lightningFrequency?: number;
  thunderEnabled?: boolean;
  thunderVolume?: number;
  thunderDelay?: number;
  className?: string;
  children?: ReactNode;
};

function createRainDrops(intensity: number, speed: number, dropSize: { min: number; max: number }) {
  const count = Math.min(Math.max(intensity, 0), 300);
  return Array.from({ length: count }, (_, id): RainDrop => ({
    id,
    left: Math.random() * 100,
    duration: (Math.random() * 1.5 + 1.2) / Math.max(speed, 0.1),
    opacity: Math.random() * 0.38 + 0.14,
    size: Math.random() * (dropSize.max - dropSize.min) + dropSize.min,
    delay: Math.random() * 2.4,
  }));
}

function makeBoltPath() {
  const startX = Math.random() * 100;
  const segments = 7 + Math.floor(Math.random() * 4);
  let path = `M ${startX} 0`;
  let currentX = startX;
  for (let index = 1; index <= segments; index += 1) {
    currentX = Math.max(0, Math.min(100, currentX + (Math.random() - 0.5) * 18));
    path += ` L ${currentX} ${(index / segments) * 100}`;
  }
  return path;
}

// Memoised so dashboard updates every few seconds never re-render (or reshuffle) the rain.
export const RainBackground = memo(function RainBackground({
  intensity = 160,
  speed = 1.05,
  color = "rgba(250, 250, 250, .72)",
  angle = 8,
  dropSize = { min: 1, max: 2 },
  lightningEnabled = false,
  lightningFrequency = 12,
  thunderEnabled = false,
  thunderVolume = 0.12,
  thunderDelay = 1.6,
  className = "",
  children,
}: RainBackgroundProps) {
  const [lightning, setLightning] = useState<Lightning | null>(null);
  const [audioReady, setAudioReady] = useState(false);
  const timeoutRef = useRef<number | null>(null);
  const thunderTimeoutRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  // Depend on the numbers, not the object, so a new { min, max } literal does not regenerate every drop.
  const dropMin = dropSize.min;
  const dropMax = dropSize.max;
  const drops = useMemo(() => createRainDrops(intensity, speed, { min: dropMin, max: dropMax }), [intensity, speed, dropMin, dropMax]);
  const boltPaths = useMemo(() => (lightning?.type === "bolt" ? [makeBoltPath(), makeBoltPath()] : null), [lightning]);

  const armThunder = useCallback(() => {
    if (!thunderEnabled || audioContextRef.current) return;
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    audioContextRef.current = new AudioContextClass();
    setAudioReady(true);
  }, [thunderEnabled]);

  const playThunder = useCallback(() => {
    const context = audioContextRef.current;
    if (!thunderEnabled || !audioReady || !context) return;
    const duration = 1.4;
    const buffer = context.createBuffer(1, context.sampleRate * duration, context.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let index = 0; index < channel.length; index += 1) {
      const progress = index / channel.length;
      channel[index] = (Math.random() * 2 - 1) * Math.pow(1 - progress, 2.4) * .24;
    }
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    filter.type = "lowpass";
    filter.frequency.value = 170;
    gain.gain.setValueAtTime(Math.min(thunderVolume, .18), context.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + duration);
    source.buffer = buffer;
    source.connect(filter).connect(gain).connect(context.destination);
    source.start();
  }, [audioReady, thunderEnabled, thunderVolume]);

  const triggerLightning = useCallback(() => {
    if (!lightningEnabled) return;
    const type = Math.random() > .7 ? "bolt" : "flash";
    const nextLightning = { id: Date.now(), type, intensity: Math.random() * .42 + .34, duration: type === "bolt" ? 520 : 320 } as Lightning;
    setLightning(nextLightning);
    window.setTimeout(() => setLightning(null), nextLightning.duration);
    if (thunderEnabled) thunderTimeoutRef.current = window.setTimeout(playThunder, thunderDelay * 1000);
    timeoutRef.current = window.setTimeout(triggerLightning, (lightningFrequency + Math.random() * lightningFrequency) * 1000);
  }, [lightningEnabled, lightningFrequency, playThunder, thunderDelay, thunderEnabled]);

  useEffect(() => {
    if (!thunderEnabled) return undefined;
    const unlock = () => armThunder();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [armThunder, thunderEnabled]);

  useEffect(() => {
    if (!lightningEnabled) return undefined;
    timeoutRef.current = window.setTimeout(triggerLightning, lightningFrequency * 1000 * (.65 + Math.random() * .6));
    return () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      if (thunderTimeoutRef.current) window.clearTimeout(thunderTimeoutRef.current);
      audioContextRef.current?.close();
      audioContextRef.current = null;
    };
  }, [lightningEnabled, lightningFrequency, triggerLightning]);

  return (
    <div className={`rain-background ${className}`} aria-hidden="true">
      {lightning?.type === "flash" && <div className="rain-lightning-flash" style={{ opacity: lightning.intensity, animationDuration: `${lightning.duration}ms` }} />}
      {lightning?.type === "bolt" && boltPaths && <svg className="rain-lightning-bolt" style={{ animationDuration: `${lightning.duration}ms` }} viewBox="0 0 100 100" preserveAspectRatio="none"><path d={boltPaths[0]} /><path d={boltPaths[1]} className="secondary-bolt" /></svg>}
      <div className="rain-drop-field" style={{ transform: `rotate(${angle}deg)` }}>
        {drops.map((drop) => <span key={drop.id} className="rain-drop" style={{ left: `${drop.left}%`, width: `${drop.size}px`, height: `${drop.size * 11}px`, opacity: drop.opacity, background: `linear-gradient(to bottom, transparent, ${color})`, animationDuration: `${drop.duration}s`, animationDelay: `${drop.delay}s` } as CSSProperties} />)}
      </div>
      <div className="rain-background-content">{children}</div>
    </div>
  );
});
