import { OBJECTS } from "./frigate";
import type { StatePoint } from "./history";

/** A Frigate camera: its name in Frigate's entities, its name on the card, and its page. */
export interface PresenceCamera {
  camera: string;
  name: string;
  path?: string;
}

export interface Seen {
  object: string;
  count: number;
}

export interface CameraActivity {
  camera: PresenceCamera;
  seen: Seen[];
  /** None of its sensors has a reading. */
  offline: boolean;
}

export type PresenceTone = "ok" | "seen" | "warn" | "error";

type States = Record<string, { state: string; last_changed?: string } | undefined>;

export const occupancyId = (camera: string, object: string) => `binary_sensor.${camera}_${object}_occupancy`;
export const countId = (camera: string, object: string) => `sensor.${camera}_${object}_count`;

export function countText(object: string, count: number): string {
  if (count === 1) return `1 ${object}`;
  return `${count} ${object === "person" ? "people" : `${object}s`}`;
}

/** What each camera sees now. Occupancy decides; the count sensor can be a moment behind it. */
export function activity(states: States, cameras: PresenceCamera[], objects: string[] = OBJECTS): CameraActivity[] {
  return cameras.map((camera) => {
    const read = objects.map((object) => ({ object, state: states[occupancyId(camera.camera, object)]?.state }));
    return {
      camera,
      seen: read
        .filter((r) => r.state === "on")
        .map(({ object }) => ({ object, count: Math.max(1, Number(states[countId(camera.camera, object)]?.state) || 1) })),
      offline: read.every((r) => r.state !== "on" && r.state !== "off"),
    };
  });
}

/** Counts cameras, not people: two cameras can see the same person. */
export function presenceHeadline(all: CameraActivity[]): { tone: PresenceTone; text: string } {
  const active = all.filter((a) => a.seen.length).length;
  if (active) return { tone: "seen", text: `Activity on ${active} camera${active === 1 ? "" : "s"}` };
  const offline = all.filter((a) => a.offline);
  if (offline.length === all.length) return { tone: "error", text: "No reading from Frigate" };
  if (offline.length) return { tone: "warn", text: `Quiet · no reading from ${offline.map((a) => a.camera.name).join(", ")}` };
  return { tone: "ok", text: "All quiet" };
}

/** Sensors that change within this time on three or more cameras changed because of a restart. */
const RESTART_MS = 2000;

/** The detection that ended last, from when its sensor went off. */
export function lastSeen(
  states: States,
  cameras: PresenceCamera[],
  objects: string[] = OBJECTS,
): { camera: PresenceCamera; object: string; t: number } | undefined {
  const ended = cameras.flatMap((camera) =>
    objects.flatMap((object) => {
      const s = states[occupancyId(camera.camera, object)];
      const t = s?.state === "off" ? Date.parse(s.last_changed ?? "") : NaN;
      return Number.isFinite(t) ? [{ camera, object, t }] : [];
    }),
  );
  return ended
    .filter((e) => new Set(ended.filter((x) => Math.abs(x.t - e.t) <= RESTART_MS).map((x) => x.camera.camera)).size < 3)
    .sort((a, b) => b.t - a.t)[0];
}

/** The periods a sensor was on between `t0` and `now`. `live` is its state now, for changes after the history was read. */
export function spans(history: StatePoint[], live: StatePoint | undefined, t0: number, now: number): [number, number][] {
  const last = history[history.length - 1];
  const rows = live && (!last || live.t > last.t) ? [...history, live] : history;
  return rows.flatMap((r, i): [number, number][] => {
    const from = Math.max(r.t, t0);
    const to = Math.min(rows[i + 1]?.t ?? now, now);
    return r.s === "on" && to > from ? [[from, to]] : [];
  });
}

/** "Person 8:52 PM", "Cat, dog 8:48 PM": objects last seen at the same time share it, latest first as given. */
export function seenTimes(items: { object: string; time: string }[]): string[] {
  const byTime = new Map<string, string[]>();
  for (const { object, time } of items) byTime.set(time, [...(byTime.get(time) ?? []), object]);
  return [...byTime].map(([time, objects]) => {
    const names = objects.join(", ");
    return `${names[0].toUpperCase()}${names.slice(1)} ${time}`;
  });
}
