import { css, html, nothing, type TemplateResult } from "lit";
import { qualityLevel } from "../lib/air";
import { BaseCard } from "../lib/base-card";
import { filterStatus } from "../lib/fridge";
import { purifiersHeadline, purifierView, rowCall, rowChoices, type PurifierSummary } from "../lib/purifier";
import { homeStyles } from "./home-styles";

export interface PurifierRowConfig {
  /** The purifier's fan entity. */
  entity: string;
  name?: string;
  /** Filter life left, in percent. */
  filter?: string;
  /** Its air quality level: 1–4 or Good/Fair/Poor/Very poor. Shown only while it runs. */
  air_quality?: string;
  /** Names for the speeds, slowest first, for example ["Sleep", "Low", "High"]. */
  speed_names?: string[];
}

export interface PurifiersCardConfig {
  type: string;
  title?: string;
  purifiers: PurifierRowConfig[];
}

/** This many buttons, Off included, fit beside the name; a purifier with more gets a line of its own for them. */
const INLINE_CHOICES = 4;
const ICON_CLASS = { air: "air", idle: "", warn: "warn", error: "bad" } as const;

/**
 * Every air purifier on one card, laid out like the climate card's fans: what needs you (or how many
 * run), then a row each with its filter life, its air while it runs, and Off, its modes and speeds.
 */
export class BrinstarPurifiersCard extends BaseCard<PurifiersCardConfig> {
  static styles = [
    homeStyles,
    css`
      .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .who .name { font-size: 1rem; font-weight: 600; }
      .head { font-size: 0.88rem; font-weight: 600; color: var(--bp-muted); overflow-wrap: anywhere; }
      /* Tone text is mixed toward the text colour so it stays readable in light themes. */
      .head.air { color: color-mix(in srgb, var(--bp-active) 60%, var(--bp-text)); }
      .head.warn, .sub-line .warn { color: color-mix(in srgb, var(--bp-amber) 70%, var(--bp-text)); font-weight: 600; }
      .head.error, .sub-line .error { color: var(--bp-error); font-weight: 600; }
      .ico.warn { background: color-mix(in srgb, var(--bp-amber) 16%, transparent); color: var(--bp-amber); }

      .rows { display: flex; flex-direction: column; border-top: 1px solid var(--bp-line); margin-bottom: -8px; }
      .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 0; }
      .row + .row { border-top: 1px solid var(--bp-line); }
      .row .ico { width: 36px; height: 36px; --mdc-icon-size: 20px; }
      .txt {
        flex: 1; min-width: 0; min-height: 44px; display: flex; flex-direction: column; justify-content: center; gap: 3px;
        padding: 0; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer;
      }
      .txt:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: 2px; }
      .txt b { font-size: 0.92rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
      .sub-line { font-size: 0.78rem; font-weight: 500; color: var(--bp-muted); }
      .txt .meter { width: 100%; max-width: 120px; height: 4px; margin-top: 2px; border-radius: 2px;
        background: color-mix(in srgb, var(--bp-text) 14%, transparent); }

      .seg { flex: none; display: flex; align-items: center; gap: 2px; padding: 2px; border-radius: 22px; background: var(--bp-well); }
      .wide .seg { flex: 1 0 100%; box-sizing: border-box; }
      .seg button {
        flex: 1; min-width: 40px; min-height: 40px; padding: 0 6px; border: 0; border-radius: 20px; background: none;
        color: var(--bp-muted); font: inherit; font-size: 0.8rem; font-weight: 600; cursor: pointer;
        transition: background 0.2s ease, color 0.2s ease;
      }
      .wide .seg button { min-width: 0; padding: 0 2px; }
      .seg button:hover:not(.on):not(:disabled) { color: var(--bp-text); }
      .seg button.on { background: var(--bp-card); color: var(--bp-text); box-shadow: 0 1px 4px rgb(0 0 0 / 0.22); }
      .seg button.on.run { background: color-mix(in srgb, var(--bp-active) 20%, var(--bp-card)); color: color-mix(in srgb, var(--bp-active) 55%, var(--bp-text)); }
      .seg button:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: 1px; }
      .seg button:disabled { opacity: 0.45; cursor: default; }
    `,
  ];

  static getStubConfig() {
    return { purifiers: [{ entity: "fan.air_purifier" }] };
  }

