import { css, html, nothing } from "lit";
import { qualityLevel } from "../lib/air";
import { BaseCard } from "../lib/base-card";
import { filterStatus } from "../lib/fridge";
import {
  choiceCall,
  plasmaCall,
  plasmaSwitchService,
  powerCall,
  purifierChoices,
  purifierHeadline,
  purifierSpeeds,
  purifierView,
  type FanCall,
  type PurifierTone,
} from "../lib/purifier";
import { homeStyles } from "./home-styles";

export interface PurifierCardConfig {
  type: string;
  /** The purifier's fan entity. */
  entity: string;
  name?: string;
  /** Its air quality level: 1–4 (Good, Fair, Poor, Very poor) or those words. Shown only while it runs. */
  air_quality?: string;
  /** Filter life left, in percent. */
  filter?: string;
  /** Names for the speeds, slowest first, for example ["Sleep", "Low", "High"]. */
  speed_names?: string[];
  /** PlasmaWave's own switch (a Winix on ESPHome). Without it, PlasmaWave comes from the presets. */
  plasmawave?: string;
}

const ICON_CLASS: Record<PurifierTone, string> = { air: "air", idle: "", error: "bad" };
const LEVELS = [1, 2, 3, 4];

/**
 * One air purifier: the icon is its power switch, then what it's doing, the room's air while it
 * runs, Auto, Sleep and each speed as one row, PlasmaWave, and the filter. The rest of the card
 * opens the purifier's own dialog.
 */
export class BrinstarPurifierCard extends BaseCard<PurifierCardConfig> {
  static styles = [
    homeStyles,
    css`
      button.hit { border: 0; padding: 0; background: none; font: inherit; color: inherit; }
      .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .who .name { font-size: 1rem; font-weight: 600; }
      .head { font-size: 0.88rem; font-weight: 600; color: var(--bp-muted); overflow-wrap: anywhere; }
      /* Tone text is mixed toward the text colour so it stays readable in light themes. */
      .head.air { color: color-mix(in srgb, var(--bp-active) 60%, var(--bp-text)); }
      .head.error { color: var(--bp-error); }

      /* The air: its word, and where that sits on the purifier's four steps. */
      .air-now { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; font-size: 0.85rem; font-weight: 600; color: var(--bp-muted); }
      .air-now.warn { color: color-mix(in srgb, var(--bp-amber) 70%, var(--bp-text)); }
      .air-now.error { color: var(--bp-error); }
      .steps { display: flex; gap: 3px; }
      /* Unlit steps are mixed from the text: the well colour disappears on a light card. */
      .steps i { width: 12px; height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--bp-text) 14%, transparent); }
      .steps i.lit { background: currentColor; }

      .seg { display: flex; align-items: center; gap: 2px; padding: 2px; border-radius: 22px; background: var(--bp-well); }
      .seg button {
        flex: 1; min-width: 0; min-height: 40px; padding: 0 4px; border: 0; border-radius: 20px; background: none;
        color: var(--bp-muted); font: inherit; font-size: 0.8rem; font-weight: 600; cursor: pointer;
        transition: background 0.2s ease, color 0.2s ease;
      }
      .seg button:hover:not(.on):not(:disabled) { color: var(--bp-text); }
      .seg button.on {
        background: color-mix(in srgb, var(--bp-active) 20%, var(--bp-card)); color: color-mix(in srgb, var(--bp-active) 55%, var(--bp-text));
        box-shadow: 0 1px 4px rgb(0 0 0 / 0.22);
      }
      .seg button:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: 1px; }
      .seg button:disabled { opacity: 0.45; cursor: default; }
      /* Auto and Sleep let the purifier choose; the rest are fixed speeds. */
      .seg .gap { flex: none; width: 1px; height: 20px; margin: 0 2px; background: color-mix(in srgb, var(--bp-text) 14%, transparent); }

      .pill {
        align-self: flex-start; display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 14px 0 10px;
        border-radius: 20px; border: 1px solid var(--bp-line); background: none; color: var(--bp-muted);
        font: inherit; font-size: 0.85rem; font-weight: 600; cursor: pointer; --mdc-icon-size: 18px;
        transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease;
      }
      .pill:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: 2px; }
      .pill.on {
        color: color-mix(in srgb, var(--bp-active) 55%, var(--bp-text)); border-color: color-mix(in srgb, var(--bp-active) 50%, var(--bp-line));
        background: color-mix(in srgb, var(--bp-active) 12%, transparent);
      }

      .filter {
        display: flex; flex-direction: column; justify-content: center; gap: 6px; min-height: 44px; padding: 4px 0;
        border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer;
      }
      .filter:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: 2px; }
      .filter .row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; font-size: 0.88rem; font-weight: 500; }
      .filter .row > span:first-child { color: var(--bp-muted); font-weight: 600; }
      .filter .left.warn { color: color-mix(in srgb, var(--bp-amber) 70%, var(--bp-text)); font-weight: 600; }
    `,
  ];

  static getStubConfig() {
    return { entity: "fan.air_purifier" };
  }

