import { describe, expect, it } from "vitest";
import { spanQuery, type SpanState } from "./span";

const state = (changes: Partial<SpanState> = {}): SpanState => ({
  range: "month",
  from: "",
  to: "",
  period: "",
  ...changes,
});

describe("what the date filter sends", () => {
  it("sends a rolling range by its name", () => {
    expect(spanQuery(state(), false)).toEqual({ range: "month" });
    expect(spanQuery(state({ range: "two_weeks" }), true)).toEqual({
      range: "two_weeks",
    });
  });

  it("sends a custom range only when both days are there and in order", () => {
    expect(spanQuery(state({ range: "custom" }), false)).toBeNull();
    expect(
      spanQuery(state({ range: "custom", from: "2026-11-01" }), false),
    ).toBeNull();
    expect(
      spanQuery(
        state({ range: "custom", from: "2026-11-10", to: "2026-11-01" }),
        false,
      ),
    ).toBeNull();
    expect(
      spanQuery(
        state({ range: "custom", from: "2026-11-01", to: "2026-11-10" }),
        false,
      ),
    ).toEqual({ range: "custom", from: "2026-11-01", to: "2026-11-10" });
  });

  it("sends a calendar period alone, and only on a screen that offers periods", () => {
    expect(spanQuery(state({ period: "2026-Q4" }), true)).toEqual({
      period: "2026-Q4",
    });
    expect(spanQuery(state({ period: "2026-Q4" }), false)).toEqual({
      range: "month",
    });
  });
});
