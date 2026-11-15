// Weather Office Editorial voice layer: quiet, measured spoken alerts with the same restrained signal language as the dashboard.
import { useCallback, useEffect, useRef, useState } from "react";

type VoiceState = "ready" | "waiting" | "speaking" | "muted" | "unsupported";

export type WeatherVoiceAlertInput = {
  locationKey: string;
  locationName: string;
  temperature: number;
  summary: string;
  rainChance: number;
  rainIntensity: number;
  severe: boolean;
  isLoading?: boolean;
};

type RainIntensity = "NO_RAIN" | "LIGHT" | "MODERATE" | "HEAVY";

type PendingAlert = {
  key: string;
  text: string;
};

const STORAGE_KEY = "raindetector-voice-alerts-muted";
const ALERT_COOLDOWN_MS = 5 * 60 * 1000;
const MINIMUM_GAP_MS = 45 * 1000;

function readMutedPreference() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

const LEVELS: RainIntensity[] = ["NO_RAIN", "LIGHT", "MODERATE", "HEAVY"];
const LEVEL_FLOORS = [0, 15, 40, 65];
// A level is only left once the value is this far past its boundary, so jitter near 15/40/65
// does not make the voice announce "rain starting" and "rain clearing" back and forth.
const HYSTERESIS = 5;

function classifyRainIntensity(value: number): RainIntensity {
  if (value < 15) return "NO_RAIN";
  if (value < 40) return "LIGHT";
  if (value < 65) return "MODERATE";
  return "HEAVY";
}

function classifyWithHysteresis(value: number, previous: RainIntensity): RainIntensity {
  const raw = classifyRainIntensity(value);
  const previousIndex = LEVELS.indexOf(previous);
  const rawIndex = LEVELS.indexOf(raw);
  // Going down requires dropping clearly below the floor of the current level.
  if (rawIndex < previousIndex && value >= LEVEL_FLOORS[previousIndex] - HYSTERESIS) return previous;
  return raw;
}

function intensityLabel(level: RainIntensity) {
  return {
    NO_RAIN: "clear conditions",
    LIGHT: "light rain",
    MODERATE: "moderate rain",
    HEAVY: "heavy rain",
  }[level];
}

function chooseMasculineVoice(voices: SpeechSynthesisVoice[]) {
  const englishVoices = voices.filter((voice) => /^en([_-]|$)/i.test(voice.lang));
  const candidates = englishVoices.length ? englishVoices : voices;
  const preferred = [
    /google uk english male/i,
    /microsoft david/i,
    /\bdavid\b/i,
    /\bmark\b/i,
    /\bryan\b/i,
    /\bryan\b/i,
    /\bmale\b/i,
  ];

  for (const pattern of preferred) {
    const match = candidates.find((voice) => pattern.test(voice.name));
    if (match) return match;
  }

  return candidates.find((voice) => !/female|zira|samantha|susan|karen/i.test(voice.name)) ?? candidates[0];
}

function formatSpokenTemperature(value: number) {
  return `${Math.round(value)} degrees`;
}

