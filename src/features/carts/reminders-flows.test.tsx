// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type {
  CartAnalytics,
  CartListResult,
  CartReminderSettings,
  EmailPreview,
  EmailTestResult,
  SentCartReminder,
  ShoppingCart,
  ShoppingCartDetail,
} from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { CartAnalyticsView } from "./cart-analytics-view";
import { CartView } from "./cart-view";
import { CartsView } from "./carts-view";
import {
  reminderSettingsDefaults,
  reminderSettingsPatch,
  reminderSettingsSchema,
} from "./reminder-settings";

// The reminder emails of abandoned carts (47, since 2026-12-27), against
// the mock API: the settings with the preview and the test, the button
// "Send reminder" in the list and on the page of a cart, the box
// "Reminders", and the figures. Whether a reminder may go is the answer
// of the API everywhere: the panel only shows it.

const BASE = "/v1/admin/shopping-carts";
const SETTINGS = `${BASE}/reminders/settings`;

let api: TestApi;
const db = () => api.mock.db();
const writes = () => api.calls.filter((call) => call.method !== "GET");
const abandoned = async () =>
  (await api.request<CartListResult>("GET", `${BASE}?status=abandoned`)).items;
const detail = async (id: string) =>
  (await api.request<{ cart: ShoppingCartDetail }>("GET", `${BASE}/${id}`))
    .cart;
const settings = async () =>
  (await api.request<{ reminders: CartReminderSettings }>("GET", SETTINGS))
    .reminders;
const send = (id: string) =>
  api.request<{ reminder: SentCartReminder }>("POST", `${BASE}/${id}/reminder`);
const byReason = (carts: ShoppingCart[], reason: string | null) =>
  carts.find((cart) => cart.reminder.reason === reason)!;
