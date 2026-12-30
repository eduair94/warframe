import { describe, expect, it } from "@jest/globals";
import { summarizeWeek, weekText } from "./weekly";

const item = (url_name: string, qty = 1) => ({ url_name, item_name: url_name.toUpperCase(), qty });
const prices = {
  up: { sell: 110, volume: 50, change7d: 10 },
  down: { sell: 40, volume: 50, change7d: -20 },
  still: { sell: 100, volume: 50, change7d: 1 },
  rare: { sell: 900, volume: 2, change7d: 300 },
  unknown: { sell: 30, volume: 50, change7d: null },
};

describe("the weekly summary", () => {
  it("adds up the whole vault, and the change of what has a price of a week ago", () => {
    const week = summarizeWeek([item("up", 2), item("still"), item("unknown", 9)], [], prices)!;
    expect(week.vault!.value).toBe(590);
    // 220 was 200, and 100 was 99.
    expect(week.vault!.change).toBeCloseTo((320 / (200 + 100 / 1.01) - 1) * 100, 5);
  });

  it("tells the value also when no item has a price of a week ago", () => {
    const week = summarizeWeek([item("unknown", 2)], [], prices)!;
    expect(week.vault).toEqual({ value: 60, change: null });
    expect(weekText(week, "en").body).toBe("Your vault: 60p");
  });

  it("lists the largest moves first, once for each item, without what hardly trades", () => {
    const week = summarizeWeek([item("up")], [item("up"), item("down"), item("still"), item("rare")], prices)!;
    expect(week.moves.map((one) => one.name)).toEqual(["DOWN", "UP"]);
  });

  it("says nothing when there is nothing to tell", () => {
    expect(summarizeWeek([], [item("still"), item("missing")], prices)).toBeNull();
  });

  it("writes it in the language of the person", () => {
    const week = summarizeWeek([item("up", 20)], [item("down")], prices)!;
    expect(weekText(week, "en")).toEqual({
      title: "Your week in Warframe",
      body: "Your vault: 2,200p (+10%)\nDOWN: 40p (-20%)\nUP: 110p (+10%)",
    });
    expect(weekText(week, "de").body).toContain("Dein Tresor: 2.200p (+10%)");
  });
});
