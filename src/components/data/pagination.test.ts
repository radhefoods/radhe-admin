import { describe, expect, it } from "vitest";
import { pageWindow } from "./pagination";

describe("the pages a pager shows", () => {
  it("shows every page while there are at most seven", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(7, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("keeps the first pages together at the start", () => {
    expect(pageWindow(1, 20)).toEqual([1, 2, 3, 4, { from: 5, to: 19 }, 20]);
    expect(pageWindow(3, 20)).toEqual([1, 2, 3, 4, { from: 5, to: 19 }, 20]);
  });

  it("shows the current page with its neighbours in the middle", () => {
    expect(pageWindow(10, 20)).toEqual([
      1,
      { from: 2, to: 8 },
      9,
      10,
      11,
      { from: 12, to: 19 },
      20,
    ]);
  });

  it("keeps the last pages together at the end", () => {
    expect(pageWindow(20, 20)).toEqual([
      1,
      { from: 2, to: 16 },
      17,
      18,
      19,
      20,
    ]);
    expect(pageWindow(18, 20)).toEqual([
      1,
      { from: 2, to: 16 },
      17,
      18,
      19,
      20,
    ]);
  });

  it("shows a single page that would be a gap as that page", () => {
    // Between 1 and 3 lies only 2: a gap would hide one page behind "…".
    expect(pageWindow(4, 9)).toEqual([1, 2, 3, 4, 5, { from: 6, to: 8 }, 9]);
    expect(pageWindow(6, 9)).toEqual([1, { from: 2, to: 4 }, 5, 6, 7, 8, 9]);
  });

  it("never names a page outside the list and never one twice", () => {
    for (let total = 1; total <= 40; total += 1) {
      for (let page = 1; page <= total; page += 1) {
        const numbers = pageWindow(page, total).flatMap((entry) =>
          typeof entry === "number"
            ? [entry]
            : Array.from(
                { length: entry.to - entry.from + 1 },
                (_, index) => entry.from + index,
              ),
        );
        // Shown pages and gaps together are every page once, in order.
        expect(numbers).toEqual(
          Array.from({ length: total }, (_, index) => index + 1),
        );
      }
    }
  });
});
