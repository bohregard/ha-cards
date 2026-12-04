import { describe, expect, it } from "vitest";
import { choiceCall, plasmaCall, purifierChoices, purifierHeadline, purifierSpeeds, purifierView } from "../src/lib/purifier";

// A Winix C545 as its integration reports it.
const WINIX = ["Auto", "Auto (PlasmaWave off)", "Manual", "Manual (PlasmaWave off)", "Sleep"];
const attrs = (o: Record<string, unknown> = {}) => ({ preset_modes: WINIX, percentage_step: 25, percentage: null, preset_mode: "Auto", ...o });

describe("purifierSpeeds", () => {
  it("names a four-speed purifier's speeds and gives HA's percentages", () => {
    expect(purifierSpeeds(25)).toEqual([
      { label: "Low", pct: 25 },
      { label: "Med", pct: 50 },
      { label: "High", pct: 75 },
      { label: "Turbo", pct: 100 },
    ]);
  });

  it("rounds down like HA, so a three-speed purifier's middle speed lands on Med", () => {
    expect(purifierSpeeds(100 / 3).map((s) => s.pct)).toEqual([33, 66, 100]);
  });

  it("has no speeds when the purifier can't set one", () => {
    expect(purifierSpeeds(undefined)).toEqual([]);
  });
});

describe("purifierView", () => {
  it("reads Auto with PlasmaWave on", () => {
    expect(purifierView("on", attrs())).toEqual({ status: "on", mode: "auto", plasma: true, speed: undefined });
  });

  it("reads PlasmaWave off from the preset", () => {
    expect(purifierView("on", attrs({ preset_mode: "Auto (PlasmaWave off)" })).plasma).toBe(false);
  });

  it("reads a manual speed from the percentage", () => {
    expect(purifierView("on", attrs({ preset_mode: "Manual (PlasmaWave off)", percentage: 75 }))).toEqual({
      status: "on",
      mode: "manual",
      plasma: false,
      speed: 2,
    });
  });

  it("doesn't know PlasmaWave in Sleep, which has no PlasmaWave preset", () => {
    expect(purifierView("on", attrs({ preset_mode: "Sleep" }))).toEqual({ status: "on", mode: "sleep", plasma: undefined, speed: undefined });
  });

  it("keeps the last mode while off, so turning on can go back to it", () => {
    expect(purifierView("off", attrs({ preset_mode: "Auto (PlasmaWave off)" }))).toEqual({
      status: "off",
      mode: "auto",
      plasma: false,
      speed: undefined,
    });
  });

  it("is offline while unavailable", () => {
    expect(purifierView("unavailable", attrs()).status).toBe("offline");
    expect(purifierView(undefined, {}).status).toBe("offline");
  });

  it("has no PlasmaWave at all on a purifier without those presets", () => {
    expect(purifierView("on", { preset_modes: ["Auto", "Sleep"], preset_mode: "Auto" }).plasma).toBeUndefined();
  });
});

describe("purifierChoices", () => {
  it("offers Auto, Sleep and each speed, lighting the one it's in", () => {
    const v = purifierView("on", attrs({ preset_mode: "Manual", percentage: 50 }));
    expect(purifierChoices(v, attrs())).toEqual([
      { key: "auto", label: "Auto", on: false },
      { key: "sleep", label: "Sleep", on: false },
      { key: "speed-0", label: "Low", on: false },
      { key: "speed-1", label: "Med", on: true },
      { key: "speed-2", label: "High", on: false },
      { key: "speed-3", label: "Turbo", on: false },
    ]);
  });

  it("lights Auto in either Auto preset", () => {
    const v = purifierView("on", attrs({ preset_mode: "Auto (PlasmaWave off)" }));
    expect(purifierChoices(v, attrs()).filter((c) => c.on).map((c) => c.key)).toEqual(["auto"]);
  });

  it("lights nothing while off", () => {
    const v = purifierView("off", attrs());
    expect(purifierChoices(v, attrs()).some((c) => c.on)).toBe(false);
  });

  it("leaves out modes the purifier doesn't have", () => {
    const a = { preset_modes: ["Auto"], percentage_step: 50, preset_mode: "Auto" };
    expect(purifierChoices(purifierView("on", a), a).map((c) => c.label)).toEqual(["Auto", "Low", "High"]);
  });
});

describe("choiceCall", () => {
  it("goes to Auto keeping PlasmaWave as it was", () => {
    const off = purifierView("on", attrs({ preset_mode: "Manual (PlasmaWave off)", percentage: 25 }));
    expect(choiceCall("auto", off, attrs())).toEqual({ service: "set_preset_mode", data: { preset_mode: "Auto (PlasmaWave off)" } });
    const on = purifierView("on", attrs({ preset_mode: "Manual", percentage: 25 }));
    expect(choiceCall("auto", on, attrs())).toEqual({ service: "set_preset_mode", data: { preset_mode: "Auto" } });
  });

  it("goes to Sleep", () => {
    expect(choiceCall("sleep", purifierView("on", attrs()), attrs())).toEqual({ service: "set_preset_mode", data: { preset_mode: "Sleep" } });
  });

  it("sets a speed by its percentage, which also turns the purifier on in manual", () => {
    expect(choiceCall("speed-3", purifierView("off", attrs()), attrs())).toEqual({ service: "set_percentage", data: { percentage: 100 } });
  });

  it("ignores a key it doesn't know", () => {
    expect(choiceCall("speed-9", purifierView("on", attrs()), attrs())).toBeUndefined();
  });
});

describe("plasmaCall", () => {
  it("swaps to the matching preset with PlasmaWave flipped", () => {
    expect(plasmaCall(purifierView("on", attrs()), attrs())).toEqual({ service: "set_preset_mode", data: { preset_mode: "Auto (PlasmaWave off)" } });
    expect(plasmaCall(purifierView("on", attrs({ preset_mode: "Manual (PlasmaWave off)", percentage: 50 })), attrs())).toEqual({
      service: "set_preset_mode",
      data: { preset_mode: "Manual" },
    });
  });

  it("can't change PlasmaWave while off, in Sleep or offline", () => {
    expect(plasmaCall(purifierView("off", attrs()), attrs())).toBeUndefined();
    expect(plasmaCall(purifierView("on", attrs({ preset_mode: "Sleep" })), attrs())).toBeUndefined();
    expect(plasmaCall(purifierView("unavailable", attrs()), attrs())).toBeUndefined();
  });
});

describe("purifierHeadline", () => {
  const speeds = purifierSpeeds(25);
  it("says what it's doing, and PlasmaWave when it's on", () => {
    expect(purifierHeadline(purifierView("on", attrs()), speeds)).toEqual({ tone: "air", text: "Auto · PlasmaWave" });
    expect(purifierHeadline(purifierView("on", attrs({ preset_mode: "Auto (PlasmaWave off)" })), speeds)).toEqual({ tone: "air", text: "Auto" });
    expect(purifierHeadline(purifierView("on", attrs({ preset_mode: "Sleep" })), speeds)).toEqual({ tone: "air", text: "Sleep" });
    expect(purifierHeadline(purifierView("on", attrs({ preset_mode: "Manual (PlasmaWave off)", percentage: 100 })), speeds)).toEqual({
      tone: "air",
      text: "Turbo",
    });
  });

  it("is quiet while off and ember while offline", () => {
    expect(purifierHeadline(purifierView("off", attrs()), speeds)).toEqual({ tone: "idle", text: "Off" });
    expect(purifierHeadline(purifierView("unavailable", attrs()), speeds)).toEqual({ tone: "error", text: "Offline" });
  });
});
