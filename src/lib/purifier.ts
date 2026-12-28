import { qualityLevel } from "./air";
import { FILTER_LOW } from "./fridge";

/**
 * An air purifier from its fan entity: on, off or offline, its mode (Auto, Sleep or a manual
 * speed) and PlasmaWave. Built for Winix, whose cloud integration folds PlasmaWave into the presets
 * ("Auto" and "Auto (PlasmaWave off)", "Manual" and "Manual (PlasmaWave off)", "Sleep"). A Winix on
 * ESPHome (mill1000's C545 firmware) has only Auto and Sleep, and PlasmaWave as its own switch.
 */

export type PurifierMode = "auto" | "sleep" | "manual";

export interface PurifierView {
  status: "on" | "off" | "offline";
  /** The mode it's in, or was in before it was turned off. */
  mode?: PurifierMode;
  /**
   * From the PlasmaWave switch when there is one. Otherwise from the preset: undefined when the
   * purifier has no PlasmaWave presets, or in Sleep, which doesn't say.
   */
  plasma?: boolean;
  /** Index into the speeds, in manual only. */
  speed?: number;
}

export interface PurifierSpeed {
  label: string;
  pct: number;
}

export interface PurifierChoice {
  key: string;
  label: string;
  on: boolean;
}

export interface FanCall {
  service: string;
  data: Record<string, unknown>;
}

export type PurifierTone = "air" | "idle" | "error";

type Attrs = Record<string, any>;

const NAMES: Record<number, string[]> = {
  1: ["On"],
  2: ["Low", "High"],
  3: ["Low", "Med", "High"],
  4: ["Low", "Med", "High", "Turbo"],
  5: ["Low", "Med", "High", "Turbo", "Super"],
};
const PLASMA_OFF = / \(plasmawave off\)$/i;
const MODE_LABEL: Record<PurifierMode, string> = { auto: "Auto", sleep: "Sleep", manual: "Manual" };

/**
 * The speed buttons from `percentage_step`, at the percentages HA maps back to each speed.
 * `names` labels them in order (for example a purifier whose slowest speed is its Sleep);
 * speeds it leaves out keep the usual names.
 */
export function purifierSpeeds(step: number | undefined, names?: string[]): PurifierSpeed[] {
  if (!step || step <= 0) return [];
  const n = Math.round(100 / step);
  return Array.from({ length: n }, (_, i) => {
    const pct = Math.floor(((i + 1) * 100) / n);
    return { label: names?.[i] ?? NAMES[n]?.[i] ?? `${pct}%`, pct };
  });
}

function modeOf(preset: unknown): PurifierMode | undefined {
  const p = String(preset ?? "").toLowerCase();
  if (p.startsWith("auto")) return "auto";
  if (p.startsWith("sleep")) return "sleep";
  if (p.startsWith("manual")) return "manual";
  return undefined;
}

const hasPlasma = (a: Attrs) => ((a.preset_modes ?? []) as string[]).some((p) => PLASMA_OFF.test(p));

/** The preset for a mode with PlasmaWave on or off, if the purifier has it. */
function presetFor(a: Attrs, mode: PurifierMode, plasma: boolean | undefined): string | undefined {
  const presets: string[] = a.preset_modes ?? [];
  const base = presets.filter((p) => modeOf(p) === mode);
  return (plasma === false ? base.find((p) => PLASMA_OFF.test(p)) : base.find((p) => !PLASMA_OFF.test(p))) ?? base[0];
}

/**
 * `plasmaSwitch` is the state of the purifier's PlasmaWave switch, when it has one: then PlasmaWave
 * comes from the switch in every mode, and is unknown while the switch is offline.
 */
export function purifierView(state: string | undefined, a: Attrs, plasmaSwitch?: string): PurifierView {
  if (state !== "on" && state !== "off") return { status: "offline" };
  const mode = modeOf(a.preset_mode);
  const plasma =
    plasmaSwitch !== undefined
      ? plasmaSwitch === "on" || plasmaSwitch === "off"
        ? plasmaSwitch === "on"
        : undefined
      : hasPlasma(a) && (mode === "auto" || mode === "manual")
        ? !PLASMA_OFF.test(String(a.preset_mode))
        : undefined;
  const speeds = purifierSpeeds(a.percentage_step);
  const pct = typeof a.percentage === "number" ? a.percentage : undefined;
  const speed =
    state === "on" && mode !== "auto" && mode !== "sleep" && pct !== undefined && pct > 0 && speeds.length
      ? Math.min(speeds.length - 1, Math.max(0, Math.ceil((pct * speeds.length) / 100) - 1))
      : undefined;
  return { status: state, mode, plasma, speed };
}

/** Auto, Sleep and each speed, as one row of buttons; the one it's in is lit. */
export function purifierChoices(v: PurifierView, a: Attrs, names?: string[]): PurifierChoice[] {
  const on = v.status === "on";
  const modes = (["auto", "sleep"] as const)
    .filter((m) => presetFor(a, m, undefined))
    .map((m) => ({ key: m, label: MODE_LABEL[m], on: on && v.mode === m }));
  const speeds = purifierSpeeds(a.percentage_step, names).map((s, i) => ({ key: `speed-${i}`, label: s.label, on: on && v.speed === i }));
  return [...modes, ...speeds];
}

