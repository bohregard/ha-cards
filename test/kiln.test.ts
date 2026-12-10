import { describe, expect, it } from "vitest";
import {
  dayName,
  kilnEntity,
  kilnStatus,
  lastValue,
  parseStep,
  parseSteps,
  programProfile,
  remainingProfile,
  stepTarget,
  type KilnInput,
} from "../src/lib/kiln";

const MIN = 60_000;
const HOUR = 60 * MIN;
// Monday 7 December 2026, 3:00 PM local time.
const NOW = new Date(2026, 11, 7, 15, 0).getTime();

function input(over: Partial<KilnInput>): KilnInput {
  return { status: "Idle", now: NOW, lang: "en-US", ...over };
}

const CONE5 = [
  { temperature: 180, rate: 200, hold_minutes: 0 },
  { temperature: 250, rate: 200, hold_minutes: 0 },
  { temperature: 1000, rate: 400, hold_minutes: 0 },
  { temperature: 1150, rate: 180, hold_minutes: 0 },
  { temperature: 1917, rate: 300, hold_minutes: 0 },
  { temperature: 2147, rate: 120, hold_minutes: 7 },
];

describe("kilnStatus", () => {
  it("says the forwarder is down when the status is unavailable", () => {
    expect(kilnStatus(input({ status: "unavailable" }))).toEqual({ state: "unavailable", tone: "error", headline: "Kiln forwarder is down" });
  });

  it("shows the kiln's error text", () => {
    const s = kilnStatus(input({ status: "Error", error: "E-1: Temperature rising too slowly", problem: true }));
    expect(s).toEqual({ state: "error", tone: "error", headline: "Error: E-1: Temperature rising too slowly" });
  });

  it("says there is a problem when the problem sensor is on with no error text", () => {
    expect(kilnStatus(input({ problem: true, error: "No Errors" })).headline).toBe("Error: the kiln reports a problem");
  });

  it("ignores 'No Errors' when the problem sensor is off", () => {
    expect(kilnStatus(input({ error: "No Errors", temperature: 72 })).state).toBe("idle");
  });

  it("puts a lost contact during a firing before the firing", () => {
    const s = kilnStatus(input({
      status: "Firing", firing: true, interrupted: true, lastUpload: NOW - 6 * MIN, temperature: 1850, step: "Ramp 5 of 6",
    }));
    expect(s).toEqual({ state: "lost", tone: "warn", headline: "Lost contact during firing 6 min ago · was 1,850°F, Ramp 5 of 6" });
  });

  it("leaves out what it doesn't know about a lost firing", () => {
    expect(kilnStatus(input({ status: "Off", firing: true, interrupted: true })).headline).toBe("Lost contact during firing");
  });

  it("shows the step and the estimated time left while firing", () => {
    const s = kilnStatus(input({ status: "Firing", firing: true, step: "Ramp 2 of 6", left: 467 }));
    expect(s).toEqual({ state: "firing", tone: "active", headline: "Firing · Ramp 2 of 6 · ~7 h 47 min left" });
  });

  it("reads Firing from the status alone", () => {
    expect(kilnStatus(input({ status: "Firing" })).headline).toBe("Firing");
  });

  it("shows a finished firing while the kiln cools", () => {
    const s = kilnStatus(input({
      status: "Complete", ended: NOW - 2 * HOUR - 5 * MIN, firingMinutes: 557, cost: 11.33, temperature: 450,
    }));
    expect(s).toEqual({ state: "cooling", tone: "ok", headline: "Done 2 h ago · 9 h 17 min · $11.33 · 450°F" });
  });

  it("calls a hot kiln that a person set back to Idle cooling", () => {
    expect(kilnStatus(input({ status: "Idle", ended: NOW - 3 * HOUR, temperature: 300 })).state).toBe("cooling");
  });

  it("calls a cool idle kiln idle", () => {
    expect(kilnStatus(input({ status: "Idle", ended: NOW - 3 * HOUR, temperature: 72 }))).toEqual({
      state: "idle", tone: "ok", headline: "On · 72°F",
    });
  });

  it("shows another mode by its own name", () => {
    expect(kilnStatus(input({ status: "Delay Start", temperature: 70 })).headline).toBe("Delay Start · 70°F");
  });

  it("shows the last firing when the kiln is off", () => {
    const s = kilnStatus(input({
      status: "Off", ended: new Date(2026, 11, 1, 22, 10).getTime(), program: "Cone 5 Medium", cost: 11.33,
    }));
    expect(s).toEqual({ state: "off", tone: "idle", headline: "Off · last fired Tue · Cone 5 Medium · $11.33" });
  });

  it("says only Off when there is no last firing", () => {
    expect(kilnStatus(input({ status: "Off" })).headline).toBe("Off");
  });

  it("waits for the first reading", () => {
    expect(kilnStatus(input({ status: "unknown" }))).toEqual({ state: "off", tone: "idle", headline: "No reading yet" });
  });

  it("uses Celsius and the currency it is given", () => {
    const s = kilnStatus(input({ status: "Complete", ended: NOW - HOUR, cost: 4.5, currency: "EUR", temperature: 230, unit: "°C" }));
    expect(s.headline).toBe("Done 1 h ago · €4.50 · 230°C");
  });
});

