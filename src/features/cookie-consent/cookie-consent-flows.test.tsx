// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_CONSENT_ID } from "../../../mocks/modules/cookie-consent.ts";
import { CookieConsentSection } from "@/features/settings/cookie-consent-section";
import type {
  CookieConsentInput,
  CookieConsentRecord,
  CookieConsentSettings,
  CookieConsentStats,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import {
  cookieConsentDefaults,
  cookieConsentSchema,
  isConsentId,
  kindsSwitchedOn,
  toCookieConsentInput,
} from "./cookie-consent";

// Cookie consent (46), against the mock API: what the banner asks, the
// version that asks every visitor again, the figures and the records.

const BASE = "/v1/admin/cookie-consent";
const PAGE = "/settings/cookie-consent";

let api: TestApi;
const db = () => api.mock.db();
const put = (body: CookieConsentInput) =>
  api.request<{ cookieConsent: CookieConsentSettings }>("PUT", BASE, body);
const writes = () => api.calls.filter((call) => call.method !== "GET");

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the form of the cookie consent", () => {
  it("holds the settings as texts and sends them back whole, an empty German text included", () => {
    const saved = db().cookieConsent;
    const defaults = cookieConsentDefaults(saved);
    expect(defaults.renewAfterDays).toBe("180");
    const values = cookieConsentSchema.parse({
      ...defaults,
      required: {
        ...defaults.required,
        title: { en: " Needed ", de: "" },
      },
    });
    const input = toCookieConsentInput(values);
    expect(input.renewAfterDays).toBe(180);
    // The API removes the German text for an empty one.
    expect(input.required?.title).toEqual({ en: "Needed", de: "" });
    expect(input).not.toHaveProperty("version");
    expect(input).not.toHaveProperty("askAgain");

    expect(
      cookieConsentSchema.safeParse({ ...defaults, keepRecordsDays: "10" })
        .success,
    ).toBe(false);
    expect(
      cookieConsentSchema.safeParse({
        ...defaults,
        required: { ...defaults.required, title: { en: "", de: "Nötig" } },
      }).success,
    ).toBe(false);
  });

  it("knows which kinds are switched on that were off", () => {
    const saved = structuredClone(db().cookieConsent);
    saved.categories.marketing.enabled = false;
    const values = cookieConsentSchema.parse(cookieConsentDefaults(saved));
    expect(kindsSwitchedOn(saved, values)).toEqual([]);
    values.categories.marketing.enabled = true;
    expect(kindsSwitchedOn(saved, values)).toEqual(["marketing"]);
    // Switching a kind off asks nobody again.
    values.categories.marketing.enabled = false;
    values.categories.analytics.enabled = false;
    expect(kindsSwitchedOn(saved, values)).toEqual([]);
  });

  it("takes a UUID for a consent ID", () => {
    expect(isConsentId(DEMO_CONSENT_ID)).toBe(true);
    expect(isConsentId(` ${DEMO_CONSENT_ID.toUpperCase()} `)).toBe(true);
    expect(isConsentId("CRT-7K3M9QX2")).toBe(false);
  });
});

