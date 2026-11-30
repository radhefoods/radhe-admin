import { describe, expect, it } from "vitest";
import type { TrustpilotSettings } from "@/lib/api/types";
import {
  DOMAIN,
  cleanDomain,
  repeatMeaning,
  settingsDefaults,
  testInvitationSchema,
  toSettings,
  trustpilotSettingsSchema,
} from "./settings-schema";

const DEFAULTS: TrustpilotSettings = {
  enabled: false,
  invitations: {
    enabled: false,
    delayDays: 3,
    repeatAfterDays: 30,
    templates: { en: null, de: null },
    senderName: null,
    replyTo: null,
  },
  display: { reviews: true, reviewCount: 6, cacheMinutes: 360 },
};

function parse(change: (form: ReturnType<typeof settingsDefaults>) => void) {
  const form = settingsDefaults(DEFAULTS);
  change(form);
  return trustpilotSettingsSchema.safeParse(form);
}

function problem(
  change: (form: ReturnType<typeof settingsDefaults>) => void,
  field: string,
) {
  const result = parse(change);
  if (result.success) return null;
  return (
    result.error.issues.find((issue) => issue.path.join(".") === field)
      ?.message ?? null
  );
}

describe("the Trustpilot setting", () => {
  it("holds the saved setting as text and sends the whole of it back", () => {
    const form = settingsDefaults(DEFAULTS);
    expect(form.invitations).toEqual({
      enabled: false,
      delayDays: "3",
      repeatAfterDays: "30",
      templates: { en: "", de: "" },
      senderName: "",
      replyTo: "",
    });
    const result = trustpilotSettingsSchema.safeParse(form);
    expect(result.success).toBe(true);
    if (result.success) expect(toSettings(result.data)).toEqual(DEFAULTS);
  });

  it("has no field for a key or a secret", () => {
    const names = JSON.stringify(settingsDefaults(DEFAULTS)).toLowerCase();
    expect(names).not.toMatch(/key|secret|token|password/);
  });

  it("sends an empty field as null and a filled one as it is", () => {
    const result = parse((form) => {
      form.invitations.templates.en = "64d1f3a2b7c8e9000a1b2c3d";
      form.invitations.senderName = "  Radhe Foods Team ";
      form.invitations.replyTo = "service@radhefoods.de";
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(toSettings(result.data).invitations).toMatchObject({
        templates: { en: "64d1f3a2b7c8e9000a1b2c3d", de: null },
        senderName: "Radhe Foods Team",
        replyTo: "service@radhefoods.de",
      });
    }
  });

  it("keeps the numbers inside what the API takes", () => {
    expect(
      problem((form) => {
        form.invitations.delayDays = "91";
      }, "invitations.delayDays"),
    ).toBe("Between 0 and 90.");
    expect(
      problem((form) => {
        form.invitations.repeatAfterDays = "366";
      }, "invitations.repeatAfterDays"),
    ).toBe("Between 0 and 365.");
    expect(
      problem((form) => {
        form.display.reviewCount = "0";
      }, "display.reviewCount"),
    ).toBe("Between 1 and 20.");
    expect(
      problem((form) => {
        form.display.cacheMinutes = "14";
      }, "display.cacheMinutes"),
    ).toBe("Between 15 and 1,440.");
  });

  it("refuses a reply address that is no address, and a long sender name", () => {
    expect(
      problem((form) => {
        form.invitations.replyTo = "service at radhefoods";
      }, "invitations.replyTo"),
    ).toBe("Enter an email address, or leave it empty for the company's.");
    expect(
      problem((form) => {
        form.invitations.senderName = "x".repeat(81);
      }, "invitations.senderName"),
    ).toBe("At most 80 characters.");
  });

  it("says what the days between two invitations mean", () => {
    expect(repeatMeaning("0")).toBe("Every delivered order is invited.");
    expect(repeatMeaning("30")).toMatch(/not invited again for 30 days/);
    expect(repeatMeaning("")).toBeNull();
  });
});

describe("the test invitation", () => {
  it("needs an address and a language; the name may stay empty", () => {
    expect(
      testInvitationSchema.safeParse({
        email: " me@radhefoods.de ",
        name: "",
        locale: "de",
      }),
    ).toMatchObject({
      success: true,
      data: { email: "me@radhefoods.de", name: "", locale: "de" },
    });
    expect(
      testInvitationSchema.safeParse({ email: "", name: "", locale: "en" })
        .success,
    ).toBe(false);
    expect(
      testInvitationSchema.safeParse({
        email: "not an address",
        name: "",
        locale: "en",
      }).success,
    ).toBe(false);
  });
});

describe("the domain of the lookup", () => {
  it("is read from what was pasted", () => {
    expect(cleanDomain(" https://www.RadheFoods.de/shop?x=1 ")).toBe(
      "www.radhefoods.de",
    );
    expect(cleanDomain("radhefoods.de")).toBe("radhefoods.de");
  });

  it("must be a domain name", () => {
    expect(DOMAIN.test("radhefoods.de")).toBe(true);
    expect(DOMAIN.test("radhefoods")).toBe(false);
    expect(DOMAIN.test("-radhe.de")).toBe(false);
    expect(DOMAIN.test("radhe foods.de")).toBe(false);
  });
});