/** The last 90 days, as a custom range of the dashboard. */
const day = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
const WIDE = `range=custom&from=${day(90)}&to=${day(0)}`;
const TABLE = "Abandoned Carts, the last changed first";
const QUESTION = "Send a reminder email to this customer?";

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the reminder emails of the mock", () => {
  it("answers the settings with the fixed rules and the words of the consent, and keeps what is left out", async () => {
    const saved = await settings();
    expect(saved).toMatchObject({
      automatic: false,
      afterHours: 24,
      rules: {
        automaticWindowHours: 48,
        manualGapHours: 24,
        linkDays: 30,
        attributionDays: 7,
      },
      // A yes to any version allows a reminder (2026-12-28).
      consent: {
        version: 3,
        coversFromVersion: 1,
        label: { en: "Marketing emails", de: "Marketing-E-Mails" },
      },
    });
    expect(saved.consent.text.en).toBe(
      "I agree to receive exclusive deals and special promotions. I can unsubscribe at any time.",
    );

    const put = (body: unknown) =>
      api.request<{ reminders: CartReminderSettings }>("PUT", SETTINGS, body);
    // A single language: the other one stays.
    const { reminders } = await put({ subject: { de: "  Noch da?  " } });
    expect(reminders.subject).toEqual({ en: saved.subject.en, de: "Noch da?" });
    expect(reminders.message).toEqual(saved.message);
    // The reminder must go before the record of the cart is deleted (90 days).
    db().shoppingCartSettings.retentionDays = 7;
    await expect(put({ afterHours: 168 })).rejects.toThrow(
      /A reminder must go before the record of the cart is deleted\./,
    );
    await expect(put({ afterHours: 0 })).rejects.toThrow(/VALIDATION_FAILED/);
    // An empty text counts as not sent (0.2): the saved one stays.
    expect((await put({ subject: { en: " " } })).reminders.subject.en).toBe(
      saved.subject.en,
    );
    expect(
      (await put({ automatic: true, afterHours: 167 })).reminders,
    ).toMatchObject({ automatic: true, afterHours: 167 });
    // The periods of the module show them, and their form leaves them alone.
    expect(db().shoppingCartSettings.reminders.afterHours).toBe(167);
  });

  it("previews with the texts that were sent, else the saved ones, and sends the test to the admin", async () => {
    const saved = await settings();
    const preview = (body: unknown) =>
      api.request<{ preview: EmailPreview }>(
        "POST",
        `${BASE}/reminders/preview`,
        body,
      );
    const stored = (await preview({ locale: "de" })).preview;
    expect(stored.subject).toBe(saved.subject.de);
    expect(stored.html).toContain("Zurück zu meinem Warenkorb");
    const typed = (
      await preview({
        locale: "en",
        subject: "Still <thinking>?",
        message: "Line one\nLine two",
      })
    ).preview;
    expect(typed.subject).toBe("Still <thinking>?");
    // Plain text: nothing of it is read as HTML.
    expect(typed.html).toContain("Still &lt;thinking&gt;?");
    expect(typed.html).toContain("Line one\nLine two");
    await expect(preview({ locale: "fr" })).rejects.toThrow(
      /VALIDATION_FAILED/,
    );
    // Nothing was saved by it.
    expect((await settings()).subject).toEqual(saved.subject);

    const test = (body: unknown) =>
      api.request<{ test: EmailTestResult }>(
        "POST",
        `${BASE}/reminders/test`,
        body,
      );
    expect((await test({ locale: "en" })).test.to).toBe("owner@radhefoods.de");
    expect(
      (await test({ locale: "de", to: " Nisha@Example.com " })).test.to,
    ).toBe("nisha@example.com");
    await expect(
      test({ locale: "en", to: "nobody@bounce.invalid" }),
    ).rejects.toThrow(/EMAIL_TEST_FAILED/);
  });

  it("queues a reminder for a cart that may get one, and refuses the next", async () => {
    const carts = await abandoned();
    const allowed = byReason(carts, null);
    expect(allowed.reminder).toEqual({ allowed: true, reason: null });
    expect(allowed.reminders).toEqual({
      count: 0,
      last: null,
      recovered: false,
    });

    const { reminder } = await send(allowed.id);
    expect(reminder).toMatchObject({
      kind: "manual",
      status: "queued",
      sentAt: null,
      reason: null,
    });
    // The queue takes it: the cart says so, and may not be reminded again.
    const after = await detail(allowed.id);
    expect(after.reminder).toEqual({
      allowed: false,
      reason: "reminded_recently",
    });
    expect(after.reminders.count).toBe(1);
    expect(after.reminders.items).toMatchObject([
      { id: reminder.id, kind: "manual", status: "sent" },
    ]);
    expect(after.reminders.items[0]!.adminId).toBeTruthy();
    expect(after.history.at(-1)!.type).toBe("reminder_sent");
    await expect(send(allowed.id)).rejects.toThrow(
      /409.*CART_REMINDER_NOT_ALLOWED.*"reason":"reminded_recently"/,
    );
    // The reason of the older words is gone: no cart answers it.
    expect(
      carts.some(
        (cart) => cart.reminder.reason === "consent_without_reminders",
      ),
    ).toBe(false);
    await expect(send(byReason(carts, "no_email").id)).rejects.toThrow(
      /"reason":"no_email"/,
    );
    await expect(send("0".repeat(24))).rejects.toThrow(
      /SHOPPING_CART_NOT_FOUND/,
    );
  });

  it("keeps the reminders of a cart, the oldest first, and what was held back with its sentence", async () => {
    const carts = await abandoned();
    const held = await detail(byReason(carts, "no_marketing_consent").id);
    expect(held.reminders.items).toMatchObject([
      {
        kind: "automatic",
        status: "skipped",
        sentAt: null,
        reason:
          "The yes to reminders by email is not in force any more (no_marketing_consent).",
      },
    ]);
    const reminded = byReason(carts, "reminded_recently");
    expect(reminded.reminders).toMatchObject({
      count: 1,
      last: { kind: "manual", status: "sent" },
      recovered: false,
    });
    const recovered = (
      await api.request<CartListResult>("GET", `${BASE}?status=recovered`)
    ).items.filter((cart) => cart.reminders.recovered);
    expect(recovered).toHaveLength(1);
    expect(recovered[0]!.reminders.last).toMatchObject({
      kind: "automatic",
      status: "sent",
    });
  });

  it("counts the reminders of a period, and credits a payment to one reminder", async () => {
    const { reminders } = await api.request<CartAnalytics>(
      "GET",
      `${BASE}/analytics?${WIDE}`,
    );
    expect(reminders).toMatchObject({
      sent: 2,
      queued: 0,
      failed: 0,
      skipped: 1,
      cartsReminded: 2,
      recoveredCarts: 1,
      recoveryRate: 50,
      attributionDays: 7,
      byKind: {
        automatic: { sent: 1, recoveredCarts: 1 },
        manual: { sent: 1, recoveredCarts: 0, recoveredRevenue: 0 },
      },
    });
    expect(reminders.recoveredRevenue).toBeGreaterThan(0);
    expect(reminders.byKind.automatic.recoveredRevenue).toBe(
      reminders.recoveredRevenue,
    );
  });

  it("reads with carts.read, sends with carts.manage, and saves with settings.manage", async () => {
    const allowed = byReason(await abandoned(), null);
    await api.signIn("viewer");
    await expect(settings()).resolves.toHaveProperty("rules");
    await expect(
      api.request("POST", `${BASE}/reminders/preview`, { locale: "en" }),
    ).resolves.toHaveProperty("preview");
    for (const [method, path, body] of [
      ["PUT", SETTINGS, { automatic: true }],
      ["POST", `${BASE}/reminders/test`, { locale: "en" }],
      ["POST", `${BASE}/${allowed.id}/reminder`, undefined],
    ] as const) {
      await expect(api.request(method, path, body)).rejects.toThrow(
        /ADMIN_PERMISSION_DENIED/,
      );
    }
  });
});