describe("the cookie consent of the mock", () => {
  it("keeps any part, and raises the version only when visitors must be asked again", async () => {
    const before = db().cookieConsent.version;
    const texts = await put({
      renewAfterDays: 90,
      categories: { marketing: { title: { en: "Ads", de: "" } } },
    });
    expect(texts.cookieConsent.version).toBe(before);
    expect(texts.cookieConsent.renewAfterDays).toBe(90);
    expect(texts.cookieConsent.categories.marketing.title).toEqual({
      en: "Ads",
    });
    // Switching a kind off asks nobody again.
    const off = await put({ categories: { marketing: { enabled: false } } });
    expect(off.cookieConsent.version).toBe(before);
    // Switching it on again does.
    const on = await put({ categories: { marketing: { enabled: true } } });
    expect(on.cookieConsent.version).toBe(before + 1);
    const again = await put({ askAgain: true });
    expect(again.cookieConsent.version).toBe(before + 2);

    await expect(put({ keepRecordsDays: 10 })).rejects.toThrow(
      /VALIDATION_FAILED/,
    );
    await expect(api.request("PUT", BASE, { version: 9 })).rejects.toThrow(
      /VALIDATION_FAILED/,
    );
  });

  it("counts a visitor once, with the last decision", async () => {
    const stats = await api.request<CookieConsentStats>(
      "GET",
      `${BASE}/stats?range=last_7_days`,
    );
    expect(stats.decisions).toBe(db().cookieConsents.length);
    expect(stats.visitors).toBe(stats.decisions - 1);
    const { acceptAll, declineAll, custom } = stats.actions;
    expect(acceptAll.count + declineAll.count + custom.count).toBe(
      stats.visitors,
    );
    expect(stats.categories.analytics.count).toBeGreaterThan(
      stats.categories.marketing.count,
    );
  });

  it("answers the records of a consent ID, the newest first", async () => {
    const { items } = await api.request<{ items: CookieConsentRecord[] }>(
      "GET",
      `${BASE}/records?consentId=${DEMO_CONSENT_ID}`,
    );
    expect(items.map((record) => record.action)).toEqual([
      "custom",
      "accept_all",
    ]);
    expect(items.map((record) => record.latest)).toEqual([true, false]);
    expect(items[0]!.choices).toEqual({
      required: true,
      personalization: false,
      marketing: false,
      analytics: true,
    });
    expect(items[0]!.valid).toBe(true);
    // Asking everybody again ends every earlier choice.
    await put({ askAgain: true });
    const after = await api.request<{ items: CookieConsentRecord[] }>(
      "GET",
      `${BASE}/records?consentId=${DEMO_CONSENT_ID}`,
    );
    expect(after.items[0]!.valid).toBe(false);

    await expect(
      api.request(
        "GET",
        `${BASE}/records?consentId=11111111-2222-4333-8444-555555555555`,
      ),
    ).rejects.toThrow(/COOKIE_CONSENT_NOT_FOUND/);
    await expect(
      api.request("GET", `${BASE}/records?consentId=nope`),
    ).rejects.toThrow(/VALIDATION_FAILED/);
  });

  it("needs settings.manage to save and analytics.read for the figures", async () => {
    await api.signIn("viewer");
    await expect(api.request("GET", BASE)).resolves.toHaveProperty(
      "cookieConsent",
    );
    await expect(put({ enabled: false })).rejects.toThrow(
      /ADMIN_PERMISSION_DENIED/,
    );
    await api.signIn("orders");
    await expect(api.request("GET", `${BASE}/stats`)).rejects.toThrow(
      /ADMIN_PERMISSION_DENIED/,
    );
  });
});