describe("programProfile", () => {
  it("ramps at each step's rate and holds", () => {
    const start = 0;
    const p = programProfile([
      { temperature: 200, rate: 100, hold_minutes: 0 },
      { temperature: 500, rate: 300, hold_minutes: 30 },
    ], 100, start);
    expect(p).toEqual([
      { t: 0, v: 100 },
      { t: HOUR, v: 200 },
      { t: 2 * HOUR, v: 500 },
      { t: 2 * HOUR + 30 * MIN, v: 500 },
    ]);
  });

  it("goes straight to the target at full speed (9999)", () => {
    expect(programProfile([{ temperature: 1000, rate: 9999, hold_minutes: 10 }], 70, 0)).toEqual([
      { t: 0, v: 70 },
      { t: 0, v: 1000 },
      { t: 10 * MIN, v: 1000 },
    ]);
  });

  it("ramps down for a controlled cool", () => {
    expect(programProfile([{ temperature: 1500, rate: 150, hold_minutes: 0 }], 1800, 0)).toEqual([
      { t: 0, v: 1800 },
      { t: 2 * HOUR, v: 1500 },
    ]);
  });

  it("takes about 8 h 11 min for Cone 5 Medium from 72°F", () => {
    const p = programProfile(CONE5, 72, 0);
    expect(Math.round(p[p.length - 1].t / MIN)).toBe(491);
    expect(p[p.length - 1].v).toBe(2147);
  });
});

describe("remainingProfile", () => {
  const STEPS = [
    { temperature: 1000, rate: 500, hold_minutes: 0 },
    { temperature: 2000, rate: 100, hold_minutes: 30 },
    { temperature: 1500, rate: 9999, hold_minutes: 60 },
  ];

  it("ramps from the reading to the step target, then does the steps after it", () => {
    expect(remainingProfile(STEPS, "Ramp 2 of 3", 1800, 0)).toEqual([
      { t: 0, v: 1800 },
      { t: 2 * HOUR, v: 2000 },
      { t: 2 * HOUR + 30 * MIN, v: 2000 },
      { t: 2 * HOUR + 30 * MIN, v: 1500 },
      { t: 3 * HOUR + 30 * MIN, v: 1500 },
    ]);
  });

  it("starts a hold step at the reading, with the full hold", () => {
    expect(remainingProfile(STEPS, "Hold 3 of 3", 1500, 0)).toEqual([
      { t: 0, v: 1500 },
      { t: 0, v: 1500 },
      { t: HOUR, v: 1500 },
    ]);
  });

  it("stretches the times so that the last point is at the controller's end", () => {
    // 2 h 30 min of ramp and hold become 5 h: each time doubles.
    const p = remainingProfile(STEPS.slice(0, 2), "Ramp 2 of 2", 1800, 1000, 1000 + 5 * HOUR);
    expect(p).toEqual([
      { t: 1000, v: 1800 },
      { t: 1000 + 4 * HOUR, v: 2000 },
      { t: 1000 + 5 * HOUR, v: 2000 },
    ]);
  });

  it("ends at the controller's end for the live Cone 5 Medium firing (Ramp 6 of 6 at 2010°F, 85 min left)", () => {
    const now = NOW;
    const end = now + 85 * MIN;
    const p = remainingProfile(CONE5, "Ramp 6 of 6", 2010, now, end);
    expect(p[0]).toEqual({ t: now, v: 2010 });
    expect(p[p.length - 1]).toEqual({ t: end, v: 2147 });
  });

  it("does not stretch to an end that is not after the start", () => {
    const p = remainingProfile(STEPS.slice(0, 2), "Ramp 2 of 2", 1800, 0, 0);
    expect(p[p.length - 1].t).toBe(2 * HOUR + 30 * MIN);
  });

  it("is empty when the step is not known", () => {
    expect(remainingProfile(STEPS, undefined, 1800, 0)).toEqual([]);
    expect(remainingProfile(STEPS, "Ramp 4 of 3", 1800, 0)).toEqual([]);
    expect(remainingProfile(STEPS, "Cooling", 1800, 0)).toEqual([]);
  });
});

