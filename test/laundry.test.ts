import { describe, expect, it } from "vitest";
import {
  headline,
  lgCycle,
  statusCycle,
  machineStatus,
  minutesText,
  parseDuration,
  runTimes,
  type MachineInput,
} from "../src/lib/laundry";

const MIN = 60_000;
const NOW = Date.parse("2026-11-28T15:00:00-05:00");
const at = (minAgo: number) => NOW - minAgo * MIN;
const iso = (t: number) => new Date(t).toISOString();

function lg(state: string, attrs: Record<string, unknown> = {}, updated = NOW) {
  return {
    entity_id: "sensor.washer",
    state,
    last_updated: iso(updated),
    attributes: { run_state: "-", current_course: "-", remain_time: "0:00:00", initial_time: "0:00:00",
      error_state: "off", error_message: "-", ...attrs },
  };
}

function machine(over: Partial<MachineInput>): MachineInput {
  return { name: "Washer", running: false, times: {}, now: NOW, doneMs: 4 * 60 * MIN, ...over };
}

describe("runTimes", () => {
  it("times the current run from its start, skipping restart blips", () => {
    const rows = [{ t: at(300), s: "off" }, { t: at(42), s: "on" }, { t: at(20), s: "unavailable" }, { t: at(20), s: "on" }];
    expect(runTimes(rows)).toEqual({ since: at(42), finished: undefined });
  });

  it("finds when the last run finished", () => {
    const rows = [{ t: at(300), s: "off" }, { t: at(200), s: "on" }, { t: at(150), s: "off" },
      { t: at(90), s: "on" }, { t: at(30), s: "unknown" }, { t: at(30), s: "on" }, { t: at(12), s: "off" }];
    expect(runTimes(rows)).toEqual({ since: undefined, finished: at(12) });
  });

  it("knows nothing without history", () => {
    expect(runTimes([])).toEqual({ since: undefined, finished: undefined });
  });

  it("goes by the live state when history hasn't caught up", () => {
    const old = [{ t: at(300), s: "off" }];
    expect(runTimes(old, { t: at(2), s: "on" })).toEqual({ since: at(2), finished: undefined });
    const running = [{ t: at(300), s: "off" }, { t: at(50), s: "on" }];
    expect(runTimes(running, { t: at(1), s: "off" })).toEqual({ since: undefined, finished: at(1) });
    // after a restart the live state's last_changed is new, but the state is the same: no new run
    expect(runTimes(running, { t: at(3), s: "on" })).toEqual({ since: at(50), finished: undefined });
  });
});

describe("parseDuration and minutesText", () => {
  it("reads LG's H:MM:SS", () => {
    expect([parseDuration("0:23:00"), parseDuration("1:05:30"), parseDuration("-"), parseDuration(undefined)]).toEqual(
      [23, 65, undefined, undefined]);
  });

  it("says minutes, then hours and minutes", () => {
    expect([minutesText(42), minutesText(60), minutesText(65), minutesText(0)]).toEqual(["42 min", "1 h", "1 h 5 min", "0 min"]);
  });
});

describe("lgCycle", () => {
  it("reads a real cycle", () => {
    const c = lgCycle(lg("on", { run_state: "Rinsing", current_course: "Normal", remain_time: "0:23:00", initial_time: "1:05:00" }));
    expect(c).toMatchObject({ course: "Normal", phase: "Rinsing", left: 23 });
    expect(c!.progress).toBeCloseTo(42 / 65);
  });

  it("has nothing when LG is off or has no cycle", () => {
    expect(lgCycle(lg("off", { run_state: "Rinsing" }))).toBeUndefined();
    expect(lgCycle(lg("on"))).toBeUndefined();
    expect(lgCycle(undefined)).toBeUndefined();
  });
});