  setConfig(config: PurifiersCardConfig) {
    if (!Array.isArray(config?.purifiers) || !config.purifiers.length || config.purifiers.some((p) => !p?.entity))
      throw new Error("Set `purifiers`: a list with each purifier's fan `entity`");
    if (config.purifiers.some((p) => p.speed_names !== undefined && (!Array.isArray(p.speed_names) || p.speed_names.some((n) => typeof n !== "string"))))
      throw new Error("`speed_names` must be a list of names, slowest speed first");
    this.config = config;
  }

  getCardSize() {
    return 1 + 2 * (this.config?.purifiers.length ?? 1);
  }

  getGridOptions() {
    return { columns: 12, min_columns: 12, rows: "auto" };
  }

  protected watched() {
    return (this.config?.purifiers ?? []).flatMap((p) => [p.entity, p.filter, p.air_quality]);
  }

  private moreInfo(entityId: string) {
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  private read(p: PurifierRowConfig) {
    const e = this.st(p.entity);
    const a = e?.attributes ?? {};
    const v = purifierView(e?.state, a);
    // The level only means something while the purifier runs; off, it holds a stale "Good".
    const air = v.status === "on" ? qualityLevel(this.val(p.air_quality)) : undefined;
    const name = p.name ?? (a.friendly_name as string | undefined) ?? p.entity;
    return { p, a, v, air, name, filter: this.num(p.filter) };
  }

  private row({ p, a, v, air, name, filter }: ReturnType<BrinstarPurifiersCard["read"]>): TemplateResult {
    const offline = v.status === "offline";
    const on = v.status === "on";
    const choices = rowChoices(v, a, p.speed_names);
    const f = filter === undefined ? undefined : filterStatus(filter);
    const life = !p.filter ? undefined : f ? (f.pct === 0 ? "Replace filter" : `Filter ${f.pct}%`) : "No filter reading";
    const parts = [
      offline ? html`<span class="error">Offline</span>` : undefined,
      air ? html`<span class=${air.tone === "ok" ? "" : air.tone}>Air ${air.label.toLowerCase()}</span>` : undefined,
      life && !(offline && !f) ? html`<span class="num ${f?.tone === "warn" ? "warn" : ""}">${life}</span>` : undefined,
    ].filter((x) => x !== undefined);
    return html`<div class="row ${choices.length > INLINE_CHOICES ? "wide" : ""}">
      <span class="ico ${offline ? "bad" : on ? "air" : ""}"><ha-icon icon=${on ? "mdi:air-purifier" : "mdi:air-purifier-off"}></ha-icon></span>
      <button class="txt" aria-label="${name} details" @click=${() => this.moreInfo(p.entity)}>
        <b>${name}</b>
        ${parts.length ? html`<span class="sub-line">${parts.map((x, i) => html`${i ? " · " : ""}${x}`)}</span>` : nothing}
        ${f?.pct !== undefined
          ? html`<span class="meter ${f.tone === "warn" ? "warn" : ""}" role="progressbar" aria-label="${name} filter life"
              aria-valuenow=${f.pct} aria-valuemin="0" aria-valuemax="100"><i style="width:${f.pct}%"></i></span>`
          : nothing}
      </button>
      <div class="seg" role="group" aria-label="${name} speed">
        ${choices.map(
          (ch) => html`<button class=${ch.on ? (ch.key === "off" ? "on" : "on run") : ""} aria-pressed=${ch.on ? "true" : "false"} ?disabled=${offline}
            @click=${() => {
              const call = rowCall(ch.key, v, a);
              if (call) this.call("fan", call.service, { entity_id: p.entity, ...call.data });
            }}>${ch.label}</button>`,
        )}
      </div>
    </div>`;
  }

  protected render() {
    if (!this.config || !this.hass) return nothing;
    const rows = this.config.purifiers.map((p) => this.read(p));
    const head = purifiersHeadline(
      rows.map(({ name, v, air, filter }): PurifierSummary => ({ name, status: v.status, air: air?.level, filter })),
    );
    return html`<ha-card>
      <div class="body">
        <div class="title">
          <span class="ico ${ICON_CLASS[head.tone]}"><ha-icon icon="mdi:air-purifier"></ha-icon></span>
          <div class="who">
            <span class="name">${this.config.title ?? "Air purifiers"}</span>
            <span class="head ${head.tone}">${head.text}</span>
          </div>
        </div>
        <div class="rows">${rows.map((r) => this.row(r))}</div>
      </div>
    </ha-card>`;
  }
}
