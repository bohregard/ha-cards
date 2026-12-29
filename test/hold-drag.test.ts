import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dragWidth, HOLD_MS, HoldDrag } from "../src/lib/hold-drag";

describe("dragWidth", () => {
  it("is the light's own width when the finger has room for both ends", () => {
    expect(dragWidth(200, 50, 160, 390)).toBe(160);
  });
  it("is shorter near a screen edge, so 1% and 100% stay in reach", () => {
    expect(dragWidth(92, 100, 160, 390)).toBe(80);
    expect(dragWidth(338, 0, 160, 390)).toBe(40);
  });
  it("never gets too fast to control", () => {
    expect(dragWidth(14, 100, 160, 390)).toBe(40);
  });
});

describe("HoldDrag", () => {
  const log: [string, number?][] = [];
  const make = () =>
    new HoldDrag({
      start: (v) => log.push(["start", v]),
      change: (v) => log.push(["change", v]),
      end: (v) => log.push(["end", v]),
      cancel: () => log.push(["cancel"]),
      tap: () => log.push(["tap"]),
    });
  beforeEach(() => { log.length = 0; vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("starts after a still hold and changes from the level it had, not from where the finger is", () => {
    const d = make();
    d.down(300, 10, 40, 200);
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(d.active).toBe(false);
    vi.advanceTimersByTime(1);
    expect(d.active).toBe(true);
    d.move(350, 10);
    d.move(250, 90);
    d.up();
    expect(log).toEqual([["start", 40], ["change", 65], ["change", 15], ["end", 15]]);
    expect(d.active).toBe(false);
  });
  it("is a scroll or swipe, not a hold, when the finger moves first", () => {
    const d = make();
    d.down(100, 10, 40, 200);
    d.move(100, 25);
    vi.advanceTimersByTime(1000);
    d.move(180, 25);
    d.up();
    expect(log).toEqual([]);
  });
  it("allows a small tremble while holding, and does not count it as a change", () => {
    const d = make();
    d.down(100, 10, 40, 200);
    d.move(105, 13);
    vi.advanceTimersByTime(HOLD_MS);
    d.move(105, 13);
    d.up();
    expect(log).toEqual([["start", 40], ["cancel"]]);
  });
  it("is a tap when it is let go before the hold, once", () => {
    const d = make();
    d.down(100, 10, 40, 200);
    d.move(103, 12);
    d.up();
    d.up();
    vi.advanceTimersByTime(1000);
    expect(log).toEqual([["tap"]]);
  });
  it("is not a tap when the page takes the touch to scroll", () => {
    const d = make();
    d.down(100, 10, 40, 200);
    d.cancel();
    d.up();
    expect(log).toEqual([]);
  });
  it("stays between 1 and 100: dimming never turns the light off", () => {
    const d = make();
    d.down(100, 10, 40, 200);
    vi.advanceTimersByTime(HOLD_MS);
    d.move(-900, 10);
    d.move(900, 10);
    d.up();
    expect(log).toEqual([["start", 40], ["change", 1], ["change", 100], ["end", 100]]);
  });
  it("sends nothing when it is cancelled", () => {
    const d = make();
    d.down(100, 10, 40, 200);
    vi.advanceTimersByTime(HOLD_MS);
    d.move(150, 10);
    d.cancel();
    d.up();
    expect(log).toEqual([["start", 40], ["change", 65], ["cancel"]]);
  });
});
