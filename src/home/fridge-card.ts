import { css, html, nothing, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { BaseCard } from "../lib/base-card";
import { doorStatus, filterStatus, fridgeHeadline, usedSince, type FilterStatus, type FridgeTone } from "../lib/fridge";
import { fetchHistory, type StatePoint } from "../lib/history";
import { homeStyles } from "./home-styles";

export interface FridgeCardConfig {
  type: string;
  title?: string;
  /** On while any door is open. */
  door: string;
  /** Set temperatures (LG reports what they're set to, not a reading). */
  fridge?: string;
  freezer?: string;
  ice_plus?: string;
  /** A running counter of water dispensed; the card shows how much it went up today. */
  water?: string;
  /** Filter life left, in percent. */
  water_filter?: string;
  air_filter?: string;
  /** Watts, e.g. from the fridge's plug. */
  power?: string;
  /** On when the fridge has no power. */
  problem?: string;
}

const TICK_MS = 30_000;
const ICON_CLASS: Record<FridgeTone, string> = { error: "bad", warn: "due", idle: "" };

/**
 * A fridge at a glance: the door (and for how long it's been open), no power, filter life, the
 * set temperatures, Ice Plus and water used today. It only shows; tapping a part opens its entity.
 */
export class BrinstarFridgeCard extends BaseCard<FridgeCardConfig> {
  @state() private now = Date.now();
  @state() private waterRows: StatePoint[] = [];
  private ticker?: number;

  static styles = [
    homeStyles,
    css`
      button.hit { border: 0; padding: 0; background: none; font: inherit; color: inherit; }
      .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .who .name { font-size: 1rem; font-weight: 600; }
      .head { font-size: 0.88rem; font-weight: 600; color: var(--bp-muted); overflow-wrap: anywhere; }
      /* Tone text is mixed toward the text colour so it stays readable in light themes. */
      .head.warn { color: color-mix(in srgb, var(--bp-amber) 70%, var(--bp-text)); }
      .head.error { color: var(--bp-error); }
      .ico.due { background: color-mix(in srgb, var(--bp-amber) 16%, transparent); color: color-mix(in srgb, var(--bp-amber) 80%, var(--bp-text)); }

      .main { display: flex; flex-direction: column; gap: 14px; }
      @container (min-width: 640px) {
        .main { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; align-items: start; }
        .main section { border-top: 0; padding-top: 0; }
      }

      /* The two compartments share one well, like the fridge's own panel. */
      .panel { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border-radius: 16px; background: var(--bp-well); }
      .half {
        display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 12px 14px; border: 0; border-radius: 16px;
        background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background 0.15s ease;
      }
      /* The theme's line colour vanishes on the well in dark mode, so the divider is mixed from the text. */
      .half + .half { border-radius: 0 16px 16px 0; box-shadow: inset 1px 0 color-mix(in srgb, var(--bp-text) 12%, transparent); }
      .half:first-child { border-radius: 16px 0 0 16px; }
      .half:hover { background: color-mix(in srgb, var(--bp-text) 4%, transparent); }
      .half:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: -2px; }
      .lbl { font-size: 0.8rem; font-weight: 600; color: var(--bp-muted); }
      .temp { font-size: 1.75rem; font-weight: 300; line-height: 1.1; letter-spacing: -0.02em; }
      .temp small { margin-left: 4px; font-size: 0.8rem; font-weight: 500; letter-spacing: 0; color: var(--bp-muted); }
      .aux { display: inline-flex; align-items: center; gap: 4px; min-width: 0; font-size: 0.8rem; font-weight: 500; color: var(--bp-muted); --mdc-icon-size: 16px; }
      .aux.cool { color: color-mix(in srgb, var(--bp-active) 55%, var(--bp-text)); }

      .filters { display: flex; flex-direction: column; gap: 4px; }
      .filter {
        display: flex; flex-direction: column; justify-content: center; gap: 6px; min-height: 44px; padding: 4px 0;
        border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer;
      }
      .filter:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: 2px; }
      .filter .row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; font-size: 0.88rem; font-weight: 500; }
      .filter .left { color: var(--bp-muted); }
      .filter .left.warn { color: color-mix(in srgb, var(--bp-amber) 70%, var(--bp-text)); font-weight: 600; }
      @media (prefers-reduced-motion: reduce) { .half { transition: none; } }
    `,
  ];

  static getStubConfig() {
    return { door: "binary_sensor.fridge_door" };
  }

  setConfig(config: FridgeCardConfig) {
    if (!config?.door) throw new Error("Set `door`: the fridge's door sensor");
    this.config = config;
  }

  getCardSize() {
    return 4;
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

  protected watched() {
    const c = this.config;
    return c ? [c.door, c.fridge, c.freezer, c.ice_plus, c.water, c.water_filter, c.air_filter, c.power, c.problem] : [];
  }

  /** A new water reading, or a new day, fetches today's water history again. */
  protected historyKey() {
    const id = this.config?.water;
    return id ? `${this.st(id)?.state ?? ""}|${new Date(this.now).toDateString()}` : "";
  }

  protected async loadHistory() {
    const id = this.config?.water;
    if (!this.hass || !id) return;
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const rows = await fetchHistory(this.hass, [id], midnight.getTime(), Date.now(), true);
    this.waterRows = rows[id] ?? [];
  }

  private waterToday(): number | undefined {
    const live = this.num(this.config?.water);
    if (live === undefined) return undefined;
    const values = this.waterRows.map((r) => Number(r.s)).filter(Number.isFinite);
    return usedSince([...values, live]);
  }

  private moreInfo(entityId?: string) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  protected render() {
    if (!this.config || !this.hass) return nothing;
    const c = this.config;
    const title = c.title ?? "Fridge";
    const open = this.val(c.door);
    const since = Date.parse(this.st(c.door)?.last_changed ?? "");
    const door = doorStatus({ open: open === undefined ? undefined : open === "on", since: Number.isFinite(since) ? since : undefined }, this.now);
    const noPower = this.on(c.problem);
    const water = filterStatus(this.num(c.water_filter));
    const air = filterStatus(this.num(c.air_filter));
    const head = fridgeHeadline({ noPower, door, water, air });
    const icon = noPower ? "mdi:fridge-off-outline" : door.open && door.tone !== "idle" ? "mdi:fridge-alert-outline" : "mdi:fridge-outline";
    const lang = this.language();
    const watts = this.num(c.power);
    const filters = [
      { name: "Water", id: c.water_filter, s: water },
      { name: "Fresh air", id: c.air_filter, s: air },
    ].filter((f) => f.id);

    return html`<ha-card>
      <button class="hit" aria-label="${title}: ${head.text}" @click=${() => this.moreInfo(c.door)}></button>
      <div class="body">
        <div class="title">
          <span class="ico ${ICON_CLASS[head.tone]}"><ha-icon icon=${icon}></ha-icon></span>
          <div class="who">
            <span class="name">${title}</span>
            <span class="head num ${head.tone}">${head.text}</span>
          </div>
          ${watts !== undefined && !noPower
            ? html`<span class="aside num"><b>${new Intl.NumberFormat(lang).format(Math.round(watts))}</b> W</span>`
            : nothing}
        </div>
        <div class="main">
          ${c.fridge || c.freezer
            ? html`<div class="panel">
                ${this.half("Fridge", c.fridge, this.waterLine(lang))}
                ${this.half("Freezer", c.freezer, this.icePlus())}
              </div>`
            : nothing}
          ${filters.length
            ? html`<section>
                <h3>Filters</h3>
                <div class="filters">${filters.map((f) => this.filterRow(f.name, f.id!, f.s))}</div>
              </section>`
            : nothing}
        </div>
      </div>
    </ha-card>`;
  }

  /** One compartment: its set temperature, and one more fact under it. */
  private half(name: string, id: string | undefined, aux?: { text: string; html: TemplateResult }): TemplateResult {
    const t = this.num(id);
    const value = t === undefined ? "—" : `${Math.round(t)}°`;
    const label = `${name} set to ${t === undefined ? "unknown" : `${Math.round(t)} degrees`}${aux ? `, ${aux.text}` : ""}`;
    return html`<button class="half" aria-label=${label} @click=${() => this.moreInfo(id)}>
      <span class="lbl">${name}</span>
      <span class="temp num">${value}${t === undefined ? nothing : html`<small>set</small>`}</span>
      ${aux?.html ?? nothing}
    </button>`;
  }

  private waterLine(lang?: string): { text: string; html: TemplateResult } | undefined {
    const used = this.waterToday();
    if (used === undefined) return undefined;
    const unit = (this.st(this.config?.water)?.attributes.unit_of_measurement as string | undefined) ?? "";
    const amount = used > 0 && used < 0.05 ? "<0.1" : new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(used);
    const text = `${amount}${unit ? ` ${unit}` : ""} of water today`;
    return { text, html: html`<span class="aux num"><ha-icon icon="mdi:water-outline"></ha-icon>${amount}${unit ? ` ${unit}` : ""} today</span>` };
  }

  private icePlus(): { text: string; html: TemplateResult } | undefined {
    const id = this.config?.ice_plus;
    const s = this.val(id);
    if (!id || s === undefined) return undefined;
    const on = s === "on";
    const text = `Ice Plus ${on ? "on" : "off"}`;
    return { text, html: html`<span class="aux ${on ? "cool" : ""}"><ha-icon icon="mdi:snowflake"></ha-icon>${text}</span>` };
  }

  private filterRow(name: string, id: string, s: FilterStatus): TemplateResult {
    const warn = s.tone === "warn";
    return html`<button class="filter" aria-label="${name} filter: ${s.label}" @click=${() => this.moreInfo(id)}>
      <span class="row"><span>${name}</span><span class="left num ${warn ? "warn" : ""}">${s.label}</span></span>
      ${s.pct !== undefined
        ? html`<div class="meter ${warn ? "warn" : ""}" role="progressbar" aria-label="${name} filter life"
            aria-valuenow=${s.pct} aria-valuemin="0" aria-valuemax="100"><i style="width:${s.pct}%"></i></div>`
        : nothing}
    </button>`;
  }
}
