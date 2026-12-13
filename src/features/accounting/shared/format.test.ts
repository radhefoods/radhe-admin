import { describe, expect, it } from "vitest";
import {
  DASH,
  cents,
  count,
  day,
  fileSize,
  percent,
  rate,
  ratio,
  readable,
  span,
  text,
} from "./format";

describe("how Tax & Accounting prints what the API answers", () => {
  it("prints whole cents as money and never reads null as zero", () => {
    expect(cents(1999)).toBe("€19.99");
    expect(cents(0)).toBe("€0.00");
    expect(cents(-123456)).toContain("1,234.56");
    expect(cents(null)).toBe(DASH);
    expect(cents(undefined)).toBe(DASH);
    expect(cents(Number.NaN)).toBe(DASH);
  });

  it("prints a rate of hundredths of a percent", () => {
    expect(rate(700)).toBe("7 %");
    expect(rate(1900)).toBe("19 %");
    expect(rate(0)).toBe("0 %");
    expect(rate(null)).toBe(DASH);
  });

  it("prints a percentage, a count and a ratio as given", () => {
    expect(percent(12.5)).toBe("12.5 %");
    expect(percent(-3)).toBe("-3 %");
    expect(percent(null)).toBe(DASH);
    expect(count(12345)).toBe("12,345");
    expect(count(null)).toBe(DASH);
    expect(ratio(3.4)).toBe("3.40");
    expect(ratio(null)).toBe(DASH);
  });

  it("prints a day and the days an answer covers", () => {
    expect(day("2026-10-05")).toBe("5 Oct 2026");
    expect(day(null)).toBe(DASH);
    expect(span({ from: "2026-11-01", to: "2026-11-30" })).toBe(
      "1 Nov 2026 – 30 Nov 2026",
    );
    expect(span({ from: "2026-11-01", to: "2026-11-01" })).toBe("1 Nov 2026");
  });

  it("prints a missing text as a dash and makes a name of the API readable", () => {
    expect(text("  ")).toBe(DASH);
    expect(text(null)).toBe(DASH);
    expect(text("Metro")).toBe("Metro");
    expect(readable("product_purchase")).toBe("Product purchase");
    expect(readable(null)).toBe(DASH);
  });

  it("prints a file size", () => {
    expect(fileSize(900)).toBe("900 B");
    expect(fileSize(3584)).toBe("3.5 KB");
    expect(fileSize(1_258_291)).toBe("1.2 MB");
    expect(fileSize(null)).toBe(DASH);
  });
});
