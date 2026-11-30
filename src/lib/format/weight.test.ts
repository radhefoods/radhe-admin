import { describe, expect, it } from "vitest";
import { formatWeight, gramsToInput, parseKilograms } from "./weight";

describe("formatWeight", () => {
  it("shows kilograms with up to three decimals and nothing more", () => {
    expect(formatWeight(41050)).toBe("41.05 kg");
    expect(formatWeight(25000)).toBe("25 kg");
    expect(formatWeight(5100)).toBe("5.1 kg");
    expect(formatWeight(1060)).toBe("1.06 kg");
    expect(formatWeight(263)).toBe("0.263 kg");
    expect(formatWeight(500)).toBe("0.5 kg");
    expect(formatWeight(1)).toBe("0.001 kg");
    expect(formatWeight(0)).toBe("0 kg");
  });

  it("groups the thousands of a heavy order", () => {
    expect(formatWeight(2_000_000)).toBe("2,000 kg");
    expect(formatWeight(1_234_567)).toBe("1,234.567 kg");
  });

  it("has a dash for what is not a weight", () => {
    expect(formatWeight(null)).toBe("—");
    expect(formatWeight(undefined)).toBe("—");
    expect(formatWeight(5.5)).toBe("—");
    expect(formatWeight(-1)).toBe("—");
    expect(formatWeight(Number.NaN)).toBe("—");
  });
});

describe("gramsToInput", () => {
  it("writes what a kilogram field holds", () => {
    expect(gramsToInput(5100)).toBe("5.1");
    expect(gramsToInput(25000)).toBe("25");
    expect(gramsToInput(500)).toBe("0.5");
    expect(gramsToInput(1_000_000)).toBe("1000");
  });

  it("is empty for no weight", () => {
    expect(gramsToInput(null)).toBe("");
    expect(gramsToInput(undefined)).toBe("");
    expect(gramsToInput(1.5)).toBe("");
  });
});

describe("parseKilograms", () => {
  it("reads kilograms as whole grams, with a point or a comma", () => {
    expect(parseKilograms("5.1")).toBe(5100);
    expect(parseKilograms("5,1")).toBe(5100);
    expect(parseKilograms("1,06")).toBe(1060);
    expect(parseKilograms("25")).toBe(25000);
    expect(parseKilograms("0.5")).toBe(500);
    expect(parseKilograms("0.001")).toBe(1);
    expect(parseKilograms(" 20.4 kg ")).toBe(20400);
    expect(parseKilograms("1000")).toBe(1_000_000);
  });

  it("never groups thousands: three digits after the separator are grams", () => {
    expect(parseKilograms("1.234")).toBe(1234);
    expect(parseKilograms("1,234")).toBe(1234);
  });

  it("stays exact where a float would not", () => {
    // 0.1 + 0.2 and 4.35 × 1000 are not whole numbers in floating point.
    expect(parseKilograms("0.3")).toBe(300);
    expect(parseKilograms("4.35")).toBe(4350);
    expect(parseKilograms("1.005")).toBe(1005);
  });

  it("refuses what is not a weight", () => {
    for (const text of [
      "",
      "kg",
      "abc",
      "-1",
      "1.2345",
      "1.2.3",
      ".5",
      "5.",
      "1e3",
      "12345678",
    ]) {
      expect(parseKilograms(text)).toBeNull();
    }
  });

  it("reads back what it wrote", () => {
    for (const grams of [1, 263, 500, 1050, 5100, 25000, 999_999, 1_000_000]) {
      expect(parseKilograms(gramsToInput(grams))).toBe(grams);
    }
  });
});
