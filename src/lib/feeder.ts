import type { StatePoint } from "./history";
import type { Status } from "./tone";

export interface Feed {
  /** When the food was dispensed, epoch ms. */
  at: number;
  scoops: number;
}

export interface Meal {
  /** "HH:MM" (the time entity's state may carry seconds; only HH:MM is read). */
  time: string;
  scoops: number;
}

export interface FoodEstimate {
  leftScoops: number;
  /** 0..1 of a full hopper. */
  fraction: number;
  /** At the last 7 days' rate; undefined when nothing was dispensed in that time. */
  daysLeft?: number;
}

/** Scoops in a full hopper, and how many are left when the feeder counts as low. */
export const DEFAULT_HOPPER_SCOOPS = 110;
export const DEFAULT_LOW_SCOOPS = 25;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The scoop count is published a few seconds after "last fed"; accept it up to this late. */
const SCOOPS_LAG = MINUTE;
/** A feed this close to a scheduled meal is that meal. */
const MEAL_WINDOW_MIN = 2;

/**
 * Feeds from the history of the feeder's "last fed" timestamp sensor and its "dispensed
 * scoops" sensor. A feed is each distinct last-fed value (a reconnect republishes the same one).
 */
export function feedsFromHistory(lastFed: StatePoint[], scoops: StatePoint[]): Feed[] {
  const seen = new Set<string>();
  const feeds: Feed[] = [];
  for (const { s } of lastFed) {
    const at = Date.parse(s);
    if (Number.isNaN(at) || seen.has(s)) continue;
    seen.add(s);
    let n = 0;
    for (const row of scoops) {
      if (row.t > at + SCOOPS_LAG) break;
      const v = Number(row.s);
      if (Number.isFinite(v)) n = v;
    }
    feeds.push({ at, scoops: n });
  }
  return feeds;
}

/**
 * Food left after the scoops dispensed since the hopper was last marked refilled. `used` is the
 * feeder's own count; without it, the feeds since `refillAt` are added up, which falls short
 * once the refill is older than the recorder's history. `empty` (the motor ran and no food fell)
 * overrules both.
 */
export function foodEstimate(o: {
  feeds: Feed[];
  used?: number;
  refillAt?: number;
  empty?: boolean;
  hopperScoops: number;
  now: number;
}): FoodEstimate | undefined {
  const since = (t: number) => o.feeds.filter((f) => f.at > t).reduce((sum, f) => sum + f.scoops, 0);
  const used = o.empty ? o.hopperScoops : o.used ?? (o.refillAt === undefined ? undefined : since(o.refillAt));
  if (used === undefined) return undefined;
  const leftScoops = Math.max(0, o.hopperScoops - used);
  const week = since(o.now - 7 * DAY);
  return {
    leftScoops,
    fraction: o.hopperScoops > 0 ? leftScoops / o.hopperScoops : 0,
    daysLeft: week > 0 ? leftScoops / (week / 7) : undefined,
  };
}

function minutesOf(time: string): number | undefined {
  const m = /^(\d{1,2}):(\d{2})/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

/** The index of the scheduled meal a feed belongs to, or undefined for a manual feed. */
export function feedKind(at: number, meals: Meal[]): number | undefined {
  const d = new Date(at);
  const mins = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  const i = meals.findIndex((meal) => {
    const m = minutesOf(meal.time);
    if (m === undefined || meal.scoops <= 0) return false;
    const diff = Math.abs(mins - m);
    return Math.min(diff, 1440 - diff) <= MEAL_WINDOW_MIN;
  });
  return i >= 0 ? i : undefined;
}

/** The next scheduled meal that dispenses food, today or tomorrow. */
export function nextMeal(meals: Meal[], now: number): { index: number; at: number; scoops: number } | undefined {
  const d = new Date(now);
  let best: { index: number; at: number; scoops: number } | undefined;
  meals.forEach((meal, index) => {
    const m = minutesOf(meal.time);
    if (m === undefined || meal.scoops <= 0) return;
    let at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(m / 60), m % 60).getTime();
    if (at <= now) at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, Math.floor(m / 60), m % 60).getTime();
    if (!best || at < best.at) best = { index, at, scoops: meal.scoops };
  });
  return best;
}

/**
 * Worst problem first, the same order as the Home dashboard's feeder flags. Food is low when the
 * feeder says so, or when the estimate is down to `lowScoops`.
 */
export function feederStatus(f: {
  online: boolean;
  jammed: boolean;
  empty: boolean;
  low: boolean;
  leftScoops?: number;
  lowScoops?: number;
}): Status {
  if (!f.online) return { label: "Offline", tone: "error" };
  if (f.jammed) return { label: "Jammed", tone: "error" };
  if (f.empty) return { label: "Out of food", tone: "error" };
  if (f.low || (f.leftScoops ?? Infinity) <= (f.lowScoops ?? DEFAULT_LOW_SCOOPS)) return { label: "Food low", tone: "warn" };
  return { label: "Food OK", tone: "ok" };
}