describe("machineStatus", () => {
  it("runs on power alone, saying LG has no details", () => {
    expect(machineStatus(machine({ running: true, times: { since: at(42) }, watts: 1053.4, appliance: lg("off") }))).toMatchObject({
      state: "running", tone: "active", line: "Running · 42 min", elapsed: "42 min", power: 1053, noDetails: true,
    });
  });

  it("adds LG's cycle, time left and progress", () => {
    const s = machineStatus(machine({ running: true, times: { since: at(42) },
      appliance: lg("on", { run_state: "Rinsing", current_course: "Normal", remain_time: "0:23:00", initial_time: "1:05:00" }) }));
    expect(s).toMatchObject({ detail: "Normal · Rinsing", left: 23, noDetails: false });
    expect(s.progress).toBeCloseTo(42 / 65);
  });

  it("doesn't miss LG when there's no appliance to read", () => {
    expect(machineStatus(machine({ running: true })).noDetails).toBe(false);
    expect(machineStatus(machine({ running: true })).line).toBe("Running");
  });

  it("is done for 4 hours, then idle", () => {
    expect(machineStatus(machine({ times: { finished: at(12) } }))).toMatchObject({ state: "done", tone: "ok", line: "Done 12 min ago" });
    expect(machineStatus(machine({ times: { finished: at(241) } }))).toMatchObject({ state: "idle", line: "Idle" });
    expect(machineStatus(machine({}))).toMatchObject({ state: "idle", tone: "idle", line: "Idle" });
  });

  it("waits to be unloaded while LG, updated since it finished, says the door is shut", () => {
    const shut = lg("off", { door_open: "off" }, at(5));
    expect(machineStatus(machine({ times: { finished: at(12) }, appliance: shut }))).toMatchObject({
      state: "unload", tone: "warn", line: "Waiting to be unloaded", detail: "Done 12 min ago",
    });
    const opened = lg("off", { door_open: "on" }, at(5));
    expect(machineStatus(machine({ times: { finished: at(12) }, appliance: opened })).state).toBe("idle");
    const stale = lg("off", { door_open: "off" }, at(60));
    expect(machineStatus(machine({ times: { finished: at(12) }, appliance: stale })).state).toBe("done");
  });

  it("shows LG's error first", () => {
    expect(machineStatus(machine({ running: true, appliance: lg("on", { error_state: "on", error_message: "UE" }) })))
      .toMatchObject({ state: "error", tone: "error", line: "Error · UE" });
  });
});

describe("headline", () => {
  const s = (name: string, over: Partial<MachineInput>) => ({ name, status: machineStatus(machine({ name, ...over })) });

  it("puts an error, then an unload, then a run, then done", () => {
    const running = s("Washer", { running: true, times: { since: at(42) } });
    const unload = s("Dryer", { times: { finished: at(12) }, appliance: lg("off", { door_open: "off" }, at(5)) });
    const error = s("Dryer", { appliance: lg("off", { error_state: "on", error_message: "Filter" }) });
    const done = s("Dryer", { times: { finished: at(12) } });
    expect(headline([running, error])).toEqual({ tone: "error", text: "Dryer error · Filter" });
    expect(headline([running, unload])).toEqual({ tone: "warn", text: "Dryer done · waiting to be unloaded" });
    expect(headline([running, done])).toEqual({ tone: "active", text: "Washer running · 42 min" });
    expect(headline([s("Washer", {}), done])).toEqual({ tone: "ok", text: "Dryer done 12 min ago" });
  });

  it("says the time left when LG has it", () => {
    const lgRun = s("Washer", { running: true, times: { since: at(42) },
      appliance: lg("on", { run_state: "Washing", remain_time: "0:23:00", initial_time: "1:05:00" }) });
    expect(headline([lgRun]).text).toBe("Washer · 23 min left");
  });

  it("says when everything is idle", () => {
    expect(headline([s("Washer", {}), s("Dryer", {})])).toEqual({ tone: "idle", text: "Both idle" });
    expect(headline([s("Washer", {})]).text).toBe("Idle");
  });
});


// Appliances that report through separate entities (e.g. a status enum sensor).
const RUNNING = ["Drying", "Cooling", "Paused"];
const isRunning = (s: string) => RUNNING.includes(s);

