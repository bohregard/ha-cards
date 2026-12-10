import { css, html, nothing, svg } from "lit";
import { state } from "lit/decorators.js";
import { BaseCard } from "../lib/base-card";
import { linePath } from "../lib/chart";
import { ago, when } from "../lib/format";
import { fetchHistory, type StatePoint, type ValuePoint } from "../lib/history";
import {
  formatCost,
  formatTemp,
  FULL_SPEED,
  kilnEntity,
  kilnStatus,
  lastValue,
  parseStep,
  parseSteps,
  programProfile,
  remainingProfile,
  stepTarget,
  type KilnState,
  type KilnTone,
} from "../lib/kiln";
import { minutesText } from "../lib/laundry";
import { fold, foldButton } from "./fold";
import { homeStyles } from "./home-styles";

export interface KilnCardConfig {
  type: string;
  /** The kiln's `status` sensor (skutt-kiln-mqtt), e.g. sensor.calcifer_status. */
  entity: string;
  title?: string;
  /** Watts drawn by the kiln's circuit, shown while it fires. */
  power?: string;
}

/** The forwarder's entity keys (`<slug>_<key>`): a contract with skutt-kiln-mqtt. */
const SENSORS = [
  "temperature", "set_point", "peak_temperature", "step", "time_remaining", "firing_time", "estimated_end",
  "firing_started", "firing_ended", "firing_cost", "program", "firings", "last_upload",
] as const;
const BINARY = ["firing", "problem", "online"] as const;
type Key = (typeof SENSORS)[number] | (typeof BINARY)[number];

const MIN = 60_000;
const HOUR = 60 * MIN;
const TICK_MS = 30_000;
/** The last firing's chart stays this long after it ends. */
const CHART_AFTER_MS = 24 * HOUR;
const W = 300;
const H = 120;
const ICON_CLASS: Record<KilnTone, string> = { error: "bad", warn: "due", active: "lit", ok: "ok", idle: "" };
const ICON: Record<KilnState, string> = {
  firing: "mdi:fire", lost: "mdi:fire-alert", cooling: "mdi:fire", idle: "mdi:fire", off: "mdi:fire-off",
  error: "mdi:alert-circle-outline", unavailable: "mdi:lan-disconnect",
};

/**
 * A Skutt kiln from the skutt-kiln-mqtt forwarder: what it's doing, the temperature against the
 * program's target curve, the time left and the cost, and the program's steps. Off is not a fault:
 * the card then shows the last firing, and its chart for a day after it ended.
 */
export class BrinstarKilnCard extends BaseCard<KilnCardConfig> {
  @state() private now = Date.now();
  @state() private rows: Record<string, StatePoint[]> = {};
  @state() private open = false;
  private ticker?: number;
  private ids: Partial<Record<Key, string>> = {};
  private idsSource?: object;
  private idsAnchor?: string;

