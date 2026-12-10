/**
 * A Skutt kiln from the skutt-kiln-mqtt forwarder (MQTT discovery, no translation keys): what it is
 * doing, the program's target curve, and the step it is on. The forwarder sets `status` to the
 * kiln's own mode (Firing, Complete, Idle, …), or `Off` when the kiln has been silent for 3 minutes
 * (the operator turned it off). A silence during a firing sets the `interrupted` attribute instead.
 */
import { ago } from "./format";
import type { StatePoint, ValuePoint } from "./history";
import { minutesText } from "./laundry";
import type { EntityEntry } from "./vacuum";

export type KilnTone = "error" | "warn" | "active" | "ok" | "idle";
export type KilnState = "firing" | "cooling" | "idle" | "off" | "lost" | "error" | "unavailable";

export interface KilnInput {
  /** The `status` sensor's state: the kiln's mode, `Off`, or `unavailable` when the forwarder is down. */
  status?: string;
  interrupted?: boolean;
  /** The `status` sensor's `error` attribute (the kiln's error text). */
  error?: string;
  problem?: boolean;
  firing?: boolean;
  /** The live temperature, or the last reading when contact was lost. */
  temperature?: number;
  /** "Ramp 2 of 6", live or the last one before contact was lost. */
  step?: string;
  /** Minutes left (the forwarder's estimate). */
  left?: number;
  /** When the last firing ended (epoch ms). */
  ended?: number;
  /** How long the last firing took, in minutes. */
  firingMinutes?: number;
  cost?: number;
  program?: string;
  lastUpload?: number;
  /** "°F" (default) or "°C". */
  unit?: string;
  /** ISO 4217, default USD. */
  currency?: string;
  now: number;
  lang?: string;
}

export interface KilnStatus {
  state: KilnState;
  tone: KilnTone;
  headline: string;
}

