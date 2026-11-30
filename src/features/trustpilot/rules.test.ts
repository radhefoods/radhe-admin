import { describe, expect, it } from "vitest";
import type { TrustpilotTemplate } from "@/lib/api/types";
import {
  ACCOUNT_PARTS,
  canRetry,
  canWithdraw,
  distributionRows,
  formatScore,
  invitationsTested,
  reasonText,
  switchBlocked,
  templateChoices,
  templateLabel,
} from "./rules";

const template = (
  id: string,
  language: string,
  extra: Partial<TrustpilotTemplate> = {},
): TrustpilotTemplate => ({
  id,
  name: `Template ${id}`,
  isDefaultTemplate: false,
  locale: language === "de" ? "de-DE" : "en-GB",
  language,
  type: "ServiceReview",
  ...extra,
});

describe("the account", () => {
  it("is named by the variables of the server, never by a value", () => {
    expect(ACCOUNT_PARTS.map((part) => part.variable)).toEqual([
      "TRUSTPILOT_API_KEY",
      "TRUSTPILOT_API_SECRET",
      "TRUSTPILOT_BUSINESS_UNIT_ID",
      "TRUSTPILOT_BUSINESS_USER_ID",
    ]);
  });

  it("blocks a switch while its part of the account is missing", () => {
    const status = {
      missing: {
        display: ["TRUSTPILOT_API_KEY"],
        invitations: ["TRUSTPILOT_API_KEY", "TRUSTPILOT_API_SECRET"],
      },
    };
    expect(switchBlocked("display", status)).toBe(
      "Set on the server first: TRUSTPILOT_API_KEY.",
    );
    expect(switchBlocked("invitations", status)).toBe(
      "Set on the server first: TRUSTPILOT_API_KEY, TRUSTPILOT_API_SECRET.",
    );
    expect(
      switchBlocked("display", { missing: { display: [], invitations: [] } }),
    ).toBeNull();
    // Not known yet: nothing is claimed.
    expect(switchBlocked("display", undefined)).toBeNull();
  });

  it("counts as tested only when the Invitation API worked", () => {
    const probe = (ok: boolean) => ({ ok, error: ok ? null : "No" });
    const check = (invitations: boolean) => ({
      check: {
        at: "2026-11-25T10:00:00.000Z",
        publicData: probe(true),
        authentication: probe(true),
        invitations: probe(invitations),
        templates: 2,
      },
    });
    expect(invitationsTested(check(true))).toBe(true);
    expect(invitationsTested(check(false))).toBe(false);
    expect(invitationsTested({ check: null })).toBe(false);
    expect(invitationsTested(undefined)).toBe(false);
  });
});

describe("an invitation", () => {
  it("can be sent again only when it failed", () => {
    expect(canRetry("failed")).toBe(true);
    for (const status of [
      "scheduled",
      "sending",
      "sent",
      "skipped",
      "cancelled",
    ] as const) {
      expect(canRetry(status)).toBe(false);
    }
  });

  it("can be withdrawn only while it waits", () => {
    expect(canWithdraw("scheduled")).toBe(true);
    for (const status of [
      "sending",
      "sent",
      "failed",
      "skipped",
      "cancelled",
    ] as const) {
      expect(canWithdraw(status)).toBe(false);
    }
  });

  it("says in words why it was skipped or withdrawn", () => {
    expect(reasonText(null)).toBeNull();
    expect(reasonText("recently_invited")).toBe(
      "The same address was invited recently",
    );
    expect(reasonText("by_admin")).toBe("Withdrawn by an admin");
    // A reason of a newer API is still readable.
    expect(reasonText("something_new")).toBe("Something new");
  });
});

describe("the templates of a language", () => {
  const templates = [
    template("a", "en", { isDefaultTemplate: true }),
    template("b", "de", { isDefaultTemplate: true }),
    template("c", "en"),
  ];

  it("lists those of the language first", () => {
    expect(
      templateChoices(templates, "de", null).map((choice) => choice.value),
    ).toEqual(["b", "a", "c"]);
  });

  it("keeps the saved one although Trustpilot no longer lists it", () => {
    expect(templateChoices(templates, "en", "gone").at(-1)).toEqual({
      value: "gone",
      label: "Template gone",
    });
    expect(templateChoices(undefined, "en", "gone")).toEqual([
      { value: "gone", label: "Template gone" },
    ]);
  });

  it("names a template with its language and whether it is the default", () => {
    expect(templateLabel(templates[0]!)).toBe(
      "Template a (en-GB, default of the account)",
    );
    expect(templateLabel(templates[2]!)).toBe("Template c (en-GB)");
  });
});

describe("the figures", () => {
  it("lists the reviews by stars, five first, with their share", () => {
    const rows = distributionRows({
      distribution: { "1": 1, "2": 0, "3": 2, "4": 4, "5": 13 },
    });
    expect(rows.map((row) => row.stars)).toEqual([5, 4, 3, 2, 1]);
    expect(rows[0]).toEqual({ stars: 5, count: 13, share: 0.65 });
    expect(rows[3]).toEqual({ stars: 2, count: 0, share: 0 });
  });

  it("has no rows while nothing was read", () => {
    expect(distributionRows({ distribution: null })).toEqual([]);
  });

  it("writes the score with one decimal", () => {
    expect(formatScore(4.6)).toBe("4.6");
    expect(formatScore(5)).toBe("5.0");
    expect(formatScore(null)).toBe("—");
  });
});