export function useWeatherVoiceAlerts({
  locationKey,
  locationName,
  temperature,
  summary,
  rainChance,
  rainIntensity,
  severe,
  isLoading = false,
}: WeatherVoiceAlertInput) {
  const isSupported = typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  const initialMuted = typeof window !== "undefined" ? readMutedPreference() : false;
  const [isMuted, setIsMuted] = useState(initialMuted);
  const [isArmed, setIsArmed] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [lastSpokenAlert, setLastSpokenAlert] = useState("");
  const [voiceState, setVoiceState] = useState<VoiceState>(!isSupported ? "unsupported" : initialMuted ? "muted" : "waiting");
  const mutedRef = useRef(initialMuted);
  const armedRef = useRef(false);
  const pendingAlertRef = useRef<PendingAlert | null>(null);
  const previousSnapshotRef = useRef<WeatherVoiceAlertInput | null>(null);
  const lastAlertRef = useRef<{ key: string; timestamp: number } | null>(null);
  const lastSpokenAtRef = useRef(0);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const spokenLevelRef = useRef<RainIntensity>(classifyRainIntensity(rainIntensity));
  const fishEnabledRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [voiceProvider, setVoiceProvider] = useState<"fish-audio" | "browser">("browser");

  // Use the Fish Audio voice when the server reports a configured key.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/tts/status")
      .then((response) => (response.ok ? response.json() : null))
      .then((status: { enabled?: boolean } | null) => {
        if (cancelled || !status?.enabled) return;
        fishEnabledRef.current = true;
        setVoiceProvider("fish-audio");
      })
      .catch(() => {
        // No server voice; the browser voice is used.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const finishSpeaking = useCallback(() => {
    setIsSpeaking(false);
    setVoiceState(mutedRef.current ? "muted" : "ready");
  }, []);

  const speakWithBrowser = useCallback((text: string) => {
    const synthesis = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = chooseMasculineVoice(voicesRef.current.length ? voicesRef.current : synthesis.getVoices());
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = "en-US";
    }
    utterance.rate = 0.9;
    utterance.pitch = 0.78;
    utterance.volume = 0.95;
    utterance.onstart = () => {
      setIsSpeaking(true);
      setVoiceState("speaking");
    };
    utterance.onend = finishSpeaking;
    utterance.onerror = finishSpeaking;
    synthesis.cancel();
    synthesis.speak(utterance);
  }, [finishSpeaking]);

  // Asks the server for Fish Audio speech (the API key never reaches the browser) and plays it.
  const speakWithFishAudio = useCallback(async (text: string) => {
    const response = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    if (!response.ok) throw new Error(`Voice service returned ${response.status}`);
    const url = URL.createObjectURL(await response.blob());
    audioRef.current?.pause();
    window.speechSynthesis?.cancel();
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.volume = 0.95;
    audio.onplay = () => {
      setIsSpeaking(true);
      setVoiceState("speaking");
    };
    audio.onended = () => {
      URL.revokeObjectURL(url);
      finishSpeaking();
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      finishSpeaking();
    };
    if (mutedRef.current) return;
    await audio.play();
  }, [finishSpeaking]);

  const speakAlert = useCallback((text: string, key: string) => {
    if (!isSupported || mutedRef.current) return false;

    if (!armedRef.current) {
      pendingAlertRef.current = { key, text };
      setVoiceState("waiting");
      return false;
    }

    const now = Date.now();
    const previousAlert = lastAlertRef.current;
    if (previousAlert?.key === key && now - previousAlert.timestamp < ALERT_COOLDOWN_MS) return false;
    if (now - lastSpokenAtRef.current < MINIMUM_GAP_MS) return false;

    lastAlertRef.current = { key, timestamp: now };
    lastSpokenAtRef.current = now;
    setLastSpokenAlert(text);
    setVoiceState("speaking");
    // Fish Audio voice when the server has a key; the browser's own voice otherwise or if it fails.
    if (fishEnabledRef.current) void speakWithFishAudio(text).catch(() => speakWithBrowser(text));
    else speakWithBrowser(text);
    return true;
  }, [isSupported, speakWithBrowser, speakWithFishAudio]);

  // Plays a short sample on request (Settings), ignoring the alert cooldowns.
  const testVoice = useCallback(() => {
    const text = "RainDetector voice alerts are working.";
    setLastSpokenAlert(text);
    if (fishEnabledRef.current) void speakWithFishAudio(text).catch(() => speakWithBrowser(text));
    else if (isSupported) speakWithBrowser(text);
  }, [isSupported, speakWithBrowser, speakWithFishAudio]);

  const activateVoice = useCallback(() => {
    if (!isSupported || armedRef.current) return;
    armedRef.current = true;
    setIsArmed(true);
    if (mutedRef.current) {
      setVoiceState("muted");
      pendingAlertRef.current = null;
      return;
    }

    const pending = pendingAlertRef.current;
    pendingAlertRef.current = null;
    if (pending) speakAlert(pending.text, pending.key);
    else setVoiceState("ready");
  }, [isSupported, speakAlert]);

  useEffect(() => {
    mutedRef.current = isMuted;
    try {
      window.localStorage.setItem(STORAGE_KEY, String(isMuted));
    } catch {
      // Storage can be unavailable in private or embedded browser contexts.
    }
  }, [isMuted]);

  useEffect(() => {
    if (!isSupported) return;
    const synthesis = window.speechSynthesis;
    const updateVoices = () => { voicesRef.current = synthesis.getVoices(); };
    updateVoices();
    synthesis.addEventListener("voiceschanged", updateVoices);
    return () => synthesis.removeEventListener("voiceschanged", updateVoices);
  }, [isSupported]);

  useEffect(() => {
    if (!isSupported) return;
    const gestureEvents = ["pointerdown", "keydown", "touchstart"] as const;
    gestureEvents.forEach((eventName) => window.addEventListener(eventName, activateVoice, { passive: true }));
    return () => gestureEvents.forEach((eventName) => window.removeEventListener(eventName, activateVoice));
  }, [activateVoice, isSupported]);

  useEffect(() => {
    if (!isSupported) return;
    return () => {
      window.speechSynthesis.cancel();
      audioRef.current?.pause();
    };
  }, [isSupported]);

  useEffect(() => {
    if (!isSupported) return;
    const currentSnapshot = { locationKey, locationName, temperature, summary, rainChance, rainIntensity, severe };
    if (isLoading) return;
    const previousSnapshot = previousSnapshotRef.current;
    previousSnapshotRef.current = currentSnapshot;
    if (!previousSnapshot) return;

    const previousIntensity = spokenLevelRef.current;
    const currentIntensity = classifyWithHysteresis(rainIntensity, previousIntensity);
    spokenLevelRef.current = currentIntensity;
    const locationChanged = previousSnapshot.locationKey !== locationKey;
    const rainStarted = previousIntensity === "NO_RAIN" && currentIntensity !== "NO_RAIN";
    const rainCleared = previousIntensity !== "NO_RAIN" && currentIntensity === "NO_RAIN";
    const intensityChanged = previousIntensity !== currentIntensity && currentIntensity !== "NO_RAIN";
    const severeStarted = !previousSnapshot.severe && severe;
    const spokenLocation = locationName || "your area";
    const spokenSummary = summary.toLowerCase();

    if (locationChanged) {
      speakAlert(`Now monitoring ${spokenLocation}. It is ${formatSpokenTemperature(temperature)} with ${spokenSummary}. Rain chance is ${Math.round(rainChance)} percent.`, `location:${locationKey}`);
    } else if (severeStarted) {
      speakAlert(`Severe weather alert for ${spokenLocation}. ${spokenSummary}. Please take care outdoors.`, `severe:${locationKey}`);
    } else if (rainStarted) {
      speakAlert(`Rain alert for ${spokenLocation}. ${intensityLabel(currentIntensity)} is starting.`, `rain-start:${locationKey}`);
    } else if (rainCleared) {
      speakAlert(`Rain is clearing in ${spokenLocation}. Conditions are now ${spokenSummary}.`, `rain-clear:${locationKey}`);
    } else if (intensityChanged) {
      speakAlert(`Rain update for ${spokenLocation}. Conditions are now ${intensityLabel(currentIntensity)}.`, `intensity:${currentIntensity}:${locationKey}`);
    }
  }, [isLoading, isSupported, locationKey, locationName, rainChance, rainIntensity, severe, speakAlert, summary, temperature]);

  const toggleMuted = useCallback(() => {
    if (!isSupported) return;
    if (mutedRef.current) {
      mutedRef.current = false;
      setIsMuted(false);
      activateVoice();
      setVoiceState(armedRef.current ? "ready" : "waiting");
      return;
    }

    mutedRef.current = true;
    pendingAlertRef.current = null;
    window.speechSynthesis.cancel();
    audioRef.current?.pause();
    setIsSpeaking(false);
    setIsMuted(true);
    setVoiceState("muted");
  }, [activateVoice, isSupported]);

  return {
    isSupported,
    isMuted,
    isArmed,
    isSpeaking,
    lastSpokenAlert,
    voiceState,
    voiceProvider,
    testVoice,
    toggleMuted,
  };
}