  setConfig(config: PurifierCardConfig) {
    if (!config?.entity) throw new Error("Set `entity`: the purifier's fan entity");
    if (config.speed_names !== undefined && (!Array.isArray(config.speed_names) || config.speed_names.some((n) => typeof n !== "string")))
      throw new Error("`speed_names` must be a list of names, slowest speed first");
    if (config.plasmawave !== undefined && (typeof config.plasmawave !== "string" || !config.plasmawave.includes(".")))
      throw new Error("`plasmawave` must be the PlasmaWave switch's entity ID");
    this.config = config;
  }

  getCardSize() {
    return 3;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: "auto" };
  }

  protected watched() {
    const c = this.config;
    return c ? [c.entity, c.air_quality, c.filter, c.plasmawave] : [];
  }

  private moreInfo(entityId?: string) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  private send(call: FanCall | undefined) {
    if (call) this.call("fan", call.service, { entity_id: this.config!.entity, ...call.data });
  }


  protected render() {
    if (!this.config || !this.hass) return nothing;
    const c = this.config;
    const e = this.st(c.entity);
    const a = e?.attributes ?? {};
    // With a PlasmaWave switch, an entity HA doesn't have reads as offline.
    const plasmaSwitch = c.plasmawave ? (this.st(c.plasmawave)?.state ?? "unavailable") : undefined;
    const v = purifierView(e?.state, a, plasmaSwitch);
    const name = c.name ?? (a.friendly_name as string | undefined) ?? "Air purifier";
    const head = purifierHeadline(v, purifierSpeeds(a.percentage_step, c.speed_names));
    const on = v.status === "on";
    const offline = v.status === "offline";
    // The level only means something while the purifier runs; off, it holds a stale "Good".
    const air = on ? qualityLevel(this.val(c.air_quality)) : undefined;
    const choices = purifierChoices(v, a, c.speed_names);
    const modes = choices.filter((ch) => !ch.key.startsWith("speed-"));
    const speeds = choices.filter((ch) => ch.key.startsWith("speed-"));
    const plasmaSvc = c.plasmawave ? plasmaSwitchService(v) : undefined;
    const plasmaFan = c.plasmawave ? undefined : plasmaCall(v, a);
    const flipPlasma = plasmaSvc
      ? () => this.call("switch", plasmaSvc, { entity_id: c.plasmawave })
      : plasmaFan
        ? () => this.send(plasmaFan)
        : undefined;
    // A filter with no reading (e.g. the purifier is offline) is left out rather than shown empty.
    const filter = this.num(c.filter) !== undefined ? filterStatus(this.num(c.filter)) : undefined;
    const icon = on ? "mdi:air-purifier" : "mdi:air-purifier-off";

    return html`<ha-card>
      <button class="hit" aria-label="${name}: ${head.text}" @click=${() => this.moreInfo(c.entity)}></button>
      <div class="body">
        <div class="title">
          <button class="ico ${ICON_CLASS[head.tone]}" aria-label="Turn ${name} ${on ? "off" : "on"}" aria-pressed=${on ? "true" : "false"}
            ?disabled=${offline} @click=${() => this.send(powerCall(v, a))}>
            <ha-icon icon=${icon}></ha-icon>
          </button>
          <div class="who">
            <span class="name">${name}</span>
            <span class="head ${head.tone}">${head.text}</span>
          </div>
          ${air
            ? html`<div class="air-now ${air.tone === "ok" ? "" : air.tone}" role="img" aria-label="Air ${air.label.toLowerCase()}, ${air.level} of 4">
                <span>Air ${air.label.toLowerCase()}</span>
                <span class="steps" aria-hidden="true">${LEVELS.map((l) => html`<i class=${l <= air.level ? "lit" : ""}></i>`)}</span>
              </div>`
            : nothing}
        </div>
        ${choices.length
          ? html`<div class="seg" role="group" aria-label="${name} mode and speed">
              ${modes.map((ch) => this.choice(ch, v, a, offline))}
              ${modes.length && speeds.length ? html`<i class="gap" aria-hidden="true"></i>` : nothing}
              ${speeds.map((ch) => this.choice(ch, v, a, offline))}
            </div>`
          : nothing}
        ${flipPlasma
          ? html`<button class="pill ${v.plasma ? "on" : ""}" aria-pressed=${v.plasma ? "true" : "false"} @click=${flipPlasma}>
              <ha-icon icon="mdi:shimmer"></ha-icon>PlasmaWave
            </button>`
          : nothing}
        ${filter
          ? html`<section>
              <button class="filter" aria-label="Filter: ${filter.label}" @click=${() => this.moreInfo(c.filter)}>
                <span class="row"><span>Filter</span><span class="left num ${filter.tone === "warn" ? "warn" : ""}">${filter.label}</span></span>
                ${filter.pct !== undefined
                  ? html`<div class="meter ${filter.tone === "warn" ? "warn" : ""}" role="progressbar" aria-label="Filter life"
                      aria-valuenow=${filter.pct} aria-valuemin="0" aria-valuemax="100"><i style="width:${filter.pct}%"></i></div>`
                  : nothing}
              </button>
            </section>`
          : nothing}
      </div>
    </ha-card>`;
  }

  private choice(ch: { key: string; label: string; on: boolean }, v: ReturnType<typeof purifierView>, a: Record<string, any>, offline: boolean) {
    return html`<button class=${ch.on ? "on" : ""} aria-pressed=${ch.on ? "true" : "false"} ?disabled=${offline}
      @click=${() => this.send(choiceCall(ch.key, v, a))}>${ch.label}</button>`;
  }
}
