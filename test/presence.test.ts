import { describe, expect, it } from "vitest";
import { activity, countText, lastSeen, presenceHeadline, seenTimes, spans, type PresenceCamera } from "../src/lib/presence";

const MIN = 60_000;
const NOW = Date.UTC(2026, 0, 10, 12, 0, 0);
const at = (min: number) => NOW - min * MIN;
const iso = (min: number) => new Date(at(min)).toISOString();

const CAMS: PresenceCamera[] = [
  { camera: "porch", name: "Porch" },
  { camera: "yard", name: "Yard" },
  { camera: "den", name: "Den" },
];

/** Every sensor off since `since` minutes ago, then `over`: "yard_dog": [state, minutes ago, count]. */
function house(over: Record<string, [string, number, number?]> = {}, since = 5000) {
  const s: Record<string, { state: string; last_changed: string }> = {};
  for (const { camera } of CAMS)
    for (const o of ["person", "cat", "dog"]) {
      const [state, min, n] = over[`${camera}_${o}`] ?? ["off", since];
      s[`binary_sensor.${camera}_${o}_occupancy`] = { state, last_changed: iso(min) };
      s[`sensor.${camera}_${o}_count`] = { state: String(n ?? (state === "on" ? 1 : 0)), last_changed: iso(min) };
    }
  return s;
}

describe("countText", () => {
  it("uses the right plural", () => {
    expect([countText("person", 1), countText("person", 2), countText("dog", 1), countText("cat", 3)]).toEqual(["1 person", "2 people", "1 dog", "3 cats"]);
  });
});

describe("activity", () => {
  it("lists what each camera sees now with counts, in camera order, and skips quiet cameras", () => {
    const a = activity(house({ den_person: ["on", 3, 2], porch_dog: ["on", 1], den_cat: ["on", 9] }), CAMS);
    expect(a.map((x) => [x.camera.name, x.seen, x.offline])).toEqual([
      ["Porch", [{ object: "dog", count: 1 }], false],
      ["Yard", [], false],
      ["Den", [{ object: "person", count: 2 }, { object: "cat", count: 1 }], false],
    ]);
  });
  it("counts one when the count sensor lags behind or has no reading", () => {
    const s = house({ yard_cat: ["on", 0, 0] });
    expect(activity(s, CAMS)[1].seen).toEqual([{ object: "cat", count: 1 }]);
    delete (s as any)["sensor.yard_cat_count"];
    expect(activity(s, CAMS)[1].seen).toEqual([{ object: "cat", count: 1 }]);
  });
  it("is offline when no sensor of the camera has a reading", () => {
    const s = house({ yard_person: ["unavailable", 5], yard_cat: ["unavailable", 5], yard_dog: ["unknown", 5] });
    expect(activity(s, CAMS).map((x) => x.offline)).toEqual([false, true, false]);
    expect(activity({}, CAMS).every((x) => x.offline)).toBe(true);
  });
});

describe("presenceHeadline", () => {
  const head = (over: Parameters<typeof house>[0]) => presenceHeadline(activity(house(over), CAMS));
  it("says all quiet, or on how many cameras something is seen", () => {
    expect(head({})).toEqual({ tone: "ok", text: "All quiet" });
    expect(head({ porch_dog: ["on", 1] })).toEqual({ tone: "seen", text: "Activity on 1 camera" });
    expect(head({ porch_dog: ["on", 1], den_person: ["on", 1] })).toEqual({ tone: "seen", text: "Activity on 2 cameras" });
  });
  it("never says all quiet while a camera has no reading", () => {
    const off = { yard_person: ["unavailable", 5], yard_cat: ["unavailable", 5], yard_dog: ["unavailable", 5] } as const;
    expect(head(off as any)).toEqual({ tone: "warn", text: "Quiet · no reading from Yard" });
    expect(head({ ...(off as any), porch_dog: ["on", 1] })).toEqual({ tone: "seen", text: "Activity on 1 camera" });
    expect(presenceHeadline(activity({}, CAMS))).toEqual({ tone: "error", text: "No reading from Frigate" });
  });
});

describe("lastSeen", () => {
  it("is the detection that ended last", () => {
    expect(lastSeen(house({ porch_dog: ["off", 12], den_person: ["off", 4] }), CAMS)).toEqual({ camera: CAMS[2], object: "person", t: at(4) });
  });
  it("ignores a restart, when every sensor changes at the same moment", () => {
    expect(lastSeen(house({}, 30), CAMS)).toBeUndefined();
    expect(lastSeen(house({ yard_cat: ["off", 10] }, 30), CAMS)?.object).toBe("cat");
  });
});

describe("seenTimes", () => {
  it("lets objects seen at the same time share it", () => {
    expect(seenTimes([{ object: "person", time: "8:52" }, { object: "cat", time: "8:48" }, { object: "dog", time: "8:48" }])).toEqual(["Person 8:52", "Cat, dog 8:48"]);
    expect(seenTimes([])).toEqual([]);
  });
});

describe("spans", () => {
  const t0 = at(180);
  const p = (min: number, s: string) => ({ t: at(min), s });
  it("gives the on periods inside the window", () => {
    expect(spans([p(180, "off"), p(100, "on"), p(90, "off"), p(20, "on"), p(15, "off")], undefined, t0, NOW)).toEqual([[at(100), at(90)], [at(20), at(15)]]);
  });
  it("clips one that began before the window, and runs an open one to now", () => {
    expect(spans([p(300, "on"), p(170, "off"), p(5, "on")], undefined, t0, NOW)).toEqual([[t0, at(170)], [at(5), NOW]]);
  });
  it("ends at a gap in the readings", () => {
    expect(spans([p(60, "on"), p(50, "unavailable"), p(40, "off")], undefined, t0, NOW)).toEqual([[at(60), at(50)]]);
  });
  it("adds the live state when it is newer than the fetched history", () => {
    expect(spans([p(180, "off")], p(2, "on"), t0, NOW)).toEqual([[at(2), NOW]]);
    expect(spans([p(60, "on")], p(3, "off"), t0, NOW)).toEqual([[at(60), at(3)]]);
    expect(spans([], p(500, "off"), t0, NOW)).toEqual([]);
  });
});
