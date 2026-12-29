import { css, html, nothing, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { BaseCard } from "../lib/base-card";
import { ago, when } from "../lib/format";
import { OBJECTS } from "../lib/frigate";
import { fetchHistory, type StatePoint } from "../lib/history";
import { navigate } from "../lib/nav";
import { activity, countId, countText, lastSeen, occupancyId, presenceHeadline, seenTimes, spans, type CameraActivity, type PresenceCamera } from "../lib/presence";
import { fold, foldButton } from "./fold";
import { homeStyles } from "./home-styles";

export interface PresenceCardConfig {
  type: string;
  title?: string;
  cameras: PresenceCamera[];
  /** Hours in the details' timelines (default 3). */
  hours?: number;
  /** Start with the details showing (default: folded away). */
  expanded?: boolean;
}

const HOUR = 3_600_000;
const ICONS: Record<string, string> = { person: "mdi:walk", cat: "mdi:cat", dog: "mdi:dog" };
const HEAD = {
  ok: { ico: "", icon: "mdi:shield-check" },
  seen: { ico: "air", icon: "mdi:motion-sensor" },
  warn: { ico: "warn", icon: "mdi:cctv-off" },
  error: { ico: "bad", icon: "mdi:cctv-off" },
} as const;

/**
 * What Frigate sees on every camera: the cameras with a person, cat or dog right now (or the last
 * one seen), and folded away, a timeline of the last hours per camera.
 */
export class BrinstarPresenceCard extends BaseCard<PresenceCardConfig> {
  @state() private history: Record<string, StatePoint[]> = {};
  @state() private loaded = false;
  @state() private expanded = false;

  static styles = [
    homeStyles,
    css`
      .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .who .name { font-size: 1rem; font-weight: 600; }
      .head { font-size: 0.88rem; font-weight: 600; color: var(--bp-muted); overflow-wrap: anywhere; }
      /* Tone text is mixed toward the text colour so it stays readable in light themes. */
      .head.seen { color: color-mix(in srgb, var(--bp-active) 60%, var(--bp-text)); }
      .head.warn { color: color-mix(in srgb, var(--bp-amber) 70%, var(--bp-text)); }
      .head.error { color: var(--bp-error); }
      .ico.warn { background: color-mix(in srgb, var(--bp-amber) 16%, transparent); color: var(--bp-amber); }

      .chips { display: flex; flex-wrap: wrap; gap: 8px; }
      .chip {
        display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 16px 0 12px; border: 0; border-radius: 22px;
        background: color-mix(in srgb, var(--bp-active) 16%, transparent); color: var(--bp-text); font: inherit; font-size: 0.88rem;
        font-weight: 500; text-align: left; cursor: pointer; --mdc-icon-size: 20px;
      }
      .chip b { font-weight: 600; }
      .chip ha-icon { color: color-mix(in srgb, var(--bp-active) 60%, var(--bp-text)); }

      .rows { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 4px 28px; }
      .row { display: grid; gap: 6px; padding: 8px 0; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      .chip:focus-visible, .row:focus-visible { outline: 2px solid var(--bp-lamp); outline-offset: 2px; }
      .chip:disabled, .row:disabled { cursor: default; }
      .line { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; font-size: 0.88rem; }
      .line b { font-weight: 600; white-space: nowrap; }
      .line span { font-size: 0.8rem; font-weight: 500; color: var(--bp-muted); text-align: right; }
      .line .on { color: color-mix(in srgb, var(--bp-active) 60%, var(--bp-text)); font-weight: 600; }
      .strip { position: relative; display: block; height: 8px; border-radius: 4px; overflow: hidden; background: color-mix(in srgb, var(--bp-text) 12%, transparent); }
      .strip i { position: absolute; top: 0; bottom: 0; min-width: 3px; background: var(--bp-active); }
      .line .nb { white-space: nowrap; }
      h3 .scale { font-weight: 500; white-space: nowrap; }
      .quiet { font-size: 0.85rem; font-weight: 500; line-height: 1.5; color: var(--bp-muted); }
    `,
  ];

  static getStubConfig() {
    return { cameras: [{ camera: "front_door", name: "Front door" }] };
  }

  setConfig(config: PresenceCardConfig) {
    if (!Array.isArray(config?.cameras) || !config.cameras.length || config.cameras.some((c) => !c?.camera || !c.name))
      throw new Error("Set `cameras`: a list with each camera's Frigate name (`camera`) and `name`");
    if (config.hours !== undefined && !(config.hours > 0)) throw new Error("`hours` must be more than 0");
    this.config = config;
    this.expanded = !!config.expanded;
  }

  getCardSize() {
    return 3;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: "auto" };
  }

  private ids() {
    return (this.config?.cameras ?? []).flatMap((c) => OBJECTS.map((o) => occupancyId(c.camera, o)));
  }

  protected watched() {
    return [...this.ids(), ...(this.config?.cameras ?? []).flatMap((c) => OBJECTS.map((o) => countId(c.camera, o)))];
  }

  private get hours() {
    return this.config?.hours ?? 3;
  }

  protected historyKey() {
    return this.expanded ? "open" : "shut";
  }

  /** The timelines are only fetched once the card is open. */
  protected async loadHistory() {
    if (!this.hass || !this.config || !this.expanded) return;
    const now = Date.now();
    this.history = await fetchHistory(this.hass, this.ids(), now - this.hours * HOUR, now, true);
    this.loaded = true;
  }

  private open(c: PresenceCamera) {
    if (c.path) navigate(c.path);
  }

  private chip({ camera, seen }: CameraActivity): TemplateResult {
    return html`<button class="chip" ?disabled=${!camera.path} @click=${() => this.open(camera)}>
      <ha-icon icon=${ICONS[seen[0].object] ?? "mdi:eye"}></ha-icon>
      <span><b>${camera.name}</b> · ${seen.map((s) => countText(s.object, s.count)).join(", ")}</span>
    </button>`;
  }

  private details(all: CameraActivity[], now: number): TemplateResult {
    const t0 = now - this.hours * HOUR;
    const lang = this.language();
    const label = `the last ${this.hours === 1 ? "hour" : `${this.hours} hours`}`;
    const rows = all.map((a) => {
      const objects = OBJECTS.map((object) => {
        const id = occupancyId(a.camera.camera, object);
        const e = this.st(id);
        const live = e ? { t: Date.parse(e.last_changed ?? e.last_updated), s: e.state } : undefined;
        const on = spans(this.history[id] ?? [], live, t0, now);
        return { object, on, end: on.length ? on[on.length - 1][1] : 0 };
      }).filter((o) => o.on.length);
      return { ...a, objects, end: Math.max(0, ...objects.map((o) => o.end)) };
    });
    const seen = rows.filter((r) => r.objects.length).sort((a, b) => b.end - a.end);
    const quiet = rows.filter((r) => !r.objects.length && !r.offline);
    const offline = rows.filter((r) => !r.objects.length && r.offline);
    const names = (list: typeof rows) => list.map((r) => r.camera.name).join(", ");
    return html`<section>
      <h3>Seen in ${label}${seen.length ? html`<span class="scale">${this.hours} h ago → now</span>` : nothing}</h3>
      ${seen.length
        ? html`<div class="rows">
            ${seen.map(
              (r) => html`<button class="row" ?disabled=${!r.camera.path} @click=${() => this.open(r.camera)}>
                <span class="line"><b>${r.camera.name}</b><span class="num">${r.seen.length ? html`<span class="on">${r.seen.map((s) => countText(s.object, s.count)).join(", ")} now</span>` : nothing}${seenTimes(
                  r.objects.filter((o) => !r.seen.some((s) => s.object === o.object)).map((o) => ({ object: o.object, time: when(o.end, now, lang) })),
                ).map((x, i) => html`${i || r.seen.length ? " · " : ""}<span class="nb">${x}</span>`)}</span></span>
                <span class="strip" aria-hidden="true">${r.objects.flatMap((o) =>
                  o.on.map(([a, b]) => html`<i style="left:${(((a - t0) / (now - t0)) * 100).toFixed(2)}%;width:${(((b - a) / (now - t0)) * 100).toFixed(2)}%"></i>`),
                )}</span>
              </button>`,
            )}
          </div>
          `
        : html`<div class="empty">${this.loaded ? `No people or animals in ${label}` : "Loading…"}</div>`}
      ${seen.length && quiet.length ? html`<div class="quiet">Nothing seen: ${names(quiet)}</div>` : nothing}
      ${offline.length ? html`<div class="quiet">No reading: ${names(offline)}</div>` : nothing}
    </section>`;
  }

  protected render() {
    if (!this.config || !this.hass) return nothing;
    const now = Date.now();
    const all = activity(this.hass.states, this.config.cameras);
    const active = all.filter((a) => a.seen.length);
    const head = presenceHeadline(all);
    const last = active.length || head.tone === "error" ? undefined : lastSeen(this.hass.states, this.config.cameras);
    return html`<ha-card>
      <div class="body">
        <div class="title">
          <span class="ico ${HEAD[head.tone].ico}"><ha-icon icon=${HEAD[head.tone].icon}></ha-icon></span>
          <div class="who">
            <span class="name">${this.config.title ?? "Presence"}</span>
            <span class="head ${head.tone}">${head.text}</span>
          </div>
          ${last ? html`<span class="aside num">Last: ${last.object}, ${last.camera.name}<br>${ago(last.t, now)}</span>` : nothing}
        </div>
        ${active.length ? html`<div class="chips">${active.map((a) => this.chip(a))}</div>` : nothing}
        ${fold(this.expanded, "presence-details", this.expanded ? this.details(all, now) : html``)}
        ${foldButton(this.expanded, "presence-details", () => (this.expanded = !this.expanded))}
      </div>
    </ha-card>`;
  }
}
