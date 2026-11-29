import { describe, expect, it } from "vitest";
import { doorStatus, filterStatus, fridgeHeadline, usedSince } from "../src/lib/fridge";

const MIN = 60_000;
const NOW = Date.parse("2026-11-28T23:30:00-05:00");
const at = (minAgo: number) => NOW - minAgo * MIN;

describe("doorStatus", () => {
  it("is quiet while closed", () => {
    expect(doorStatus({ open: false, since: at(30) }, NOW)).toEqual({ open: false, tone: "idle", line: "Door closed" });
  });

  it("says open without fuss for the first two minutes", () => {
    expect(doorStatus({ open: true, since: at(1.5) }, NOW)).toEqual({ open: true, tone: "idle", line: "Door open" });
  });

  it("turns amber at 2 minutes and ember at 5", () => {
    expect(doorStatus({ open: true, since: at(2) }, NOW)).toEqual({ open: true, tone: "warn", line: "Door open · 2 min" });
    expect(doorStatus({ open: true, since: at(6) }, NOW)).toEqual({ open: true, tone: "error", line: "Door open · 6 min" });
    expect(doorStatus({ open: true, since: at(75) }, NOW).line).toBe("Door open · 1 h 15 min");
  });

  it("says when the door isn't reporting", () => {
    expect(doorStatus({}, NOW)).toEqual({ open: false, tone: "idle", line: "Door not reporting" });
  });

  it("goes by the open state alone when it doesn't know since when", () => {
    expect(doorStatus({ open: true }, NOW)).toEqual({ open: true, tone: "idle", line: "Door open" });
  });
});

describe("filterStatus", () => {
  it("shows the life left while it's fine", () => {
    expect(filterStatus(64)).toEqual({ tone: "idle", label: "64%", pct: 64 });
  });

  it("warns at 10% and asks for a new one at 0", () => {
    expect(filterStatus(8)).toEqual({ tone: "warn", label: "8% · replace soon", pct: 8 });
    expect(filterStatus(10).tone).toBe("warn");
    expect(filterStatus(0)).toEqual({ tone: "warn", label: "Replace", pct: 0 });
  });

  it("has nothing to say without a reading", () => {
    expect(filterStatus(undefined)).toEqual({ tone: "idle", label: "No reading" });
  });
});

describe("usedSince", () => {
  it("adds up what the counter went up by", () => {
    expect(usedSince([0.26, 0.26, 0.4, 0.55])).toBeCloseTo(0.29);
  });

  it("counts a drop as the counter starting again", () => {
    expect(usedSince([4.3, 4.4, 0.1, 0.3])).toBeCloseTo(0.1 + 0.3);
  });

  it("is nothing with fewer than two readings", () => {
    expect(usedSince([])).toBe(0);
    expect(usedSince([1.2])).toBe(0);
  });
});

describe("fridgeHeadline", () => {
  const closed = doorStatus({ open: false }, NOW);
  const fine = filterStatus(64);

  it("puts no power first", () => {
    expect(fridgeHeadline({ noPower: true, door: doorStatus({ open: true, since: at(9) }, NOW), water: fine, air: fine }))
      .toEqual({ tone: "error", text: "No power for over an hour" });
  });

  it("then the door while it's open", () => {
    const open = doorStatus({ open: true, since: at(3) }, NOW);
    expect(fridgeHeadline({ noPower: false, door: open, water: filterStatus(0), air: fine }))
      .toEqual({ tone: "warn", text: "Door open · 3 min" });
    expect(fridgeHeadline({ noPower: false, door: doorStatus({ open: true, since: at(0.5) }, NOW), water: filterStatus(0), air: fine }))
      .toEqual({ tone: "idle", text: "Door open" });
  });

  it("then a filter that needs replacing", () => {
    expect(fridgeHeadline({ noPower: false, door: closed, water: filterStatus(0), air: fine }))
      .toEqual({ tone: "warn", text: "Replace the water filter" });
    expect(fridgeHeadline({ noPower: false, door: closed, water: fine, air: filterStatus(0) }))
      .toEqual({ tone: "warn", text: "Replace the fresh air filter" });
    expect(fridgeHeadline({ noPower: false, door: closed, water: filterStatus(0), air: filterStatus(0) }))
      .toEqual({ tone: "warn", text: "Replace both filters" });
    expect(fridgeHeadline({ noPower: false, door: closed, water: filterStatus(7), air: fine }))
      .toEqual({ tone: "warn", text: "Water filter at 7%" });
  });

  it("is quiet otherwise", () => {
    expect(fridgeHeadline({ noPower: false, door: closed, water: fine, air: fine })).toEqual({ tone: "idle", text: "Door closed" });
  });
});