describe("runTimes with a status sensor", () => {
  it("treats every running status as one run, skipping blips", () => {
    const rows = [{ t: at(300), s: "Off" }, { t: at(250), s: "Standby" }, { t: at(42), s: "Drying" },
      { t: at(30), s: "unavailable" }, { t: at(30), s: "Drying" }, { t: at(5), s: "Cooling" }];
    expect(runTimes(rows, undefined, isRunning)).toEqual({ since: at(42), finished: undefined });
  });

  it("ends the run at the first status that isn't running", () => {
    const rows = [{ t: at(300), s: "Off" }, { t: at(80), s: "Drying" }, { t: at(12), s: "End" },
      { t: at(10), s: "Wrinkle care" }, { t: at(2), s: "Off" }];
    expect(runTimes(rows, undefined, isRunning)).toEqual({ since: undefined, finished: at(12) });
  });
});

describe("statusCycle", () => {
  it("builds the cycle from separate entities", () => {
    const c = statusCycle({ course: "Towels", phase: "Drying", remaining: "23", total: "65" });
    expect(c).toMatchObject({ course: "Towels", phase: "Drying", left: 23 });
    expect(c!.progress).toBeCloseTo(42 / 65);
  });

  it("names a downloaded course instead of saying Downloaded", () => {
    expect(statusCycle({ course: "Downloaded", downloaded: "Small Load", phase: "Washing" })?.course).toBe("Small Load");
    expect(statusCycle({ course: "downloaded", downloaded: "Not selected", phase: "Washing" })?.course).toBe("downloaded");
    expect(statusCycle({ course: "Normal", downloaded: "Small Load", phase: "Washing" })?.course).toBe("Normal");
  });

  it("leaves out what it can't read", () => {
    expect(statusCycle({ course: "unknown", phase: "Drying", remaining: "x", total: "0" }))
      .toEqual({ course: undefined, phase: "Drying", left: undefined, progress: undefined });
    expect(statusCycle({ course: "Not selected", phase: "Cooling", remaining: "5", total: undefined }))
      .toEqual({ course: undefined, phase: "Cooling", left: 5, progress: undefined });
    expect(statusCycle({ phase: undefined })).toBeUndefined();
  });
});

describe("machineStatus from status entities", () => {
  it("uses the given cycle, and flags a missing one when details are expected", () => {
    const cycle = statusCycle({ course: "Towels", phase: "Drying", remaining: "23", total: "65" });
    expect(machineStatus(machine({ running: true, times: { since: at(42) }, cycle, details: true }))).toMatchObject({
      state: "running", detail: "Towels · Drying", left: 23, noDetails: false,
    });
    expect(machineStatus(machine({ running: true, details: true })).noDetails).toBe(true);
  });

  it("says paused in the headline too", () => {
    const paused = machineStatus(machine({ name: "Dryer", running: true, paused: true, times: { since: at(42) },
      cycle: statusCycle({ phase: "Paused", remaining: "23", total: "65" }) }));
    expect(headline([{ name: "Dryer", status: paused }])).toEqual({ tone: "warn", text: "Dryer paused · 23 min left" });
    const noTime = machineStatus(machine({ name: "Dryer", running: true, paused: true, times: { since: at(42) } }));
    expect(headline([{ name: "Dryer", status: noTime }]).text).toBe("Dryer paused · 42 min");
  });

  it("says Paused in amber", () => {
    expect(machineStatus(machine({ running: true, paused: true, times: { since: at(42) } }))).toMatchObject({
      state: "running", tone: "warn", line: "Paused · 42 min",
    });
  });

  it("waits to be unloaded for as long as the machine says it's finished", () => {
    expect(machineStatus(machine({ finished: true, times: { finished: at(300) } }))).toMatchObject({
      state: "unload", tone: "warn", line: "Waiting to be unloaded", detail: "Done 5 h ago",
    });
    expect(machineStatus(machine({ finished: true })).detail).toBeUndefined();
  });

  it("shows a given error", () => {
    expect(machineStatus(machine({ error: "Temperature sensor error (tE1)" }))).toMatchObject({
      state: "error", tone: "error", line: "Error · Temperature sensor error (tE1)",
    });
  });
});