  static styles = [
    homeStyles,
    css`
      button.hit { border: 0; padding: 0; background: none; font: inherit; color: inherit; }
      .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .who .name { font-size: 1rem; font-weight: 600; }
      .head { font-size: 0.88rem; font-weight: 600; color: var(--bp-muted); overflow-wrap: anywhere; }
      /* Tone text is mixed toward the text colour so it stays readable in light themes. */
      .head.active { color: color-mix(in srgb, var(--bp-lamp) 70%, var(--bp-text)); }
      .head.warn { color: color-mix(in srgb, var(--bp-amber) 70%, var(--bp-text)); }
      .head.error { color: var(--bp-error); }
      .ico.due { background: color-mix(in srgb, var(--bp-amber) 16%, transparent); color: color-mix(in srgb, var(--bp-amber) 80%, var(--bp-text)); }
      .ico.ok { background: color-mix(in srgb, var(--bp-ok) 16%, transparent); color: var(--bp-ok); }

      .now { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 8px 16px; }
      .now .sub { margin-top: 0; display: flex; flex-direction: column; gap: 2px; text-align: right; font-size: 0.85rem; }
      .big.was { color: var(--bp-muted); }

      .plot { position: relative; }
      .chart .area { fill: color-mix(in srgb, var(--bp-muted) 12%, transparent); }
      .chart .mark { stroke: var(--bp-lamp); stroke-width: 1.5; stroke-dasharray: 2 3; vector-effect: non-scaling-stroke; }
      .dot {
        position: absolute; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%;
        background: var(--bp-lamp); box-shadow: 0 0 0 3px color-mix(in srgb, var(--bp-lamp) 25%, transparent);
      }
      .dot.warn { background: var(--bp-amber); }
      .key { display: inline-flex; align-items: center; gap: 6px; font-weight: 500; color: var(--bp-muted); }
      .key i { display: inline-block; width: 16px; border-top: 2px solid var(--bp-muted); }
      .key i.dash { border-top: 1.5px dashed color-mix(in srgb, var(--bp-text) 55%, transparent); }

      .facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 12px 16px; }
      .fact { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .fact .k { font-size: 0.75rem; font-weight: 600; color: var(--bp-muted); }
      .fact .v { font-size: 1rem; font-weight: 600; overflow-wrap: anywhere; }

      table { width: 100%; max-width: 520px; border-collapse: collapse; font-size: 0.85rem; }
      th { text-align: left; font-size: 0.75rem; font-weight: 600; color: var(--bp-muted); padding: 0 8px 4px; }
      td { padding: 6px 8px; font-weight: 500; }
      th:not(:first-child), td:not(:first-child) { text-align: right; }
      tr.cur td { background: color-mix(in srgb, var(--bp-lamp) 14%, transparent); font-weight: 600; }
      tr.cur td:first-child { border-radius: 8px 0 0 8px; }
      tr.cur td:last-child { border-radius: 0 8px 8px 0; }

      .foot { display: flex; justify-content: space-between; gap: 12px; font-size: 0.75rem; font-weight: 500; color: var(--bp-muted); }
    `,
  ];

  static getStubConfig() {
    return { entity: "sensor.kiln_status" };
  }

