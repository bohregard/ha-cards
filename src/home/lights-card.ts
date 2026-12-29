import { css, html, nothing, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { BaseCard } from "../lib/base-card";
import { dragWidth, HoldDrag } from "../lib/hold-drag";
import { favouritesOff, lightsHeadline, lightsOn, type LightOn, type LightRef } from "../lib/lights";
import { homeStyles } from "./home-styles";

export interface LightsCardConfig {
  type: string;
  /** Every light the card knows, in the order to list them; `icon` is the icon of its area. */
  lights: { entity: string; name?: string; icon?: string }[];
  /** Lights offered as one-tap "turn on" buttons while they're off. */
  favourites?: string[];
  /** More entities for All off to switch off (e.g. a switch that drives several lights). */
  all_off_extra?: string[];
  /** How to dim: a `slider` (default), or `hold`: hold the light and drag sideways; its background is the level. */
  dimmer?: "slider" | "hold";
}

/** After a drag, keep showing the level that was set until the light reports it, at most this long. */
const SETTLE_MS = 2500;

/**
 * The lights that are on, each with a switch and (for dimmers) a brightness slider, and All off;
 * under them, the favourites that are off as one-tap "turn on" buttons with their area's icon.
 * When everything is off the card is one quiet line plus the favourites.
 */
export class BrinstarLightsCard extends BaseCard<LightsCardConfig> {
  /** Brightness while a slider is being dragged, so the fill follows the thumb. */
  @state() private dragging?: { id: string; pct: number };
  /** The light being held. */
  @state() private held?: string;
  private settle?: number;
  private holding?: { id: string; el: HTMLElement; pointer: number };
  private hold = new HoldDrag({
    start: (pct) => {
      const h = this.holding!;
      window.clearTimeout(this.settle);
      this.held = h.id;
      this.dragging = { id: h.id, pct };
      if (h.el.isConnected) h.el.setPointerCapture(h.pointer);
      window.dispatchEvent(new CustomEvent("haptic", { detail: "medium" }));
    },
    change: (pct) => (this.dragging = { id: this.holding!.id, pct }),
    end: (pct) => {
      this.held = undefined;
      this.setLevel(this.holding!.id, pct);
    },
    cancel: () => {
      this.held = undefined;
      this.dragging = undefined;
    },
    tap: () => this.turn(this.holding!.id, false),
  });

  static styles = [
    homeStyles,
    css`
      ha-card.lit { box-shadow: 0 8px 26px -14px color-mix(in srgb, var(--bp-lamp) 70%, transparent), var(--ha-card-box-shadow, none); }
      .title .name { font-size: 1.05rem; }
      /* Two columns; a dimmer with a slider spans both. Dense: a later light fills the gap a dimmer leaves. */
      .list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-flow: dense; gap: 8px; }
      .light.dim { grid-column: 1 / -1; }
      .light {
        box-sizing: border-box; position: relative; overflow: hidden; display: flex; align-items: center; gap: 12px; min-height: 60px; padding: 10px 12px;
        border-radius: 18px; border: 1px solid color-mix(in srgb, var(--bp-lamp) 28%, var(--bp-line));
        background: color-mix(in srgb, var(--bp-lamp) 7%, var(--bp-card));
      }
      .light .fill { position: absolute; inset: 0 auto 0 0; background: color-mix(in srgb, var(--bp-lamp) 22%, transparent); pointer-events: none; transition: width 0.3s ease; }
      .light .ico { position: relative; width: 36px; height: 36px; --mdc-icon-size: 20px; }
      .light .txt { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .light b { font-size: 0.92rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .light .lvl { font-size: 0.78rem; font-weight: 500; color: var(--bp-muted); font-variant-numeric: tabular-nums; }
      .light input[type="range"] { pointer-events: auto; width: 100%; margin: 4px 0 0; accent-color: var(--bp-lamp); height: 18px; cursor: pointer; }
      .switch {
        position: relative; flex: none; width: 48px; height: 28px; border-radius: 14px; border: 0; padding: 0; cursor: pointer;
        background: var(--bp-lamp);
      }
      .switch::after { content: ""; position: absolute; top: 3px; left: 23px; width: 22px; height: 22px; border-radius: 50%; background: var(--bp-card); transition: left 0.2s ease; }
      /* Half a narrow card is about 160px: a smaller icon leaves room for the name, on up to two lines. */
      /* The whole light is the control: a tap turns it off, and its background says how bright it is. */
      button.light { font: inherit; color: inherit; text-align: left; width: 100%; margin: 0; cursor: pointer; pointer-events: auto; -webkit-tap-highlight-color: transparent; transition: transform 0.2s ease; }
      button.light:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: 2px; }
      button.light:active, .light.hold:active:not(.held) { transform: scale(0.97); }
      .light.hold { min-height: 60px; transition: transform 0.2s ease, box-shadow 0.2s ease; }
      .light:not(.dim) .fill { background: color-mix(in srgb, var(--bp-lamp) 34%, transparent); }
      .light.hold .lvl { color: color-mix(in srgb, var(--bp-text) 80%, transparent); }
      /* Vertical swipes still scroll the page; the hold takes over the touch only once it starts. */
      .grab { position: absolute; inset: 0; z-index: 1; border-radius: inherit; pointer-events: auto; cursor: pointer; touch-action: pan-y;
        user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
      .grab:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: -2px; }
      .light.held { transform: scale(1.02); box-shadow: 0 0 0 2px var(--bp-lamp); }
      .light.held .grab { cursor: ew-resize; }
      .light.held .fill { transition: none; }
      .light.held .lvl { color: var(--bp-text); font-weight: 600; }
      @media (prefers-reduced-motion: reduce) { button.light, .light.hold, .light .fill { transition: none; } button.light:active, .light.hold:active:not(.held), .light.held { transform: none; } }
      @container (max-width: 519px) {
        .light:not(.dim) { gap: 8px; min-height: 54px; padding: 8px 10px; }
        .light:not(.dim) .ico { width: 30px; height: 30px; --mdc-icon-size: 18px; }
        .light:not(.dim) b { font-size: 0.85rem; line-height: 1.2; white-space: normal; overflow-wrap: break-word; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
      }
      .switch:focus-visible, .fav:focus-visible, .act:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: 2px; }
      .act {
        flex: none; min-height: 36px; padding: 0 14px; border-radius: 18px; border: 1px solid var(--bp-line); background: none;
        color: var(--bp-text); font: inherit; font-size: 0.82rem; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; --mdc-icon-size: 18px;
      }
      .favs { display: flex; flex-direction: column; gap: 8px; }
      .favs .label { font-size: 0.8rem; font-weight: 600; color: var(--bp-muted); }
      .favs .row { display: flex; flex-wrap: wrap; gap: 8px; }
      .light + .favs, .list + .favs { border-top: 1px solid var(--bp-line); padding-top: 12px; }
      .fav {
        display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 14px 0 6px; border-radius: 20px;
        border: 1px solid var(--bp-line); background: none; color: var(--bp-text); font: inherit; font-size: 0.85rem; font-weight: 600; cursor: pointer;
        transition: transform 0.15s ease, background 0.2s ease;
      }
      .fav:active { transform: scale(0.96); }
      .fav span.i { width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; background: var(--bp-well); color: var(--bp-muted); --mdc-icon-size: 18px; }
    `,
  ];

  setConfig(config: LightsCardConfig) {
    if (!config?.lights?.length) throw new Error("Set lights to the lights the card should show");
    if (config.dimmer !== undefined && config.dimmer !== "slider" && config.dimmer !== "hold") throw new Error("`dimmer` must be slider or hold");
    this.config = config;
  }

  getCardSize() {
    return 4;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: "auto" };
  }

  protected watched() {
    return [...this.config!.lights.map((l) => l.entity), ...(this.config!.all_off_extra ?? [])];
  }

  private refs(): LightRef[] {
    return this.config!.lights.map((l) => ({
      entity: l.entity,
      name: l.name ?? this.st(l.entity)?.attributes.friendly_name ?? l.entity,
      icon: l.icon ?? "mdi:lightbulb",
    }));
  }

  private turn(id: string, on: boolean, data: Record<string, unknown> = {}) {
    this.call(id.split(".")[0], on ? "turn_on" : "turn_off", { entity_id: id, ...data });
  }

  private allOff() {
    const ids = [...this.config!.lights.map((l) => l.entity), ...(this.config!.all_off_extra ?? [])];
    this.call("homeassistant", "turn_off", { entity_id: ids });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.hold.cancel();
    window.clearTimeout(this.settle);
  }

  private setLevel(id: string, pct: number) {
    this.dragging = { id, pct };
    this.turn(id, true, { brightness_pct: pct });
    window.clearTimeout(this.settle);
    this.settle = window.setTimeout(() => (this.dragging = undefined), SETTLE_MS);
  }

  private press(e: PointerEvent, id: string, pct: number) {
    if (!e.isPrimary || e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    this.holding = { id, el, pointer: e.pointerId };
    this.hold.down(e.clientX, e.clientY, pct, dragWidth(e.clientX, pct, el.clientWidth, window.innerWidth));
  }

  /** While a light is held, its touch must not scroll the page or reach a swipe-to-change-page listener. */
  private touchMove = {
    handleEvent: (e: TouchEvent) => {
      if (!this.hold.active) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
    },
    passive: false,
  };

  private keys(e: KeyboardEvent, id: string, pct: number) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!e.repeat) this.turn(id, false);
      return;
    }
    const to = { ArrowRight: pct + 5, ArrowUp: pct + 5, ArrowLeft: pct - 5, ArrowDown: pct - 5, Home: 1, End: 100 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    this.setLevel(id, Math.min(100, Math.max(1, to)));
  }

  /** `dimmer: hold`: the whole light is the control and its fill is the level. */
  private holdRow(l: LightOn): TemplateResult {
    const pct = (this.dragging?.id === l.entity ? this.dragging.pct : l.pct) ?? 100;
    const held = this.held === l.entity;
    return html`<div class="light hold ${held ? "held" : ""}">
      <span class="fill" style="width:${pct}%"></span>
      <span class="ico lit"><ha-icon icon=${l.icon}></ha-icon></span>
      <div class="txt"><b>${l.name}</b><span class="lvl">${pct}%</span></div>
      <div class="grab" title="Tap to turn off, hold and drag to dim" role="slider" tabindex="0" aria-label="${l.name} brightness, Enter turns it off" aria-valuemin="1" aria-valuemax="100" aria-valuenow=${pct} aria-valuetext="${pct}%"
        @pointerdown=${(e: PointerEvent) => this.press(e, l.entity, pct)}
        @pointermove=${(e: PointerEvent) => this.hold.move(e.clientX, e.clientY)}
        @pointerup=${() => this.hold.up()}
        @pointercancel=${() => this.hold.cancel()}
        @touchmove=${this.touchMove}
        @contextmenu=${(e: Event) => e.preventDefault()}
        @keydown=${(e: KeyboardEvent) => this.keys(e, l.entity, pct)}
        @click=${(e: MouseEvent) => { if (e.detail === 0) this.turn(l.entity, false); /* a screen reader's click has no pointer events */ }}></div>
    </div>`;
  }

  private row(l: LightOn): TemplateResult {
    if (l.dimmable && this.config!.dimmer === "hold") return this.holdRow(l);
    if (!l.dimmable) {
      return html`<button class="light" aria-label="Turn off ${l.name}" title="Turn off ${l.name}" @click=${() => this.turn(l.entity, false)}>
        <span class="fill" style="width:100%"></span>
        <span class="ico lit"><ha-icon icon=${l.icon}></ha-icon></span>
        <span class="txt"><b>${l.name}</b></span>
      </button>`;
    }
    const pct = this.dragging?.id === l.entity ? this.dragging.pct : l.pct;
    // The slider takes the taps here, so this light keeps a switch.
    return html`<div class="light dim">
      <span class="fill" style="width:${pct}%"></span>
      <span class="ico lit"><ha-icon icon=${l.icon}></ha-icon></span>
      <div class="txt">
        <b>${l.name}</b>
        <span class="lvl">${pct}%</span>
        <input type="range" min="1" max="100" .value=${String(pct)} aria-label="${l.name} brightness"
          @input=${(e: Event) => (this.dragging = { id: l.entity, pct: Number((e.target as HTMLInputElement).value) })}
          @change=${(e: Event) => {
            this.turn(l.entity, true, { brightness_pct: Number((e.target as HTMLInputElement).value) });
            this.dragging = undefined;
          }} />
      </div>
      <button class="switch" role="switch" aria-checked="true" aria-label="Turn off ${l.name}" title="Turn off ${l.name}"
        @click=${() => this.turn(l.entity, false)}></button>
    </div>`;
  }

  protected render() {
    if (!this.config || !this.hass) return nothing;
    const refs = this.refs();
    const on = lightsOn(refs, this.hass.states);
    const favs = favouritesOff(this.config.favourites ?? [], refs, this.hass.states);
    return html`<ha-card class=${on.length ? "lit" : ""}>
      <div class="body">
        <div class="title">
          <span class="ico ${on.length ? "lit" : ""}"><ha-icon icon=${on.length ? "mdi:lightbulb-group" : "mdi:lightbulb-group-off-outline"}></ha-icon></span>
          <span class="name">${lightsHeadline(on.length)}</span>
          ${on.length ? html`<button class="act" @click=${() => this.allOff()}><ha-icon icon="mdi:lightbulb-group-off-outline"></ha-icon>All off</button>` : nothing}
        </div>
        ${on.length ? html`<div class="list">${repeat(on, (l) => l.entity, (l) => this.row(l))}</div>` : nothing}
        ${favs.length
          ? html`<div class="favs">
              <span class="label">Turn on</span>
              <div class="row">
                ${favs.map((f) => html`<button class="fav" aria-label="Turn on ${f.name}" @click=${() => this.turn(f.entity, true)}>
                  <span class="i"><ha-icon icon=${f.icon}></ha-icon></span>${f.name}</button>`)}
              </div>
            </div>`
          : nothing}
      </div>
    </ha-card>`;
  }
}