describe("the rules of the reminder form", () => {
  it("keeps the limits of the API, and sends only what changed", async () => {
    const saved = await settings();
    const values = reminderSettingsDefaults(saved);
    const parse = (input: unknown) => reminderSettingsSchema.safeParse(input);
    expect(parse(values).success).toBe(true);
    expect(parse({ ...values, afterHours: "0" }).success).toBe(false);
    expect(parse({ ...values, afterHours: "721" }).success).toBe(false);
    expect(parse({ ...values, afterHours: "720" }).success).toBe(true);
    expect(
      parse({ ...values, subject: { ...values.subject, de: " " } }).success,
    ).toBe(false);
    expect(
      parse({ ...values, subject: { ...values.subject, en: "x".repeat(151) } })
        .success,
    ).toBe(false);
    expect(
      parse({
        ...values,
        message: { ...values.message, en: "x".repeat(2001) },
      }).success,
    ).toBe(false);

    const same = reminderSettingsSchema.parse(values);
    expect(reminderSettingsPatch(same, saved)).toEqual({});
    expect(
      reminderSettingsPatch(
        {
          ...same,
          automatic: true,
          afterHours: 12,
          message: { ...same.message, de: "Neu" },
        },
        saved,
      ),
    ).toEqual({ automatic: true, afterHours: 12, message: { de: "Neu" } });
  });
});

