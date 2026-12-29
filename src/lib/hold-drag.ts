/** How long a still press takes to become a hold. */
export const HOLD_MS = 350;
/** A finger that moves more than this first is scrolling or swiping. */
const SLOP_PX = 10;

/** Fingers can't use the last few pixels of a screen. */
const EDGE_PX = 12;
const MIN_WIDTH_PX = 40;

/** How far a drag from 0 to 100 is: the light's width, or less when a screen edge would stop the finger first. */
export function dragWidth(x: number, pct: number, width: number, screen: number): number {
  const down = pct > 0 ? (x - EDGE_PX) / (pct / 100) : Infinity;
  const up = pct < 100 ? (screen - EDGE_PX - x) / (1 - pct / 100) : Infinity;
  return Math.max(MIN_WIDTH_PX, Math.min(width, down, up));
}

interface Handlers {
  start(value: number): void;
  change(value: number): void;
  end(value: number): void;
  cancel(): void;
  /** Let go before the hold, without moving. */
  tap(): void;
}

/**
 * Hold, then drag sideways to change a level from 1 to 100. The change is relative (a full width is
 * 100), so the level doesn't jump to the finger. Moving before the hold leaves the touch to the page.
 */
export class HoldDrag {
  active = false;
  private timer?: ReturnType<typeof setTimeout>;
  private x = 0;
  private y = 0;
  private x0 = 0;
  private y0 = 0;
  private from = 0;
  private value = 0;
  private width = 1;

  constructor(private on: Handlers) {}

  down(x: number, y: number, value: number, width: number) {
    this.cancel();
    this.x = this.x0 = x;
    this.y0 = y;
    this.y = y;
    this.from = this.value = value;
    this.width = Math.max(1, width);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.active = true;
      this.x0 = this.x; // where the finger is now, so a tremble during the hold isn't a change
      this.on.start(this.from);
    }, HOLD_MS);
  }

  move(x: number, y: number) {
    this.x = x;
    this.y = y;
    if (this.active) {
      const v = Math.min(100, Math.max(1, Math.round(this.from + ((x - this.x0) / this.width) * 100)));
      if (v !== this.value) this.on.change((this.value = v));
    } else if (this.timer && Math.hypot(this.x - this.x0, this.y - this.y0) > SLOP_PX) this.clear();
  }

  up() {
    if (this.active && this.value !== this.from) {
      this.active = false;
      this.on.end(this.value);
    } else if (this.timer) {
      this.clear();
      this.on.tap();
    } else this.cancel();
  }

  cancel() {
    this.clear();
    if (this.active) {
      this.active = false;
      this.on.cancel();
    }
  }

  private clear() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