/**
 * The fan service for a choice. A speed also turns the purifier on and puts it in manual. While
 * off, Auto and Sleep go through turn_on: a preset call alone leaves an ESPHome Winix off.
 */
export function choiceCall(key: string, v: PurifierView, a: Attrs): FanCall | undefined {
  if (key === "auto" || key === "sleep") {
    const preset = presetFor(a, key, v.plasma);
    if (!preset) return undefined;
    return { service: v.status === "on" ? "set_preset_mode" : "turn_on", data: { preset_mode: preset } };
  }
  const speed = purifierSpeeds(a.percentage_step)[Number(key.replace("speed-", ""))];
  return key.startsWith("speed-") && speed ? { service: "set_percentage", data: { percentage: speed.pct } } : undefined;
}

/**
 * The power switch: off while it runs; on into the preset it was in (a plain turn_on on the Winix
 * cloud integration always picks Auto), or a plain turn_on when it reports no preset.
 */
export function powerCall(v: PurifierView, a: Attrs): FanCall | undefined {
  if (v.status === "offline") return undefined;
  if (v.status === "on") return { service: "turn_off", data: {} };
  const preset = typeof a.preset_mode === "string" && a.preset_mode ? a.preset_mode : undefined;
  return { service: "turn_on", data: preset ? { preset_mode: preset } : {} };
}

/** With a PlasmaWave switch: the switch service that flips it, while the purifier runs, in any mode. */
export function plasmaSwitchService(v: PurifierView): "turn_on" | "turn_off" | undefined {
  if (v.status !== "on" || v.plasma === undefined) return undefined;
  return v.plasma ? "turn_off" : "turn_on";
}

/** Flip PlasmaWave by moving to the same mode's other preset; only while running in Auto or manual. */
export function plasmaCall(v: PurifierView, a: Attrs): FanCall | undefined {
  if (v.status !== "on" || v.plasma === undefined || (v.mode !== "auto" && v.mode !== "manual")) return undefined;
  const preset = presetFor(a, v.mode, !v.plasma);
  return preset ? { service: "set_preset_mode", data: { preset_mode: preset } } : undefined;
}

/**
 * The line under the name: what it's doing, and PlasmaWave when it's on. A fan with no presets
 * (no mode) says its speed, or On when it reports none.
 */
export function purifierHeadline(v: PurifierView, speeds: PurifierSpeed[]): { tone: PurifierTone; text: string } {
  if (v.status === "offline") return { tone: "error", text: "Offline" };
  if (v.status === "off") return { tone: "idle", text: "Off" };
  const speed = v.speed !== undefined ? speeds[v.speed]?.label : undefined;
  const what =
    v.mode === "auto" || v.mode === "sleep" ? MODE_LABEL[v.mode] : speed ?? (v.mode === "manual" ? "Manual" : "On");
  return { tone: "air", text: v.plasma ? `${what} · PlasmaWave` : what };
}

/** One purifier's row on the shared card: Off, then the same choices as the single card. */
export function rowChoices(v: PurifierView, a: Attrs, names?: string[]): PurifierChoice[] {
  return [{ key: "off", label: "Off", on: v.status === "off" }, ...purifierChoices(v, a, names)];
}

export function rowCall(key: string, v: PurifierView, a: Attrs): FanCall | undefined {
  if (key !== "off") return choiceCall(key, v, a);
  return v.status === "on" ? powerCall(v, a) : undefined;
}

export interface PurifierSummary {
  name: string;
  status: PurifierView["status"];
  /** Air quality level, 1–4. */
  air?: number;
  /** Filter life left, in percent. */
  filter?: number;
}

/** The shared card's one line: poor air, then a filter, then one that's offline, then how many run. */
export function purifiersHeadline(rows: PurifierSummary[]): { tone: PurifierTone | "warn"; text: string } {
  const poor = rows
    .filter((r) => r.status === "on" && (r.air ?? 0) >= 3)
    .sort((x, y) => y.air! - x.air!)
    .map((r) => `${r.name} air ${qualityLevel(String(r.air))!.label.toLowerCase()}`);
  const pct = (r: PurifierSummary) => (r.filter === undefined ? undefined : Math.round(r.filter));
  const worn = rows.filter((r) => pct(r) !== undefined && pct(r)! <= 0).map((r) => `Replace ${r.name} filter`);
  const low = rows.filter((r) => pct(r) !== undefined && pct(r)! > 0 && pct(r)! <= FILTER_LOW).map((r) => `${r.name} filter low`);
  const gone = rows.filter((r) => r.status === "offline").map((r) => `${r.name} offline`);
  const problems = [...poor, ...worn, ...low, ...gone];
  if (problems.length) return { tone: poor.length ? "error" : "warn", text: problems[0] + (problems.length > 1 ? ` +${problems.length - 1}` : "") };
  const running = rows.filter((r) => r.status === "on").length;
  if (!running) return { tone: "idle", text: "All off" };
  return { tone: "air", text: running === rows.length ? "All running" : `${running} of ${rows.length} running` };
}