describe("the box “Cookie consent” of the Shop Settings", () => {
  const save = () =>
    screen.getByRole("button", { name: "Save the cookie consent" });

  it("shows the switches, texts, periods and the version, and saves a change at once", async () => {
    const { user } = renderPanel(<CookieConsentSection />, { path: PAGE });
    const days = await screen.findByRole("textbox", {
      name: /Ask again after/,
    });
    expect(days).toHaveValue("180");
    expect(
      screen.getByRole("textbox", { name: /Keep records for/ }),
    ).toHaveValue("1095");
    expect(
      screen.getByRole("switch", { name: "Show the cookie banner" }),
    ).toBeChecked();
    for (const kind of ["Personalization", "Marketing", "Analytics"]) {
      expect(
        screen.getByRole("switch", { name: `Offer ${kind}` }),
      ).toBeChecked();
    }
    // Required cookies have texts and no switch.
    const required = screen.getByRole("group", { name: "Required cookies" });
    expect(within(required).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(required).getByText("Always on")).toBeInTheDocument();
    expect(within(required).getAllByRole("textbox")).toHaveLength(4);
    expect(screen.getByText(/version 1/)).toBeInTheDocument();

    await user.clear(days);
    await user.type(days, "365");
    await user.click(save());
    await waitFor(() => expect(db().cookieConsent.renewAfterDays).toBe(365));
    // No kind was switched on: nobody is asked again, and nothing asked first.
    expect(db().cookieConsent.version).toBe(1);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]!.body).not.toHaveProperty("askAgain");
  });

  it("warns before it saves a kind that was off: every visitor is asked again", async () => {
    await put({ categories: { marketing: { enabled: false } } });
    api.calls.length = 0;
    const { user } = renderPanel(<CookieConsentSection />, { path: PAGE });
    const marketing = await screen.findByRole("switch", {
      name: "Offer Marketing",
    });
    expect(marketing).not.toBeChecked();
    await user.click(marketing);
    await user.click(save());

    const dialog = await screen.findByRole("alertdialog", {
      name: "Every visitor will be asked again",
    });
    expect(dialog).toHaveTextContent("You switch on Marketing, which was off.");
    // Nothing was saved yet.
    expect(writes()).toEqual([]);
    await user.click(
      within(dialog).getByRole("button", { name: "Save and ask again" }),
    );
    await waitFor(() =>
      expect(db().cookieConsent.categories.marketing.enabled).toBe(true),
    );
    expect(db().cookieConsent.version).toBe(2);
    expect(await screen.findByText(/version 2/)).toBeInTheDocument();
  });

  it("asks all visitors again behind a confirmation", async () => {
    const { user } = renderPanel(<CookieConsentSection />, { path: PAGE });
    await user.click(
      await screen.findByRole("button", { name: "Ask all visitors again" }),
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "Ask all visitors again?",
    });
    expect(writes()).toEqual([]);
    await user.click(
      within(dialog).getByRole("button", { name: "Ask all visitors again" }),
    );
    await waitFor(() => expect(db().cookieConsent.version).toBe(2));
    expect(writes()).toEqual([
      expect.objectContaining({
        method: "PUT",
        path: BASE,
        body: { askAgain: true },
      }),
    ]);
  });

  it("shows how visitors decided, with analytics.read only", async () => {
    const stats = await api.request<CookieConsentStats>("GET", `${BASE}/stats`);
    const view = renderPanel(<CookieConsentSection />, { path: PAGE });
    const visitors = (await screen.findByText("Visitors who decided"))
      .parentElement!;
    expect(visitors).toHaveTextContent(String(stats.visitors));
    const accepted = screen.getByText("Accepted all").closest("li")!;
    expect(accepted).toHaveTextContent(
      `${stats.actions.acceptAll.count} · ${stats.actions.acceptAll.share.toLocaleString("en")} %`,
    );
    view.unmount();

    api.calls.length = 0;
    renderPanel(<CookieConsentSection />, {
      path: PAGE,
      permissions: ["settings.read"],
    });
    await screen.findByRole("textbox", { name: /Ask again after/ });
    expect(screen.queryByText("Visitors who decided")).not.toBeInTheDocument();
    expect(
      api.calls.filter((call) => call.path.startsWith(`${BASE}/stats`)),
    ).toEqual([]);
    // Reading only: the form is locked and the button says why.
    expect(save()).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Ask all visitors again" }),
    ).toBeDisabled();
  });

  it("looks up the records of a consent ID", async () => {
    const { user } = renderPanel(<CookieConsentSection />, { path: PAGE });
    const field = await screen.findByRole("textbox", { name: "Consent ID" });
    const lookUp = screen.getByRole("button", { name: "Look up" });

    // Not a UUID: said here, nothing is asked.
    await user.type(field, "CRT-7K3M9QX2");
    await user.click(lookUp);
    expect(await screen.findByText(/A consent ID looks like/)).toBeVisible();
    expect(
      api.calls.filter((call) => call.path.startsWith(`${BASE}/records`)),
    ).toEqual([]);

    await user.clear(field);
    await user.type(field, DEMO_CONSENT_ID);
    await user.click(lookUp);
    const table = await screen.findByRole("table", {
      name: new RegExp(`2 decisions under ${DEMO_CONSENT_ID}`),
    });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent("Chose by kind");
    expect(rows[1]).toHaveTextContent("Counts");
    expect(rows[2]).toHaveTextContent("Accepted all");

    await user.clear(field);
    await user.type(field, "11111111-2222-4333-8444-555555555555");
    await user.click(lookUp);
    expect(
      await screen.findByText("Nothing is recorded under this ID"),
    ).toBeInTheDocument();
  });
});