describe("Send reminder in the list", () => {
  const button = (table: HTMLElement, cart: ShoppingCart) =>
    within(table).getByRole("button", {
      name: `Send reminder for ${cart.cartId}`,
    });

  it("is enabled only where the API allows it, else disabled with the reason as a hint", async () => {
    const carts = await abandoned();
    renderPanel(<CartsView status="abandoned" />, {
      path: "/shopping-carts/abandoned",
    });
    const table = await screen.findByRole("table", { name: TABLE });
    await within(table).findByRole("button", {
      name: `Send reminder for ${carts[0]!.cartId}`,
    });
    expect(button(table, byReason(carts, null))).toBeEnabled();
    for (const [reason, hint] of [
      ["no_email", "No email address is known for this cart"],
      [
        "no_marketing_consent",
        "The customer has not agreed to marketing emails",
      ],
      ["reminded_recently", "A reminder was sent in the last 24 hours"],
    ] as const) {
      const blocked = button(table, byReason(carts, reason));
      expect(blocked).toBeDisabled();
      expect(blocked.closest('[role="group"]')).toHaveAccessibleName(hint);
    }
    // The mark of a cart that has a reminder, with the last one as a hint.
    const reminded = byReason(carts, "reminded_recently");
    const row = within(table).getByRole("row", {
      name: new RegExp(reminded.cartId),
    });
    expect(within(row).getByText("1 reminder")).toBeInTheDocument();
    expect(
      within(row).getByText(/Last reminder: By hand, sent, /),
    ).toBeInTheDocument();
    const held = within(table).getByRole("row", {
      name: new RegExp(byReason(carts, "no_marketing_consent").cartId),
    });
    expect(
      within(held).getByText(/Last reminder: Automatic, not sent, /),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("asks once, sends the reminder, and asks the carts again", async () => {
    const allowed = byReason(await abandoned(), null);
    api.calls.length = 0;
    const { user } = renderPanel(<CartsView status="abandoned" />, {
      path: "/shopping-carts/abandoned",
    });
    const table = await screen.findByRole("table", { name: TABLE });
    await user.click(
      await within(table).findByRole("button", {
        name: `Send reminder for ${allowed.cartId}`,
      }),
    );
    const dialog = await screen.findByRole("alertdialog", { name: QUESTION });
    expect(within(dialog).getByText(allowed.cartId)).toBeInTheDocument();
    // Nothing leaves before the answer.
    expect(writes()).toEqual([]);
    await user.click(
      within(dialog).getByRole("button", { name: "Send reminder" }),
    );
    expect(await screen.findByText("Reminder queued")).toBeInTheDocument();
    expect(writes()).toMatchObject([
      { method: "POST", path: `${BASE}/${allowed.id}/reminder` },
    ]);
    // The answer of the API after it: reminded, and not again for now.
    await waitFor(() => expect(button(table, allowed)).toBeDisabled());
    expect(
      button(table, allowed).closest('[role="group"]'),
    ).toHaveAccessibleName("A reminder was sent in the last 24 hours");
    expect(
      within(
        within(table).getByRole("row", { name: new RegExp(allowed.cartId) }),
      ).getByText("1 reminder"),
    ).toBeInTheDocument();
  });

  it("shows the reason of the API when it refuses after all", async () => {
    const allowed = byReason(await abandoned(), null);
    const { user } = renderPanel(<CartsView status="abandoned" />, {
      path: "/shopping-carts/abandoned",
    });
    const table = await screen.findByRole("table", { name: TABLE });
    await user.click(
      await within(table).findByRole("button", {
        name: `Send reminder for ${allowed.cartId}`,
      }),
    );
    const dialog = await screen.findByRole("alertdialog", { name: QUESTION });
    // Meanwhile the recording was switched off: the page does not know yet.
    db().shoppingCartSettings.enabled = false;
    await user.click(
      within(dialog).getByRole("button", { name: "Send reminder" }),
    );
    expect(
      await screen.findByText("The reminder was not sent"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Cart recording is switched off"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(
      db().shoppingCarts.find((cart) => cart.id === allowed.id)!.reminders,
    ).toBeUndefined();
    // The list was asked again, and now has the answer of the API.
    await waitFor(() => expect(button(table, allowed)).toBeDisabled());
  });

  it("is on abandoned carts only, and not there without carts.manage", async () => {
    const carts = await abandoned();
    const first = renderPanel(<CartsView />, { path: "/shopping-carts" });
    const all = await screen.findByRole("table", {
      name: "All Carts, the last changed first",
    });
    await within(all).findAllByRole("button", { name: /^Send reminder for/ });
    expect(
      within(all).getAllByRole("button", { name: /^Send reminder for/ }),
    ).toHaveLength(carts.length);
    first.unmount();

    renderPanel(<CartsView status="abandoned" />, {
      path: "/shopping-carts/abandoned",
      permissions: ["carts.read"],
    });
    const table = await screen.findByRole("table", { name: TABLE });
    await within(table).findByText(carts[0]!.cartId);
    expect(
      screen.queryByRole("button", { name: /Send reminder/ }),
    ).not.toBeInTheDocument();
    expect(
      within(table).queryByRole("columnheader", { name: "Reminder" }),
    ).not.toBeInTheDocument();
    // The marks are part of reading.
    expect(within(table).getAllByText("1 reminder").length).toBeGreaterThan(0);
  });

  it("marks a cart whose payment is credited to a reminder", async () => {
    renderPanel(<CartsView status="recovered" />, {
      path: "/shopping-carts/recovered",
    });
    const table = await screen.findByRole("table", {
      name: "Recovered Carts, the last changed first",
    });
    expect(
      await within(table).findAllByText("Recovered by reminder"),
    ).toHaveLength(1);
  });
});

describe("the box Reminders of a cart", () => {
  const box = () =>
    screen.getByRole("heading", { name: "Reminders" }).closest("section")!;

  it("lists the reminders with kind, status, times and language, and says why no other may go", async () => {
    const reminded = byReason(await abandoned(), "reminded_recently");
    renderPanel(<CartView />, { params: { id: reminded.id } });
    await screen.findByRole("heading", { name: "Reminders" });
    const entries = within(
      within(box()).getByRole("list", { name: "Reminder emails" }),
    ).getAllByRole("listitem");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toHaveTextContent(/^By hand/);
    expect(entries[0]).toHaveTextContent("Sent");
    expect(entries[0]).toHaveTextContent(/Queued .*Sent /);
    expect(entries[0]).toHaveTextContent("German");
    expect(
      within(box()).getByText(
        "No reminder email may go: A reminder was sent in the last 24 hours.",
      ),
    ).toBeInTheDocument();
    expect(
      within(box()).getByRole("button", { name: "Send reminder" }),
    ).toBeDisabled();
    // The history says when the email left.
    expect(screen.getByText("Reminder email sent")).toBeInTheDocument();
  });

  it("shows a reminder that was held back with the sentence of the API", async () => {
    const held = byReason(await abandoned(), "no_marketing_consent");
    renderPanel(<CartView />, { params: { id: held.id } });
    await screen.findByRole("heading", { name: "Reminders" });
    const entry = within(box()).getByRole("listitem");
    expect(entry).toHaveTextContent(/^Automatic/);
    expect(entry).toHaveTextContent("Not sent");
    expect(entry).toHaveTextContent(
      "The yes to reminders by email is not in force any more (no_marketing_consent).",
    );
    expect(
      within(box()).getByText(
        "No reminder email may go: The customer has not agreed to marketing emails.",
      ),
    ).toBeInTheDocument();
  });

  it("sends the reminder after the question, and shows it in the box", async () => {
    const allowed = byReason(await abandoned(), null);
    api.calls.length = 0;
    const { user } = renderPanel(<CartView />, { params: { id: allowed.id } });
    await screen.findByRole("heading", { name: "Reminders" });
    expect(
      within(box()).getByText("No reminder email was sent for this cart."),
    ).toBeInTheDocument();
    expect(
      within(box()).getByText("A reminder email may go to this cart."),
    ).toBeInTheDocument();
    await user.click(
      within(box()).getByRole("button", { name: "Send reminder" }),
    );
    const dialog = await screen.findByRole("alertdialog", { name: QUESTION });
    await user.click(
      within(dialog).getByRole("button", { name: "Send reminder" }),
    );
    // The toasts of the tests before are still on the page.
    expect(
      (await screen.findAllByText("Reminder queued")).length,
    ).toBeGreaterThan(0);
    expect(writes()).toMatchObject([
      { method: "POST", path: `${BASE}/${allowed.id}/reminder` },
    ]);
    // The cart is read again: the reminder is in the box and in the history.
    const entry = await within(box()).findByRole("listitem");
    expect(entry).toHaveTextContent(/^By hand/);
    expect(await screen.findByText("Reminder email sent")).toBeInTheDocument();
    expect(
      within(box()).getByRole("button", { name: "Send reminder" }),
    ).toBeDisabled();
  });

  it("shows no button without carts.manage, and none on a cart that is not abandoned", async () => {
    const allowed = byReason(await abandoned(), null);
    const first = renderPanel(<CartView />, {
      params: { id: allowed.id },
      permissions: ["carts.read"],
    });
    await screen.findByRole("heading", { name: "Reminders" });
    expect(
      within(box()).getByText("A reminder email may go to this cart."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Send reminder" }),
    ).not.toBeInTheDocument();
    first.unmount();

    const active = (
      await api.request<CartListResult>("GET", `${BASE}?status=active`)
    ).items[0]!;
    renderPanel(<CartView />, { params: { id: active.id } });
    await screen.findByRole("heading", { name: "Reminders" });
    expect(
      screen.queryByRole("button", { name: "Send reminder" }),
    ).not.toBeInTheDocument();
    expect(within(box()).queryByText(/may go/)).not.toBeInTheDocument();
  });
});

describe("the reminders on the Cart Analytics page", () => {
  const section = () =>
    screen.getByRole("region", { name: "Abandoned Cart Reminders" });
  const field = (name: RegExp | string) =>
    within(section()).getByRole("textbox", { name });
  /** The subject or the message in one language: the subject comes first. */
  const text = (part: "Subject" | "Message", language: "English" | "German") =>
    within(section()).getAllByRole("textbox", { name: new RegExp(language) })[
      part === "Subject" ? 0 : 1
    ]!;
  const open = async (permissions?: string[]) => {
    const result = renderPanel(<CartAnalyticsView />, {
      path: `/shopping-carts/analytics?${WIDE}`,
      permissions,
    });
    await within(section()).findByRole("switch", {
      name: "Send reminders automatically",
    });
    return result;
  };

  it("shows the figures of the reminders, with the revenue as “Recovered by reminders”", async () => {
    const { reminders } = await api.request<CartAnalytics>(
      "GET",
      `${BASE}/analytics?${WIDE}`,
    );
    renderPanel(<CartAnalyticsView />, {
      path: `/shopping-carts/analytics?${WIDE}`,
    });
    const figures = within(
      await screen.findByRole("region", { name: "Reminder emails" }),
    );
    for (const [label, value] of [
      ["Reminders sent", String(reminders.sent)],
      ["Carts reminded", String(reminders.cartsReminded)],
      ["Recovered carts", String(reminders.recoveredCarts)],
      ["Recovered by reminders", formatMoney(reminders.recoveredRevenue)],
      ["Recovery rate", `${reminders.recoveryRate.toLocaleString("en")} %`],
    ] as const) {
      expect(figures.getAllByText(label)[0]!.parentElement).toHaveTextContent(
        value,
      );
    }
    const kinds = within(
      figures.getByRole("table", {
        name: "Automatic reminders against reminders sent by hand",
      }),
    );
    expect(kinds.getByRole("row", { name: /^Automatic/ })).toHaveTextContent(
      `Automatic${reminders.byKind.automatic.sent}${reminders.byKind.automatic.recoveredCarts}${formatMoney(reminders.byKind.automatic.recoveredRevenue)}`,
    );
    expect(kinds.getByRole("row", { name: /^By hand/ })).toHaveTextContent(
      `By hand${reminders.byKind.manual.sent}${reminders.byKind.manual.recoveredCarts}${formatMoney(0)}`,
    );
    expect(
      figures.getByText("Also queued in this period: 1 not sent."),
    ).toBeInTheDocument();
    expect(
      figures.getByText(
        "A paid order counts for the last reminder sent within 7 days before the payment, and only once.",
      ),
    ).toBeInTheDocument();
    // The tile of the carts keeps its own name and its own figure.
    expect(screen.getAllByText("Recovered revenue").length).toBeGreaterThan(0);
  });

  it("shows the settings with the rules and the words of the consent, and saves only what changed", async () => {
    const saved = await settings();
    const { user } = await open();
    expect(
      within(section()).getByRole("switch", {
        name: "Send reminders automatically",
      }),
    ).not.toBeChecked();
    expect(field(/Send after/)).toHaveValue("24");
    expect(text("Subject", "English")).toHaveValue(saved.subject.en);
    expect(text("Message", "German")).toHaveValue(saved.message.de);
    expect(section()).toHaveTextContent(
      "No automatic reminder goes to a cart that became due more than 48 hours ago",
    );
    expect(section()).toHaveTextContent(
      "By hand, a cart can be reminded at most once in 24 hours.",
    );
    expect(section()).toHaveTextContent(
      "The link back to the cart works for 30 days.",
    );
    expect(section()).toHaveTextContent(
      "Every customer with a yes to marketing emails in force can be reminded, whatever words they agreed to.",
    );
    expect(section()).not.toHaveTextContent(/agreed before|agree again/);
    // The heading above the box, then the words.
    expect(section()).toHaveTextContent(
      `${saved.consent.label!.en}“${saved.consent.text.en}”`,
    );

    await user.click(
      within(section()).getByRole("switch", {
        name: "Send reminders automatically",
      }),
    );
    await user.clear(field(/Send after/));
    await user.type(field(/Send after/), "12");
    await user.clear(text("Subject", "German"));
    await user.type(text("Subject", "German"), "Noch da?");
    api.calls.length = 0;
    await user.click(
      within(section()).getByRole("button", { name: "Save the reminders" }),
    );
    expect(
      await screen.findByText("Reminder settings saved"),
    ).toBeInTheDocument();
    expect(writes()).toEqual([
      {
        method: "PUT",
        path: SETTINGS,
        body: { automatic: true, afterHours: 12, subject: { de: "Noch da?" } },
      },
    ]);
    expect(db().shoppingCartSettings.reminders).toMatchObject({
      automatic: true,
      afterHours: 12,
      subject: { en: saved.subject.en, de: "Noch da?" },
    });
  });

  it("keeps the limits of the fields, and shows the sentence of the API about the retention", async () => {
    db().shoppingCartSettings.retentionDays = 7;
    const { user } = await open();
    await user.clear(field(/Send after/));
    await user.type(field(/Send after/), "721");
    await user.click(
      within(section()).getByRole("button", { name: "Save the reminders" }),
    );
    expect(
      await within(section()).findByText("Between 1 and 720."),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.clear(field(/Send after/));
    await user.type(field(/Send after/), "200");
    await user.click(
      within(section()).getByRole("button", { name: "Save the reminders" }),
    );
    expect(
      await within(section()).findByText(
        "A reminder must go before the record of the cart is deleted.",
      ),
    ).toBeInTheDocument();
    expect(db().shoppingCartSettings.reminders.afterHours).toBe(24);
  });

  it("previews the email with the texts of the form, saved or not, in the chosen language", async () => {
    const saved = await settings();
    const { user } = await open();
    await user.clear(text("Subject", "English"));
    await user.type(text("Subject", "English"), "Your basket misses you");
    api.calls.length = 0;
    await user.click(
      within(section()).getByRole("button", { name: "Preview" }),
    );
    const frame = await within(section()).findByTitle(
      "Preview of the reminder email in English",
    );
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame.getAttribute("srcdoc")).toContain("Your basket misses you");
    expect(writes()).toEqual([
      {
        method: "POST",
        path: `${BASE}/reminders/preview`,
        body: {
          locale: "en",
          subject: "Your basket misses you",
          message: saved.message.en,
        },
      },
    ]);

    // The other language: the open preview follows.
    await user.click(
      within(
        within(section()).getByRole("group", {
          name: "Language of the preview",
        }),
      ).getByRole("button", { name: "German" }),
    );
    const german = await within(section()).findByTitle(
      "Preview of the reminder email in German",
    );
    expect(german.getAttribute("srcdoc")).toContain(
      "Zurück zu meinem Warenkorb",
    );
    expect(writes().at(-1)!.body).toEqual({
      locale: "de",
      subject: saved.subject.de,
      message: saved.message.de,
    });
    // Nothing was saved by looking.
    expect(db().shoppingCartSettings.reminders.subject.en).toBe(
      saved.subject.en,
    );
  });

  it("sends the test email to the address of the field, and shows what the mail provider said", async () => {
    const saved = await settings();
    const { user } = await open();
    api.calls.length = 0;
    await user.click(
      within(section()).getByRole("button", { name: "Send test email" }),
    );
    expect(
      await within(section()).findByText("Sent to owner@radhefoods.de"),
    ).toBeInTheDocument();
    expect(writes()).toEqual([
      {
        method: "POST",
        path: `${BASE}/reminders/test`,
        body: {
          locale: "en",
          subject: saved.subject.en,
          message: saved.message.en,
        },
      },
    ]);

    await user.type(field("Send the test to"), "nobody@bounce.invalid");
    await user.click(
      within(section()).getByRole("button", { name: "Send test email" }),
    );
    expect(
      await within(section()).findByText(
        "The mail provider did not take the test email: Address nobody@bounce.invalid is on the suppression list.",
      ),
    ).toBeInTheDocument();
    expect(writes().at(-1)!.body).toMatchObject({
      to: "nobody@bounce.invalid",
    });
    expect(within(section()).queryByText(/^Sent to/)).not.toBeInTheDocument();
  });

  it("asks for the texts of the language before a preview or a test", async () => {
    const { user } = await open();
    await user.clear(text("Message", "English"));
    api.calls.length = 0;
    await user.click(
      within(section()).getByRole("button", { name: "Preview" }),
    );
    expect(
      await within(section()).findByText(
        "Write the subject and the message in English first.",
      ),
    ).toBeInTheDocument();
    await user.click(
      within(section()).getByRole("button", { name: "Send test email" }),
    );
    expect(writes()).toEqual([]);
  });

  it("can be read and previewed with carts.read; saving and the test need settings.manage", async () => {
    const { user } = await open(["carts.read"]);
    expect(
      within(section()).getByText(
        "Your role can read the settings, not change them.",
      ),
    ).toBeInTheDocument();
    expect(field(/Send after/)).toBeDisabled();
    expect(
      within(section()).getByRole("button", { name: "Save the reminders" }),
    ).toBeDisabled();
    expect(
      within(section()).getByRole("button", { name: "Send test email" }),
    ).toBeDisabled();
    expect(field("Send the test to")).toBeDisabled();
    await user.click(
      within(section()).getByRole("button", { name: "Preview" }),
    );
    expect(
      await within(section()).findByTitle(
        "Preview of the reminder email in English",
      ),
    ).toBeInTheDocument();
  });
});