  setConfig(config: KilnCardConfig) {
    if (!config?.entity) throw new Error("Set `entity`: the kiln's status sensor (e.g. sensor.calcifer_status)");
    this.config = config;
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: "auto" };
  }

  connectedCallback() {
    super.connectedCallback();
    this.now = Date.now();
    this.ticker = window.setInterval(() => (this.now = Date.now()), TICK_MS);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.clearInterval(this.ticker);
  }

  /** The kiln's other entities, looked up once per registry. */
  private ent(key: Key): string | undefined {
    const reg = this.hass?.entities;
    const anchor = this.config?.entity;
    if (!reg || !anchor) return undefined;
    if (this.idsSource !== reg || this.idsAnchor !== anchor) {
      this.idsSource = reg;
      this.idsAnchor = anchor;
      this.ids = Object.fromEntries([
        ...SENSORS.map((k) => [k, kilnEntity(reg, anchor, "sensor", k)]),
        ...BINARY.map((k) => [k, kilnEntity(reg, anchor, "binary_sensor", k)]),
      ]);
    }
    return this.ids[key];
  }

  protected watched() {
    return [this.config?.entity, this.config?.power, ...SENSORS.map((k) => this.ent(k)), ...BINARY.map((k) => this.ent(k))];
  }

  private time(key: Key): number | undefined {
    const t = Date.parse(this.val(this.ent(key)) ?? "");
    return Number.isFinite(t) ? t : undefined;
  }

  private isFiring(): boolean {
    return this.val(this.config?.entity) === "Firing" || this.on(this.ent("firing"));
  }

  /** The chart's time range: this firing, or the last one for a day after it ended. */
  private window(): { start: number; active: boolean } | undefined {
    const started = this.time("firing_started");
    if (this.isFiring()) return { start: started ?? this.now - 12 * HOUR, active: true };
    const ended = this.time("firing_ended");
    if (started === undefined || ended === undefined || ended < started || this.now - ended >= CHART_AFTER_MS) return undefined;
    return { start: started, active: false };
  }

  protected historyKey() {
    const w = this.window();
    return w ? `${w.start}|${w.active}|${this.val(this.config?.entity) ?? ""}|${this.time("firing_ended") ?? ""}` : "";
  }

  protected async loadHistory() {
    const w = this.window();
    const ids = [this.ent("temperature"), this.ent("step")].filter((x): x is string => !!x);
    if (!this.hass || !w || !ids.length) {
      this.rows = {};
      return;
    }
    this.rows = await fetchHistory(this.hass, ids, w.start, Date.now(), true);
  }

  private moreInfo(entityId?: string) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  protected render() {
    if (!this.config || !this.hass) return nothing;
    const c = this.config;
    const lang = this.language();
    const anchor = this.st(c.entity);
    // An unavailable entity keeps no real attributes.
    const a = anchor && anchor.state !== "unavailable" ? anchor.attributes : {};
    const tempId = this.ent("temperature");
    const unit = (this.st(tempId)?.attributes.unit_of_measurement as string | undefined) ?? "°F";
    const currency = (this.st(this.ent("firing_cost"))?.attributes.unit_of_measurement as string | undefined) ?? this.hass.config?.currency ?? "USD";
    const liveTemp = this.num(tempId);
    const liveStep = this.val(this.ent("step"));
    const interrupted = a.interrupted === true;
    // While contact is lost the live values are unknown: show the last ones from history.
    const lastTemp = liveTemp ?? (interrupted ? Number(lastValue(this.rows[tempId ?? ""] ?? [])) : undefined);
    const temperature = lastTemp !== undefined && Number.isFinite(lastTemp) ? lastTemp : undefined;
    const step = liveStep ?? (interrupted ? lastValue(this.rows[this.ent("step") ?? ""] ?? []) : undefined);
    const lastUpload = Date.parse(a.last_upload ?? this.val(this.ent("last_upload")) ?? "");
    const program = this.st(this.ent("program"));
    const steps = parseSteps(program?.attributes.steps);
    const s = kilnStatus({
      status: anchor?.state,
      interrupted,
      error: typeof a.error === "string" ? a.error : undefined,
      problem: this.on(this.ent("problem")),
      firing: this.on(this.ent("firing")),
      temperature,
      step,
      left: this.num(this.ent("time_remaining")),
      ended: this.time("firing_ended"),
      firingMinutes: this.num(this.ent("firing_time")),
      cost: this.num(this.ent("firing_cost")),
      program: this.val(this.ent("program")),
      lastUpload: Number.isFinite(lastUpload) ? lastUpload : undefined,
      unit,
      currency,
      now: this.now,
      lang,
    });
    const title = c.title ?? "Kiln";
    const quiet = s.state === "off" || s.state === "unavailable";
    const firings = this.num(this.ent("firings"));
    const chart = this.renderChart(s.state, temperature, step, steps, unit, lang);

    return html`<ha-card>
      <button class="hit" aria-label="${title}: ${s.headline}" @click=${() => this.moreInfo(c.entity)}></button>
      <div class="body">
        <div class="title">
          <span class="ico ${ICON_CLASS[s.tone]}"><ha-icon icon=${ICON[s.state]}></ha-icon></span>
          <div class="who">
            <span class="name">${title}</span>
            <span class="head num ${s.tone}">${s.headline}</span>
          </div>
        </div>
        ${quiet ? nothing : this.renderNow(s.state, temperature, step, steps, unit, lang)}
        ${chart}
        ${this.renderFacts(s.state, currency, lang, unit, chart === nothing)}
        ${!quiet && steps.length ? this.renderProgram(s.state, step, steps, unit, lang) : nothing}
        ${firings !== undefined || Number.isFinite(lastUpload)
          ? html`<div class="foot num">
              <span>${firings !== undefined ? `Firing #${new Intl.NumberFormat(lang).format(firings)}` : ""}</span>
              <span>${Number.isFinite(lastUpload) ? `Updated ${ago(lastUpload, this.now)}` : ""}</span>
            </div>`
          : nothing}
      </div>
    </ha-card>`;
  }

  private renderNow(st: KilnState, temperature: number | undefined, step: string | undefined, steps: ReturnType<typeof parseSteps>, unit: string, lang?: string) {
    if (temperature === undefined) return nothing;
    const lost = st === "lost";
    const setPoint = this.num(this.ent("set_point"));
    const target = st === "firing" || lost ? stepTarget(steps, step) : undefined;
    const t = (v: number) => formatTemp(v, unit, lang);
    return html`<div class="now">
      <div class="big ${lost ? "was" : ""}" aria-label="${lost ? "Last reading" : "Temperature"} ${t(temperature)}">
        ${new Intl.NumberFormat(lang).format(Math.round(temperature))}<small>${unit}${lost ? " last" : ""}</small>
      </div>
      ${setPoint !== undefined || target !== undefined
        ? html`<div class="sub num">
            ${setPoint !== undefined && !lost ? html`<span>Set point <b>${t(setPoint)}</b></span>` : nothing}
            ${target !== undefined ? html`<span>Step to <b>${t(target)}</b></span>` : nothing}
          </div>`
        : nothing}
    </div>`;
  }

  private renderChart(st: KilnState, temperature: number | undefined, step: string | undefined, steps: ReturnType<typeof parseSteps>, unit: string, lang?: string) {
    const w = this.window();
    if (!w || st === "unavailable") return nothing;
    const tempId = this.ent("temperature") ?? "";
    const actual: ValuePoint[] = (this.rows[tempId] ?? [])
      .map((r) => ({ t: Math.max(r.t, w.start), v: Number(r.s) }))
      .filter((p) => Number.isFinite(p.v));
    const live = this.num(tempId);
    if (live !== undefined && (!actual.length || actual[actual.length - 1].t < this.now)) actual.push({ t: this.now, v: live });
    const startTemp = actual[0]?.v ?? temperature;
    // During a firing, the rest of the program from the live reading, to the controller's end time.
    // The program from the start ends too early when the kiln is slower than its program.
    const remaining = st === "firing" && live !== undefined ? remainingProfile(steps, step, live, this.now, this.time("estimated_end")) : [];
    const profile = remaining.length
      ? remaining
      : startTemp !== undefined && steps.length ? programProfile(steps, startTemp, w.start) : [];
    const end = profile.length ? profile[profile.length - 1].t : w.start;
    const lastT = actual.length ? actual[actual.length - 1].t : w.start;
    const t1 = Math.max(w.active ? this.now : lastT, end, w.start + HOUR);
    const label = st === "firing" || st === "lost" ? "This firing" : "Last firing";
    if (actual.length < 2 && profile.length < 2) {
      return html`<section><h3>${label}</h3><div class="empty">No temperature history yet</div></section>`;
    }
    const vs = [...actual.map((p) => p.v), ...profile.map((p) => p.v)];
    const lo = Math.min(...vs);
    const hi = Math.max(...vs);
    const pad = (hi - lo) * 0.08 || 10;
    const box = { w: W, h: H, t0: w.start, t1, v0: Math.max(0, lo - pad), v1: hi + pad };
    const x = (t: number) => ((t - w.start) / (t1 - w.start)) * W;
    const y = (v: number) => H - ((v - box.v0) / (box.v1 - box.v0)) * H;
    const d = linePath(actual, box);
    const first = actual[0];
    const last = actual[actual.length - 1];
    const markAt = w.active ? this.now : undefined;
    const dot = w.active && last ? last : undefined;
    const peak = hi;
    return html`<section>
      <h3>${label}<span class="key"><i></i>actual <i class="dash"></i>program</span></h3>
      <div class="plot">
        <svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" style="height:${H}px"
          aria-label="${label}: temperature since ${when(w.start, this.now, lang)}, up to ${formatTemp(peak, unit, lang)}, against the program">
          ${d ? svg`<path class="area" d="${d}L${x(last.t).toFixed(1)},${H}L${x(first.t).toFixed(1)},${H}Z"></path>` : nothing}
          ${profile.length > 1 ? svg`<path class="target" d=${linePath(profile, box)}></path>` : nothing}
          ${d ? svg`<path class="line" d=${d}></path>` : nothing}
          ${markAt !== undefined ? svg`<line class="mark" x1=${x(markAt)} x2=${x(markAt)} y1="0" y2=${H}></line>` : nothing}
        </svg>
        ${dot ? html`<i class="dot ${st === "lost" ? "warn" : ""}" style="left:${(x(dot.t) / W) * 100}%;top:${y(dot.v)}px"></i>` : nothing}
      </div>
      <div class="axis num">
        <span>${when(w.start, this.now, lang)}</span>
        <span>${when(t1, this.now, lang)}</span>
      </div>
    </section>`;
  }

  /** `titled`: say "Last firing" above them (the chart says it when it is shown). */
  private renderFacts(st: KilnState, currency: string, lang: string | undefined, unit: string, titled: boolean) {
    if (st === "unavailable") return nothing;
    const facts: [string, string][] = [];
    const add = (k: string, v: string | undefined) => v !== undefined && facts.push([k, v]);
    const mins = (key: Key) => {
      const v = this.num(this.ent(key));
      return v !== undefined ? minutesText(v) : undefined;
    };
    const cost = this.num(this.ent("firing_cost"));
    const peak = this.num(this.ent("peak_temperature"));
    const live = st === "firing" || st === "lost";
    if (live) {
      add("Firing for", mins("firing_time"));
      const left = this.num(this.ent("time_remaining"));
      add("Time left (est.)", left !== undefined ? `~${minutesText(left)}` : undefined);
      const end = this.time("estimated_end");
      add("Ends about", end !== undefined ? when(end, this.now, lang) : undefined);
      add("Cost so far", cost !== undefined ? formatCost(cost, currency, lang) : undefined);
      add("Peak", peak !== undefined ? formatTemp(peak, unit, lang) : undefined);
      const watts = this.num(this.config?.power);
      if (watts !== undefined && st === "firing") {
        add("Power", watts >= 1000
          ? `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(watts / 1000)} kW`
          : `${new Intl.NumberFormat(lang).format(Math.round(watts))} W`);
      }
    } else {
      const ended = this.time("firing_ended");
      if (st === "off" || st === "cooling" || st === "idle" || st === "error") {
        add("Ended", ended !== undefined ? when(ended, this.now, lang) : undefined);
        add("Took", mins("firing_time"));
        add("Cost", cost !== undefined ? formatCost(cost, currency, lang) : undefined);
        add("Peak", peak !== undefined ? formatTemp(peak, unit, lang) : undefined);
      }
    }
    if (!facts.length) return nothing;
    const grid = html`<div class="facts">
      ${facts.map(([k, v]) => html`<div class="fact"><span class="k">${k}</span><span class="v num">${v}</span></div>`)}
    </div>`;
    return titled && !live ? html`<section><h3>Last firing</h3>${grid}</section>` : grid;
  }

  private renderProgram(st: KilnState, step: string | undefined, steps: ReturnType<typeof parseSteps>, unit: string, lang?: string) {
    const program = this.st(this.ent("program"));
    const name = this.val(this.ent("program"));
    const cone = program?.attributes.cone;
    // "Cone 5 Medium" already names the cone.
    const coneText = cone !== undefined && cone !== null && cone !== "" ? `Cone ${cone}` : undefined;
    const hint = [name, coneText && !name?.includes(coneText) ? coneText : undefined].filter(Boolean).join(" · ");
    const cur = st === "firing" || st === "lost" ? parseStep(step) : undefined;
    const fmt = new Intl.NumberFormat(lang);
    const table = html`<table class="num">
      <thead><tr><th>Step</th><th>Rate</th><th>To</th><th>Hold</th></tr></thead>
      <tbody>
        ${steps.map((p, i) => html`<tr class=${cur?.n === i + 1 ? "cur" : ""} aria-current=${cur?.n === i + 1 ? "step" : "false"}>
          <td>${i + 1}${cur?.n === i + 1 ? html` · ${cur.phase}` : nothing}</td>
          <td>${p.rate >= FULL_SPEED ? "Full" : `${fmt.format(p.rate)}${unit}/h`}</td>
          <td>${formatTemp(p.temperature, unit, lang)}</td>
          <td>${p.hold_minutes ? minutesText(p.hold_minutes) : "—"}</td>
        </tr>`)}
      </tbody>
    </table>`;
    return html`<section>
      <h3>Program${hint ? html`<span class="hint">${hint}</span>` : nothing}</h3>
      ${fold(this.open, "kiln-steps", table)}
      ${foldButton(this.open, "kiln-steps", () => (this.open = !this.open), [`Show ${steps.length} steps`, "Hide steps"])}
    </section>`;
  }
}