describe("parseSteps", () => {
  it("keeps the steps with a temperature and turns strings into numbers", () => {
    expect(parseSteps([{ temperature: "180", rate: 200, hold_minutes: "0" }, { rate: 100 }, null])).toEqual([
      { temperature: 180, rate: 200, hold_minutes: 0 },
    ]);
  });

  it("is empty for anything that isn't a list", () => {
    expect(parseSteps(undefined)).toEqual([]);
    expect(parseSteps("Ramp")).toEqual([]);
  });
});

describe("parseStep and stepTarget", () => {
  it("reads the phase and the step number", () => {
    expect(parseStep("Ramp 2 of 6")).toEqual({ phase: "Ramp", n: 2, of: 6 });
    expect(parseStep("Hold 6 of 6")).toEqual({ phase: "Hold", n: 6, of: 6 });
    expect(parseStep("Cooling")).toBeUndefined();
    expect(parseStep(undefined)).toBeUndefined();
  });

  it("gives the current step's target temperature", () => {
    expect(stepTarget(CONE5, "Ramp 4 of 6")).toBe(1150);
    expect(stepTarget(CONE5, "Ramp 9 of 6")).toBeUndefined();
    expect(stepTarget(CONE5, undefined)).toBeUndefined();
  });
});

describe("lastValue", () => {
  it("finds the last reading in history", () => {
    expect(lastValue([{ t: 1, s: "1840" }, { t: 2, s: "1850" }, { t: 3, s: "unknown" }])).toBe("1850");
    expect(lastValue([{ t: 1, s: "unavailable" }])).toBeUndefined();
  });
});

describe("dayName", () => {
  it("says today, yesterday, a weekday in the last week, then a date", () => {
    expect(dayName(new Date(2026, 11, 7, 9).getTime(), NOW, "en-US")).toBe("today");
    expect(dayName(new Date(2026, 11, 6, 23).getTime(), NOW, "en-US")).toBe("yesterday");
    expect(dayName(new Date(2026, 11, 1, 22).getTime(), NOW, "en-US")).toBe("Tue");
    expect(dayName(new Date(2026, 10, 28, 12).getTime(), NOW, "en-US")).toBe("Nov 28");
  });
});

describe("kilnEntity", () => {
  const e = (entity_id: string, device_id = "kiln") => ({ entity_id, device_id, platform: "mqtt" });
  const entities = Object.fromEntries(
    [
      e("sensor.calcifer_status"),
      e("sensor.calcifer_board_temperature"),
      e("sensor.calcifer_peak_temperature"),
      e("sensor.calcifer_temperature"),
      e("sensor.calcifer_firing_time"),
      e("binary_sensor.calcifer_firing"),
      e("sensor.calcifer_firings"),
      e("sensor.shed_temperature", "shed"),
      // A renamed kiln: no exact stem match.
      e("sensor.kiln_2_status", "k2"),
      e("sensor.kiln_2_board_temperature", "k2"),
      e("sensor.big_kiln_temperature", "k2"),
    ].map((x) => [x.entity_id, x]),
  );

  it("picks the exact <slug>_<key> entity over longer ones that end the same", () => {
    expect(kilnEntity(entities, "sensor.calcifer_status", "sensor", "temperature")).toBe("sensor.calcifer_temperature");
    expect(kilnEntity(entities, "sensor.calcifer_status", "binary_sensor", "firing")).toBe("binary_sensor.calcifer_firing");
    expect(kilnEntity(entities, "sensor.calcifer_status", "sensor", "firings")).toBe("sensor.calcifer_firings");
  });

  it("falls back to the shortest entity id on the device that ends in _<key>", () => {
    expect(kilnEntity(entities, "sensor.kiln_2_status", "sensor", "temperature")).toBe("sensor.big_kiln_temperature");
  });

  it("finds nothing off the device or without a registry entry", () => {
    expect(kilnEntity(entities, "sensor.calcifer_status", "sensor", "amps_1")).toBeUndefined();
    expect(kilnEntity(entities, "sensor.nope_status", "sensor", "temperature")).toBeUndefined();
  });
});