export interface ProgramStep {
  temperature: number;
  /** Degrees per hour; 9999 is full speed. */
  rate: number;
  hold_minutes: number;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** The kiln's "as fast as it can" rate. */
export const FULL_SPEED = 9999;
const NO_ERROR = ["", "no errors", "no error", "none", "ok", "unknown", "unavailable"];
const NO_READING = ["", "unknown", "unavailable"];

export function formatTemp(v: number, unit = "°F", lang?: string): string {
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(v)}${unit}`;
}

export function formatCost(v: number, currency = "USD", lang?: string): string {
  return new Intl.NumberFormat(lang, { style: "currency", currency }).format(v);
}

/** "today", "yesterday", a short weekday within the last week, else a short date. */
export function dayName(t: number, now: number, lang?: string): string {
  const d = new Date(t);
  const n = new Date(now);
  const days = Math.round(
    (new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / DAY,
  );
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days > 1 && days < 7) return d.toLocaleDateString(lang, { weekday: "short" });
  return d.toLocaleDateString(lang, { month: "short", day: "numeric" });
}

/** Below this the kiln is cool enough to read as idle again. */
function hot(unit?: string): number {
  return unit === "°C" ? 65 : 150;
}

export function kilnStatus(k: KilnInput): KilnStatus {
  const { now, lang, unit } = k;
  const temp = k.temperature !== undefined ? formatTemp(k.temperature, unit, lang) : undefined;
  const cost = k.cost !== undefined ? formatCost(k.cost, k.currency, lang) : undefined;
  const status = k.status ?? "unknown";

  if (status === "unavailable") return { state: "unavailable", tone: "error", headline: "Kiln forwarder is down" };

  const error = k.error?.trim();
  const hasError = !!error && !NO_ERROR.includes(error.toLowerCase());
  if (hasError || k.problem) {
    return { state: "error", tone: "error", headline: `Error: ${hasError ? error : "the kiln reports a problem"}` };
  }

  if (k.interrupted) {
    const when = k.lastUpload !== undefined ? ` ${ago(k.lastUpload, now)}` : "";
    const was = [temp, k.step].filter(Boolean).join(", ");
    return { state: "lost", tone: "warn", headline: `Lost contact during firing${when}${was ? ` · was ${was}` : ""}` };
  }

  if (status === "Firing" || k.firing) {
    const left = k.left !== undefined ? `~${minutesText(k.left)} left` : undefined;
    return { state: "firing", tone: "active", headline: ["Firing", k.step, left].filter(Boolean).join(" · ") };
  }

  if (status === "Off" || NO_READING.includes(status)) {
    if (status !== "Off") return { state: "off", tone: "idle", headline: "No reading yet" };
    const last = k.ended !== undefined ? `last fired ${dayName(k.ended, now, lang)}` : undefined;
    return { state: "off", tone: "idle", headline: ["Off", last, k.program, last ? cost : undefined].filter(Boolean).join(" · ") };
  }

  const recent = k.ended !== undefined && now - k.ended < DAY;
  if (status === "Complete" || (recent && k.temperature !== undefined && k.temperature >= hot(unit))) {
    const took = k.firingMinutes !== undefined ? minutesText(k.firingMinutes) : undefined;
    const done = k.ended !== undefined ? `Done ${ago(k.ended, now)}` : "Done";
    return { state: "cooling", tone: "ok", headline: [done, took, cost, temp].filter(Boolean).join(" · ") };
  }

  return { state: "idle", tone: "ok", headline: [status === "Idle" ? "On" : status, temp].filter(Boolean).join(" · ") };
}

function n(v: unknown): number | undefined {
  const x = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(x) ? x : undefined;
}

/** The `program` sensor's `steps` attribute, keeping only well-formed steps. */
export function parseSteps(raw: unknown): ProgramStep[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((s) => {
    const temperature = n(s?.temperature);
    if (temperature === undefined) return [];
    return [{ temperature, rate: n(s.rate) ?? FULL_SPEED, hold_minutes: Math.max(0, n(s.hold_minutes) ?? 0) }];
  });
}

/**
 * The program's target curve from `startTemp` at `startTime`: each step ramps at its rate to its
 * temperature (up or down), then holds. Full speed (9999) reaches the target at once, as the
 * forwarder's time estimate assumes.
 */
export function programProfile(steps: ProgramStep[], startTemp: number, startTime: number): ValuePoint[] {
  const out: ValuePoint[] = [{ t: startTime, v: startTemp }];
  let t = startTime;
  let v = startTemp;
  for (const s of steps) {
    const ramp = s.rate > 0 && s.rate < FULL_SPEED ? (Math.abs(s.temperature - v) / s.rate) * HOUR : 0;
    t += ramp;
    v = s.temperature;
    out.push({ t, v });
    if (s.hold_minutes > 0) {
      t += s.hold_minutes * MIN;
      out.push({ t, v });
    }
  }
  return out;
}

/**
 * The rest of the program from the reading `temp` at `now`: the current step (a hold starts at the
 * reading, with its full hold), then the steps after it. The kiln is often slower than its program,
 * so when the controller gives its end time (`end`), the times stretch or shrink to end there.
 * Empty when the step is not known.
 */
export function remainingProfile(steps: ProgramStep[], step: string | undefined, temp: number, now: number, end?: number): ValuePoint[] {
  const s = parseStep(step);
  const current = s ? steps[s.n - 1] : undefined;
  if (!s || !current) return [];
  const hold = s.phase.toLowerCase() === "hold";
  const p = programProfile([hold ? { ...current, rate: FULL_SPEED } : current, ...steps.slice(s.n)], temp, now);
  const span = p[p.length - 1].t - now;
  if (end === undefined || end <= now || span <= 0) return p;
  const k = (end - now) / span;
  return p.map((q) => ({ t: now + (q.t - now) * k, v: q.v }));
}

/** "Ramp 2 of 6" → { phase: "Ramp", n: 2, of: 6 }. */
export function parseStep(text?: string): { phase: string; n: number; of: number } | undefined {
  const m = text ? /^\s*(\w+)\s+(\d+)\s+of\s+(\d+)\s*$/i.exec(text) : null;
  return m ? { phase: m[1], n: Number(m[2]), of: Number(m[3]) } : undefined;
}

/** The temperature the current step goes to. */
export function stepTarget(steps: ProgramStep[], step?: string): number | undefined {
  const s = parseStep(step);
  return s ? steps[s.n - 1]?.temperature : undefined;
}

/** The last real reading in a history (a value from before the kiln went silent). */
export function lastValue(rows: StatePoint[]): string | undefined {
  for (let i = rows.length - 1; i >= 0; i--) if (!NO_READING.includes(rows[i].s)) return rows[i].s;
  return undefined;
}

/**
 * A sibling of the kiln's `status` sensor by key. The forwarder names entities `<slug>_<key>`, and
 * several keys end the same (`temperature`, `peak_temperature`, `board_temperature`), so the exact
 * `<slug>_<key>` wins; after a rename, the shortest entity id on the device that ends in `_<key>`.
 */
export function kilnEntity(
  entities: Record<string, EntityEntry>,
  anchorId: string,
  domain: string,
  key: string,
): string | undefined {
  const device = entities[anchorId]?.device_id;
  if (!device) return undefined;
  const slug = anchorId.split(".")[1]?.replace(/_status$/, "");
  const exact = `${domain}.${slug}_${key}`;
  if (entities[exact]?.device_id === device) return exact;
  return Object.values(entities)
    .filter((e) => e.device_id === device && e.entity_id.startsWith(`${domain}.`) && e.entity_id.endsWith(`_${key}`))
    .sort((a, b) => a.entity_id.length - b.entity_id.length)[0]?.entity_id;
}
