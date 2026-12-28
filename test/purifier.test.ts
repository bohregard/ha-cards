import { describe, expect, it } from "vitest";
import {
  choiceCall,
  plasmaCall,
  plasmaSwitchService,
  powerCall,
  purifierChoices,
  purifierHeadline,
  purifierSpeeds,
  purifierView,
  purifiersHeadline,
  rowChoices,
  rowCall,
} from "../src/lib/purifier";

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

  it("turns the purifier on into Auto or Sleep while it's off, since a preset alone can leave it off", () => {
    expect(choiceCall("sleep", purifierView("off", attrs()), attrs())).toEqual({ service: "turn_on", data: { preset_mode: "Sleep" } });
    const off = attrs({ preset_mode: "Manual (PlasmaWave off)" });
    expect(choiceCall("auto", purifierView("off", off), off)).toEqual({ service: "turn_on", data: { preset_mode: "Auto (PlasmaWave off)" } });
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

describe("powerCall", () => {
  it("turns it off while it runs", () => {
    expect(powerCall(purifierView("on", attrs()), attrs())).toEqual({ service: "turn_off", data: {} });
  });

  it("turns it on into the preset it was in", () => {
    const a = attrs({ preset_mode: "Auto (PlasmaWave off)" });
    expect(powerCall(purifierView("off", a), a)).toEqual({ service: "turn_on", data: { preset_mode: "Auto (PlasmaWave off)" } });
  });

  it("turns it on plainly when it reports no preset", () => {
    const a = attrs({ preset_mode: "" });
    expect(powerCall(purifierView("off", a), a)).toEqual({ service: "turn_on", data: {} });
    expect(powerCall(purifierView("off", { percentage: 0 }), { percentage: 0 })).toEqual({ service: "turn_on", data: {} });
  });

  it("does nothing while offline", () => {
    expect(powerCall(purifierView("unavailable", attrs()), attrs())).toBeUndefined();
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

// A purifier fan with speeds only and no presets, as an ESPHome template fan reports it
// (the Levoit LV-H128 retrofit: speed 1 is its Sleep, 2 Low, 3 High).
describe("a fan with speeds only", () => {
  const NAMES = ["Sleep", "Low", "High"];
  const plain = (o: Record<string, unknown> = {}) => ({ percentage_step: 100 / 3, percentage: 0, ...o });

  it("labels the speeds with speed_names, and keeps HA's percentages", () => {
    expect(purifierSpeeds(100 / 3, NAMES)).toEqual([
      { label: "Sleep", pct: 33 },
      { label: "Low", pct: 66 },
      { label: "High", pct: 100 },
    ]);
  });

  it("falls back to the usual names for speeds that speed_names leaves out", () => {
    expect(purifierSpeeds(25, ["Quiet"]).map((s) => s.label)).toEqual(["Quiet", "Med", "High", "Turbo"]);
  });

  it("offers only the speeds, and lights the one it runs at", () => {
    const a = plain({ percentage: 66 });
    expect(purifierChoices(purifierView("on", a), a, NAMES)).toEqual([
      { key: "speed-0", label: "Sleep", on: false },
      { key: "speed-1", label: "Low", on: true },
      { key: "speed-2", label: "High", on: false },
    ]);
  });

  it("says its speed, not Auto, while it runs", () => {
    const a = plain({ percentage: 33 });
    expect(purifierHeadline(purifierView("on", a), purifierSpeeds(a.percentage_step, NAMES))).toEqual({ tone: "air", text: "Sleep" });
    expect(purifierHeadline(purifierView("on", a), purifierSpeeds(a.percentage_step))).toEqual({ tone: "air", text: "Low" });
  });

  it("says On when it runs without a speed it reports", () => {
    expect(purifierHeadline(purifierView("on", { percentage: null }), [])).toEqual({ tone: "air", text: "On" });
  });

  it("is Off while off", () => {
    expect(purifierHeadline(purifierView("off", plain()), purifierSpeeds(100 / 3, NAMES))).toEqual({ tone: "idle", text: "Off" });
  });
});

// A Winix C545 on mill1000's ESPHome firmware: presets Auto and Sleep only (no preset at a set
// speed), four speeds, and PlasmaWave as its own switch. Off, it reports Auto.
describe("a purifier with a PlasmaWave switch", () => {
  const esp = (o: Record<string, unknown> = {}) => ({ preset_modes: ["Auto", "Sleep"], percentage_step: 25, percentage: 25, preset_mode: "Auto", ...o });

  it("reads PlasmaWave from the switch, in any mode", () => {
    expect(purifierView("on", esp(), "on").plasma).toBe(true);
    expect(purifierView("on", esp({ preset_mode: "Sleep", percentage: 0 }), "on").plasma).toBe(true);
    expect(purifierView("on", esp({ preset_mode: "", percentage: 50 }), "off")).toEqual({ status: "on", mode: undefined, plasma: false, speed: 1 });
  });

  it("doesn't know PlasmaWave while the switch is offline", () => {
    expect(purifierView("on", esp(), "unavailable").plasma).toBeUndefined();
  });

  it("flips the switch while it runs, in any mode", () => {
    expect(plasmaSwitchService(purifierView("on", esp(), "on"))).toBe("turn_off");
    expect(plasmaSwitchService(purifierView("on", esp({ preset_mode: "Sleep", percentage: 0 }), "off"))).toBe("turn_on");
  });

  it("can't flip the switch while off, offline, or with the switch offline", () => {
    expect(plasmaSwitchService(purifierView("off", esp(), "off"))).toBeUndefined();
    expect(plasmaSwitchService(purifierView("unavailable", esp(), "off"))).toBeUndefined();
    expect(plasmaSwitchService(purifierView("on", esp(), "unavailable"))).toBeUndefined();
  });

  it("offers Auto, Sleep and four speeds, and lights the speed it runs at", () => {
    const a = esp({ preset_mode: "", percentage: 75 });
    expect(purifierChoices(purifierView("on", a, "on"), a).filter((c) => c.on).map((c) => c.label)).toEqual(["High"]);
    expect(purifierChoices(purifierView("on", a, "on"), a).map((c) => c.label)).toEqual(["Auto", "Sleep", "Low", "Med", "High", "Turbo"]);
  });

  it("says its speed or mode, and PlasmaWave when the switch is on", () => {
    const speeds = purifierSpeeds(25);
    expect(purifierHeadline(purifierView("on", esp({ preset_mode: "", percentage: 75 }), "on"), speeds)).toEqual({ tone: "air", text: "High · PlasmaWave" });
    expect(purifierHeadline(purifierView("on", esp({ preset_mode: "Sleep", percentage: 0 }), "off"), speeds)).toEqual({ tone: "air", text: "Sleep" });
  });

  it("still turns on from off with the turn_on preset", () => {
    expect(choiceCall("auto", purifierView("off", esp(), "off"), esp())).toEqual({ service: "turn_on", data: { preset_mode: "Auto" } });
  });
});

// A Levoit on ESPHome: three speeds, no presets.
const LEVOIT = { preset_modes: [], preset_mode: "", percentage_step: 100 / 3, percentage: 100 };

describe("rowChoices", () => {
  it("puts Off first, then the purifier's own choices", () => {
    const names = ["Sleep", "Low", "High"];
    expect(rowChoices(purifierView("on", LEVOIT), LEVOIT, names)).toEqual([
      { key: "off", label: "Off", on: false },
      { key: "speed-0", label: "Sleep", on: false },
      { key: "speed-1", label: "Low", on: false },
      { key: "speed-2", label: "High", on: true },
    ]);
  });

  it("lights only Off while it's off", () => {
    const a = attrs();
    expect(rowChoices(purifierView("off", a), a).filter((c) => c.on).map((c) => c.key)).toEqual(["off"]);
  });

  it("lights nothing while offline", () => {
    expect(rowChoices(purifierView("unavailable", LEVOIT), LEVOIT).some((c) => c.on)).toBe(false);
  });
});

describe("rowCall", () => {
  it("turns it off, and does nothing when it's already off or offline", () => {
    expect(rowCall("off", purifierView("on", LEVOIT), LEVOIT)).toEqual({ service: "turn_off", data: {} });
    expect(rowCall("off", purifierView("off", LEVOIT), LEVOIT)).toBeUndefined();
    expect(rowCall("off", purifierView("unavailable", LEVOIT), LEVOIT)).toBeUndefined();
  });

  it("sets a speed or a mode like the single card", () => {
    expect(rowCall("speed-1", purifierView("off", LEVOIT), LEVOIT)).toEqual({ service: "set_percentage", data: { percentage: 66 } });
    expect(rowCall("sleep", purifierView("off", attrs()), attrs())).toEqual({ service: "turn_on", data: { preset_mode: "Sleep" } });
  });
});

describe("purifiersHeadline", () => {
  const row = (o = {}) => ({ name: "Office", status: "on" as const, ...o });

  it("counts what's running when all is well", () => {
    expect(purifiersHeadline([row({ filter: 91 }), row({ status: "off" as const })])).toEqual({ tone: "air", text: "1 of 2 running" });
    expect(purifiersHeadline([row(), row()])).toEqual({ tone: "air", text: "All running" });
    expect(purifiersHeadline([row({ status: "off" as const })])).toEqual({ tone: "idle", text: "All off" });
  });

  it("puts poor air first, then a filter, then one that's offline", () => {
    const poor = row({ name: "Living Room", air: 3 });
    const worn = row({ name: "Master", filter: 0 });
    const gone = row({ name: "Shed", status: "offline" as const });
    expect(purifiersHeadline([gone, worn, poor])).toEqual({ tone: "error", text: "Living Room air poor +2" });
    expect(purifiersHeadline([gone, worn])).toEqual({ tone: "warn", text: "Replace Master filter +1" });
    expect(purifiersHeadline([gone, row()])).toEqual({ tone: "warn", text: "Shed offline" });
  });

  it("says a low filter is low before it runs out", () => {
    expect(purifiersHeadline([row({ filter: 8 })])).toEqual({ tone: "warn", text: "Office filter low" });
  });

  it("counts one purifier's two problems", () => {
    expect(purifiersHeadline([row({ air: 4, filter: 5 })])).toEqual({ tone: "error", text: "Office air very poor +1" });
  });

  it("ignores the stale air level of a purifier that's off", () => {
    expect(purifiersHeadline([row({ status: "off" as const, air: 4 })])).toEqual({ tone: "idle", text: "All off" });
  });
});
