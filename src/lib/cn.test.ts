import { describe, expect, it } from "vitest";
import { cn } from "./cn";

describe("joining class names with the panel's own names", () => {
  it("keeps the 13px size next to a text colour", () => {
    // Unknown to tailwind-merge, `text-13` counted as a colour and was dropped.
    expect(cn("text-13 text-ink-muted")).toBe("text-13 text-ink-muted");
    expect(cn("text-ink-muted", "text-13")).toBe("text-ink-muted text-13");
  });

  it("lets a later size replace an earlier one", () => {
    expect(cn("text-sm", "text-13")).toBe("text-13");
    expect(cn("text-13", "text-2xs")).toBe("text-2xs");
  });

  it("lets a later radius replace the pill of a control", () => {
    expect(cn("rounded-ctl", "rounded-lg")).toBe("rounded-lg");
    expect(cn("rounded-md", "rounded-ctl")).toBe("rounded-ctl");
  });

  it("keeps the plain colour under a gradient fill", () => {
    expect(cn("bg-accent bg-grad-accent text-accent-fg")).toBe(
      "bg-accent bg-grad-accent text-accent-fg",
    );
    expect(cn("bg-grad-accent", "bg-grad-danger")).toBe("bg-grad-danger");
  });

  it("still lets a later Tailwind class win", () => {
    expect(cn("h-9 px-4", "h-8")).toBe("px-4 h-8");
    expect(cn("bg-field", false && "hidden", "bg-surface")).toBe("bg-surface");
  });
});
