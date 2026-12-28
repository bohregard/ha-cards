/**
 * A fridge at a glance: whether a door is open and for how long, filter life, water used, and
 * the power problem from its plug. Built for an LG fridge on a local MQTT bridge (one sensor for
 * any door, set points rather than readings, filter life in percent, a water counter).
 */
import { minutesText } from "./laundry";

export type FridgeTone = "error" | "warn" | "idle";

export interface DoorStatus {
  open: boolean;
  tone: FridgeTone;
  line: string;
}

export interface FilterStatus {
  tone: FridgeTone;
  label: string;
  /** Life left, 0–100. */
  pct?: number;
}

const MIN = 60_000;
/** A door open this long is worth a look (amber), and this long needs you (ember). */
const DOOR_WARN_MIN = 2;
const DOOR_ALERT_MIN = 5;
export const FILTER_LOW = 10;

/** `open` is undefined while the door sensor has no reading; `since` is when it opened. */
export function doorStatus(d: { open?: boolean; since?: number }, now: number): DoorStatus {
  if (d.open === undefined) return { open: false, tone: "idle", line: "Door not reporting" };
  if (!d.open) return { open: false, tone: "idle", line: "Door closed" };
  const mins = d.since !== undefined ? Math.max(0, (now - d.since) / MIN) : 0;
  if (mins < DOOR_WARN_MIN) return { open: true, tone: "idle", line: "Door open" };
  return {
    open: true,
    tone: mins >= DOOR_ALERT_MIN ? "error" : "warn",
    line: `Door open · ${minutesText(Math.floor(mins))}`,
  };
}

export function filterStatus(pct: number | undefined): FilterStatus {
  if (pct === undefined) return { tone: "idle", label: "No reading" };
  const p = Math.round(pct);
  if (p <= 0) return { tone: "warn", label: "Replace", pct: 0 };
  if (p <= FILTER_LOW) return { tone: "warn", label: `${p}% · replace soon`, pct: p };
  return { tone: "idle", label: `${p}%`, pct: p };
}

/** How much a running counter went up across `values` (oldest first); a drop means it started again. */
export function usedSince(values: number[]): number {
  let used = 0;
  for (let i = 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    used += d >= 0 ? d : values[i];
  }
  return used;
}

/** The card's one line: no power, then an open door, then a filter, then all quiet. */
export function fridgeHeadline(f: {
  noPower: boolean;
  door: DoorStatus;
  water: FilterStatus;
  air: FilterStatus;
}): { tone: FridgeTone; text: string } {
  if (f.noPower) return { tone: "error", text: "No power for over an hour" };
  if (f.door.open) return { tone: f.door.tone, text: f.door.line };
  const replace = [f.water.pct === 0 && "water", f.air.pct === 0 && "fresh air"].filter(Boolean);
  if (replace.length === 2) return { tone: "warn", text: "Replace both filters" };
  if (replace.length === 1) return { tone: "warn", text: `Replace the ${replace[0]} filter` };
  if (f.water.tone === "warn") return { tone: "warn", text: `Water filter at ${f.water.pct}%` };
  if (f.air.tone === "warn") return { tone: "warn", text: `Fresh air filter at ${f.air.pct}%` };
  return { tone: "idle", text: f.door.line };
}
