import { describe, expect, it } from "vitest";
import { coinValueText, earningExample } from "./rules";

describe("the live example of the reward percentage", () => {
  it("counts as the API counts: the payment times the percentage, rounded", () => {
    expect(earningExample(50)).toBe(
      "50 %: a payment of €100.00 earns 50 coins",
    );
    expect(earningExample(100)).toBe(
      "100 %: a payment of €100.00 earns 100 coins",
    );
    expect(earningExample(12.5)).toBe(
      "12.5 %: a payment of €100.00 earns 13 coins",
    );
    expect(earningExample(1)).toBe("1 %: a payment of €100.00 earns 1 coin");
    expect(earningExample(0)).toBe("0 %: a payment of €100.00 earns 0 coins");
  });
});

describe("the value of a coin", () => {
  it("is one cent: 100 coins are one euro", () => {
    expect(coinValueText()).toBe("100 coins = €1.00");
    expect(coinValueText(1)).toBe("100 coins = €1.00");
  });
});
