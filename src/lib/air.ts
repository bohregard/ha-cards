import type { PetTone } from "./tone";

export type AirTone = Extract<PetTone, "ok" | "warn" | "error">;

export interface AirLevel {
  tone: AirTone;
  label: string;
}

/** Short words for a small card, by the full label. */
const SHORT: Record<string, string> = { "Unhealthy for sensitive groups": "unhealthy for some" };

/** PM2.5 in µg/m³ against the 2024 EPA AQI breakpoints. */
export function pm25Level(v: number): AirLevel {
  if (v <= 9) return { tone: "ok", label: "Good" };
  if (v <= 35.4) return { tone: "warn", label: "Moderate" };
  if (v <= 55.4) return { tone: "error", label: "Unhealthy for sensitive groups" };
  return { tone: "error", label: "Unhealthy" };
}

/** Sensirion VOC index: 100 is the room's own average; above 150 is more than usual. */
export function vocLevel(v: number): AirLevel {
  if (v <= 150) return { tone: "ok", label: "Normal" };
  if (v <= 250) return { tone: "warn", label: "Elevated" };
  return { tone: "error", label: "High" };
}

const RANK: Record<AirTone, number> = { ok: 0, warn: 1, error: 2 };

const QUALITY: Record<string, AirLevel & { level: number }> = {
  "1": { level: 1, tone: "ok", label: "Good" },
  "2": { level: 2, tone: "warn", label: "Fair" },
  "3": { level: 3, tone: "error", label: "Poor" },
  "4": { level: 4, tone: "error", label: "Very poor" },
};
const QUALITY_WORDS: Record<string, string> = { good: "1", fair: "2", poor: "3", very_poor: "4", "very poor": "4" };

/** An air quality level as a purifier reports it: 1–4 (Winix's Good, Fair, Poor, Very poor), or those words. */
export function qualityLevel(state: string | undefined): (AirLevel & { level: number }) | undefined {
  if (state === undefined) return undefined;
  const s = state.trim().toLowerCase();
  return QUALITY[QUALITY_WORDS[s] ?? s];
}

/** One line for a room's air: "Air good", or the worst reading with its value. */
export function airSummary(r: { pm25?: number; voc?: number; quality?: string }): { tone: AirTone; text: string } | undefined {
  const q = qualityLevel(r.quality);
  const readings = [
    q ? { name: "Air", v: undefined, ...q } : undefined,
    r.pm25 === undefined ? undefined : { name: "PM2.5", v: r.pm25, ...pm25Level(r.pm25) },
    r.voc === undefined ? undefined : { name: "VOC", v: r.voc, ...vocLevel(r.voc) },
  ].filter((x) => x !== undefined);
  if (!readings.length) return undefined;
  const worst = readings.reduce((a, b) => (RANK[b.tone] > RANK[a.tone] ? b : a));
  if (worst.tone === "ok") return { tone: "ok", text: "Air good" };
  if (worst.v === undefined) return { tone: worst.tone, text: `Air ${worst.label.toLowerCase()}` };
  return { tone: worst.tone, text: `${worst.name} ${Math.round(worst.v)} · ${SHORT[worst.label] ?? worst.label.toLowerCase()}` };
}
