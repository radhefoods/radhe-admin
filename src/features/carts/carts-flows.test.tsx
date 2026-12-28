// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ShoppingCartsSection } from "@/features/settings/shopping-carts-section";
import type {
  CartAnalytics,
  CartListResult,
  ShoppingCartDetail,
  ShoppingCartSettings,
} from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { CartAnalyticsView } from "./cart-analytics-view";
import { CartView } from "./cart-view";
import {
  DEVICE_LABEL,
  cartEventText,
  cartFilterProblem,
  cartFiltersOf,
  durationText,
  hourLabel,
  kindLabel,
  lastReminderText,
  minutesText,
  reminderHint,
  reminderOutcome,
  reminderStatus,
  valueBandLabel,
  weekdayLabel,
  type CartFilterState,
} from "./carts";
import { CartsView } from "./carts-view";

// Shopping Carts (47), against the mock API: the one list behind every
// view with its counts, filters and pages; one cart in full; the figures
// of a period; and the periods of the module in the Shop Settings. The
// reminder emails of abandoned carts have their own file
// (`reminders-flows.test.tsx`).

const BASE = "/v1/admin/shopping-carts";

let api: TestApi;
const db = () => api.mock.db();
const list = (query = "") =>
  api.request<CartListResult>("GET", `${BASE}${query}`);
const detail = async (id: string) =>
  (await api.request<{ cart: ShoppingCartDetail }>("GET", `${BASE}/${id}`))
    .cart;
const writes = () => api.calls.filter((call) => call.method !== "GET");
/** The last 90 days, as a custom range of the dashboard. */
const day = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
const WIDE = `range=custom&from=${day(90)}&to=${day(0)}`;

const empty: CartFilterState = {
  search: "",
  customerType: undefined,
  from: "",
  to: "",
  productId: undefined,
  categoryId: undefined,
  brand: "",
  min: "",
  max: "",
  device: undefined,
  os: undefined,
  browser: undefined,
  source: undefined,
  language: undefined,
  step: undefined,
};

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the rules of the cart pages", () => {
  it("sends the days of creation only as a pair, and the value in cents", () => {
    expect(cartFilterProblem(empty)).toBeNull();
    expect(cartFilterProblem({ ...empty, from: "2026-12-01" })).toMatch(
      /both days/,
    );
    expect(
      cartFilterProblem({ ...empty, from: "2026-12-05", to: "2026-12-01" }),
    ).toMatch(/after the last day/);
    expect(cartFilterProblem({ ...empty, min: "abc" })).toMatch(/euros/);
    expect(cartFilterProblem({ ...empty, min: "50", max: "20" })).toMatch(
      /above the highest/,
    );

    expect(
      cartFiltersOf(
        {
          ...empty,
          search: "CRT-7K",
          customerType: "guest",
          from: "2026-12-01",
          to: "2026-12-05",
          min: "12,50",
          max: "80",
          brand: "TRS",
        },
        "abandoned",
      ),
    ).toEqual({
      status: "abandoned",
      customerType: "guest",
      from: "2026-12-01",
      to: "2026-12-05",
      productId: undefined,
      categoryId: undefined,
      brand: "TRS",
      minValue: 1250,
      maxValue: 8000,
      search: "CRT-7K",
    });
  });

  it("puts the history and the reminder into words", () => {
    const product = {
      productId: "p",
      name: { en: "Basmati Rice", de: "Basmatireis" },
      brand: "TRS",
      image: null,
      variantId: "v",
      sku: "RICE-5",
      packSize: { value: 5, unit: "kg" as const },
    };
    expect(
      cartEventText({
        at: "2026-12-20T10:00:00.000Z",
        type: "quantity_changed",
        product,
        quantity: 3,
        previousQuantity: 2,
      }),
    ).toEqual({
      title: "Changed the quantity of Basmati Rice · 5 kg",
      note: "From 2 to 3",
    });
    expect(
      cartEventText({
        at: "2026-12-20T10:00:00.000Z",
        type: "converted",
        orderNumber: "RF-10042",
      }),
    ).toEqual({ title: "Order paid", note: "Order RF-10042" });
    // A product that was deleted keeps its place in the history.
    expect(
      cartEventText({
        at: "2026-12-20T10:00:00.000Z",
        type: "removed",
        product: { ...product, name: null, packSize: null },
        quantity: 0,
        previousQuantity: 2,
      }).title,
    ).toBe("Removed Deleted product");
    // A word a newer API may send is shown, made readable.
    expect(
      cartEventText({ at: "2026-12-20T10:00:00.000Z", type: "saved_for_later" })
        .title,
    ).toBe("Saved for later");

    expect(
      cartEventText({ at: "2026-12-27T09:00:02.000Z", type: "reminder_sent" }),
    ).toEqual({ title: "Reminder email sent" });

    // The reason of the API as a hint; one the panel does not know as its name.
    // Gone from the API on 2026-12-28: no text of its own any more.
    expect(reminderHint("consent_without_reminders")).toBe(
      "consent_without_reminders",
    );
    expect(reminderHint("reminded_recently")).toBe(
      "A reminder was sent in the last 24 hours",
    );
    expect(reminderHint("nothing_to_order")).toBe(
      "No product of this cart can be ordered any more",
    );
    expect(reminderHint("account_on_hold")).toBe("account_on_hold");
    expect(reminderStatus("queued").label).toBe("Waiting");
    expect(reminderStatus("skipped").label).toBe("Not sent");
    expect(reminderStatus("bounced")).toEqual({
      label: "bounced",
      tone: "neutral",
    });
    expect(
      lastReminderText({
        at: "2026-12-27T09:00:00.000Z",
        kind: "manual",
        status: "sent",
        sentAt: "2026-12-27T09:00:02.000Z",
      }),
    ).toMatch(/^By hand, sent, 27 Dec 2026/);
    // What to say after sending: the status of the answer.
    expect(reminderOutcome({ status: "queued", reason: null })).toMatchObject({
      ok: true,
      title: "Reminder queued",
    });
    expect(
      reminderOutcome({
        status: "skipped",
        reason: "The cart was paid for before the reminder left.",
      }),
    ).toEqual({
      ok: false,
      title: "The reminder was not sent",
      text: "The cart was paid for before the reminder left.",
    });
    expect(minutesText(30)).toBe("30 minutes");
    expect(minutesText(60)).toBe("1 hour");
    expect(minutesText(150)).toBe("2 hours 30 minutes");
  });

  it("puts the visit into words, and shows what it does not know as the API names it", () => {
    const at = "2026-12-27T10:00:00.000Z";
    expect(cartEventText({ at, type: "checkout_viewed" }).title).toBe(
      "Checkout page opened",
    );
    expect(
      cartEventText({ at, type: "discount_accepted", code: "WELCOME10" }).title,
    ).toBe("Discount code WELCOME10 accepted");
    expect(
      cartEventText({
        at,
        type: "discount_refused",
        code: "OLD5",
        reason: "expired",
      }).title,
    ).toBe("Discount code OLD5 refused: the code has expired");
    // A reason that came later is shown as it is.
    expect(
      cartEventText({
        at,
        type: "discount_refused",
        code: "OLD5",
        reason: "region_blocked",
      }).title,
    ).toBe("Discount code OLD5 refused: region_blocked");
    expect(
      cartEventText({ at, type: "discount_removed", code: "OLD5" }).title,
    ).toBe("Discount code OLD5 removed");
    expect(
      cartEventText({
        at,
        type: "out_of_stock",
        product: {
          productId: "p",
          name: { en: "Basmati Rice", de: "Basmatireis" },
          brand: "TRS",
          image: null,
          variantId: "v",
          sku: "RICE-5",
          packSize: { value: 5, unit: "kg" },
        },
        quantity: 2,
      }).title,
    ).toBe("Basmati Rice · 5 kg was sold out");

    expect(kindLabel(DEVICE_LABEL, "mobile")).toBe("Mobile");
    expect(kindLabel(DEVICE_LABEL, "unknown")).toBe("Not known");
    expect(kindLabel(DEVICE_LABEL, "watch")).toBe("watch");
    // The borders of a band are the API's, in cents.
    expect(valueBandLabel({ key: "under_25", from: 0, to: 2500 })).toBe(
      "Under €25",
    );
    expect(valueBandLabel({ key: "25_to_50", from: 2500, to: 5000 })).toBe(
      "€25 to €50",
    );
    expect(valueBandLabel({ key: "over_100", from: 10_000, to: null })).toBe(
      "€100 and more",
    );
    expect(durationText(45)).toBe("45 minutes");
    expect(durationText(95)).toBe("1 hour 35 minutes");
    expect(durationText(3 * 1440 + 125)).toBe("3 days 2 hours");
    expect(durationText(1440 + 23 * 60 + 40)).toBe("2 days");
    expect(weekdayLabel(1)).toBe("Mon");
    expect(weekdayLabel(7)).toBe("Sun");
    expect(hourLabel(9)).toBe("09:00");

    expect(
      cartFiltersOf(
        {
          ...empty,
          device: "mobile",
          os: "android",
          browser: "chrome",
          source: "email",
          language: "de",
          step: "checkout",
        },
        undefined,
      ),
    ).toMatchObject({
      device: "mobile",
      os: "android",
      browser: "chrome",
      source: "email",
      language: "de",
      step: "checkout",
    });
  });
});

describe("the carts of the mock", () => {
  it("answers one list for every view, with the counts of the tabs on the first page", async () => {
    const all = await list();
    const counts = all.counts!;
    expect(counts.total).toBe(db().shoppingCarts.length);
    expect(
      counts.active + counts.inactive + counts.abandoned + counts.converted,
    ).toBe(counts.total);
    // Every state of the module is in the demo data.
    for (const key of [
      "active",
      "inactive",
      "abandoned",
      "converted",
      "recovered",
    ] as const) {
      expect(counts[key]).toBeGreaterThan(0);
    }
    // The last changed first.
    const moments = all.items.map((cart) => cart.lastActivityAt);
    expect(moments).toEqual([...moments].sort().reverse());

    const abandoned = await list("?status=abandoned");
    expect(abandoned.items).toHaveLength(counts.abandoned);
    expect(abandoned.items.every((cart) => cart.status === "abandoned")).toBe(
      true,
    );
    // The counts match the other filters, whatever `status` asks for.
    expect(abandoned.counts).toEqual(counts);

    const recovered = await list("?status=recovered");
    expect(recovered.items).toHaveLength(counts.recovered);
    expect(
      recovered.items.every(
        (cart) => cart.recovered && cart.status === "converted",
      ),
    ).toBe(true);
  });

  it("pages by cursor, without the counts after the first page", async () => {
    const first = await list("?limit=2");
    expect(first.items).toHaveLength(2);
    expect(first.counts).toBeDefined();
    const second = await list(
      `?limit=2&cursor=${encodeURIComponent(first.nextCursor!)}`,
    );
    expect(second.counts).toBeUndefined();
    expect(second.items.map((cart) => cart.id)).not.toContain(
      first.items[0]!.id,
    );
  });

  it("filters by customer type, value, search and the days of creation, and sorts", async () => {
    const guests = await list("?customerType=guest");
    expect(guests.items.length).toBeGreaterThan(0);
    expect(guests.items.every((cart) => cart.customerType === "guest")).toBe(
      true,
    );
    expect(guests.counts!.total).toBe(guests.items.length);

    const byValue = await list("?sort=value:desc");
    const totals = byValue.items.map((cart) => cart.totals.total);
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
    const dearest = totals[0]!;
    const dear = await list(`?minValue=${dearest}`);
    expect(dear.items.every((cart) => cart.totals.total >= dearest)).toBe(true);

    const one = byValue.items[0]!;
    const byId = await list(`?search=${one.cartId.slice(0, 8)}`);
    expect(byId.items.map((cart) => cart.cartId)).toContain(one.cartId);
    const withOrder = byValue.items.find((cart) => cart.checkout.orderNumber)!;
    const byOrder = await list(`?search=${withOrder.checkout.orderNumber}`);
    expect(byOrder.items.map((cart) => cart.id)).toContain(withOrder.id);

    await expect(list("?from=2026-12-01")).rejects.toThrow(
      /ANALYTICS_RANGE_INVALID/,
    );
  });

  it("answers a visitor without a customer, and a guest as the order names them", async () => {
    const { items } = await list();
    const visitor = items.find((cart) => cart.customer === null)!;
    expect(visitor.customerType).toBe("guest");
    expect(visitor.marketingConsent).toBeNull();
    expect(visitor.checkout.status).toBe("not_started");
    const guest = items.find(
      (cart) => cart.customerType === "guest" && cart.customer !== null,
    )!;
    expect(guest.customer!.id).toBeNull();
    expect(guest.checkout.orderNumber).not.toBeNull();
  });

  it("says what is known of the visit, and null where the record does not say", async () => {
    const { items } = await list("?limit=100");
    for (const cart of items) {
      expect(["cart", "checkout", "payment", "paid"]).toContain(cart.step);
      expect(cart.checkout).toHaveProperty("viewedAt");
    }
    expect(
      items
        .filter((cart) => cart.status === "converted")
        .every((cart) => cart.step === "paid"),
    ).toBe(true);
    // A record from before 27 December 2026 says nothing about its visit.
    const old = items.find((cart) => cart.client === null)!;
    expect(old).toMatchObject({
      language: null,
      source: null,
      campaign: null,
      customerKind: null,
      discount: null,
      freeDelivery: null,
      stockIssueAt: null,
    });
    // Without a yes to analytics the device is known and the source is not.
    expect(
      items.some((cart) => cart.client !== null && cart.source === null),
    ).toBe(true);
    const tagged = items.find((cart) => cart.campaign?.name === "diwali 2026")!;
    expect(tagged.source).toBe("email");
    expect(tagged.campaign).toEqual({
      source: "newsletter",
      medium: "email",
      name: "diwali 2026",
    });
    // A visitor is neither a new nor a returning customer.
    expect(
      items
        .filter((cart) => cart.customer === null)
        .every((cart) => cart.customerKind === null),
    ).toBe(true);

    const refused = items.find((cart) => cart.discount?.reason === "expired")!;
    expect(refused.discount).toEqual({
      code: "OLD5",
      outcome: "refused",
      reason: "expired",
    });
    const history = (await detail(refused.id)).history;
    expect(history.find((event) => event.type === "discount_refused")).toEqual(
      expect.objectContaining({ code: "OLD5", reason: "expired" }),
    );
    const soldOut = items.find((cart) => cart.stockIssueAt !== null)!;
    expect(
      (await detail(soldOut.id)).history.find(
        (event) => event.type === "out_of_stock",
      ),
    ).toHaveProperty("product");
  });

  it("filters by device, source, language, step, system and browser, and refuses a value it does not know", async () => {
    const all = (await list("?limit=100")).items;
    const checks: [string, (cart: (typeof all)[number]) => boolean][] = [
      ["device=mobile", (cart) => cart.client?.device === "mobile"],
      ["source=email", (cart) => cart.source === "email"],
      ["language=de", (cart) => cart.language === "de"],
      ["step=checkout", (cart) => cart.step === "checkout"],
      ["os=ios", (cart) => cart.client?.os === "ios"],
      ["browser=safari", (cart) => cart.client?.browser === "safari"],
    ];
    for (const [query, matches] of checks) {
      const found = await list(`?${query}&limit=100`);
      expect(found.items.length).toBeGreaterThan(0);
      expect(found.items.map((cart) => cart.id).sort()).toEqual(
        all
          .filter(matches)
          .map((cart) => cart.id)
          .sort(),
      );
      // The numbers of the tabs follow the filter.
      expect(found.counts!.total).toBe(found.items.length);
    }
    for (const query of ["device=watch", "step=basket", "source=tv"]) {
      await expect(list(`?${query}`)).rejects.toThrow(/VALIDATION_FAILED/);
    }
  });

  it("counts the same carts by what is known of their visit", async () => {
    const figures = await api.request<CartAnalytics>(
      "GET",
      `${BASE}/analytics?${WIDE}`,
    );
    const { insights, counts } = figures;
    // Every step counts the carts that reached it.
    expect(insights.funnel.map((step) => step.step)).toEqual([
      "cart",
      "checkout",
      "payment",
      "paid",
    ]);
    expect(insights.funnel[0]).toMatchObject({
      carts: counts.total,
      share: 100,
      fromPrevious: null,
    });
    expect(insights.funnel[3]!.carts).toBe(counts.converted);
    const reached = insights.funnel.map((step) => step.carts);
    expect(reached).toEqual([...reached].sort((a, b) => b - a));

    const sum = (rows: { carts: number }[]) =>
      rows.reduce((total, row) => total + row.carts, 0);
    for (const rows of [
      insights.devices,
      insights.operatingSystems,
      insights.browsers,
      insights.languages,
      insights.sources,
      insights.customers,
      insights.valueBands,
      insights.freeDelivery,
      insights.stockIssue,
      insights.discounts,
    ]) {
      expect(sum(rows)).toBe(counts.total);
    }
    // A record that does not say counts as `unknown`.
    expect(insights.devices.some((row) => row.key === "unknown")).toBe(true);
    expect(insights.sources.some((row) => row.key === "unknown")).toBe(true);
    // Only carts of a tagged link have a campaign.
    expect(insights.campaigns.map((row) => row.key)).toContain("diwali 2026");
    expect(sum(insights.campaigns)).toBeLessThan(counts.total);
    // The fixed lists name a key with no carts too.
    expect(insights.valueBands.map((band) => [band.from, band.to])).toEqual([
      [0, 2500],
      [2500, 5000],
      [5000, 7500],
      [7500, 10_000],
      [10_000, null],
    ]);
    expect(insights.freeDelivery.map((row) => row.key)).toEqual([
      "reached",
      "not_reached",
      "unknown",
    ]);
    expect(insights.stockIssue.map((row) => row.key)).toEqual(["yes", "no"]);
    expect(insights.discounts.map((row) => row.key)).toEqual([
      "accepted",
      "refused",
      "none",
    ]);
    expect(insights.discountCodes.find((row) => row.code === "OLD5")).toEqual({
      code: "OLD5",
      carts: 1,
      accepted: 0,
      refused: 1,
      converted: 0,
    });
    expect(insights.weekdays.map((row) => row.weekday)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(insights.hours).toHaveLength(24);
    expect(sum(insights.weekdays)).toBe(counts.total);
    expect(sum(insights.hours)).toBe(counts.total);
    expect(insights.timeToBuy.carts).toBe(counts.converted);
    expect(sum(insights.timeToBuy.bands)).toBe(counts.converted);
    expect(insights.timeToBuy.bands.map((band) => band.key)).toEqual([
      "within_1_hour",
      "within_1_day",
      "within_3_days",
      "longer",
    ]);

    // `customerType` narrows the insights like the other figures.
    const guests = await api.request<CartAnalytics>(
      "GET",
      `${BASE}/analytics?${WIDE}&customerType=guest`,
    );
    expect(guests.insights.funnel[0]!.carts).toBe(guests.counts.total);
    expect(guests.insights.customers.map((row) => row.key)).toEqual(["guest"]);
  });

  it("answers one cart with its products, its history from the oldest, and the reminder", async () => {
    const { items } = await list("?status=abandoned");
    const carts = await Promise.all(items.map((cart) => detail(cart.id)));
    for (const cart of carts) {
      expect(cart.items.length).toBe(cart.lines);
      expect(cart.history[0]!.type).toBe("created");
      const moments = cart.history.map((event) => event.at);
      expect(moments).toEqual([...moments].sort());
    }
    // Abandoned, a confirmed address, a yes to marketing emails: allowed.
    const allowed = carts.find((cart) => cart.reminder.allowed)!;
    expect(allowed.customer).not.toBeNull();
    expect(allowed.marketingConsent).toBe(true);
    // Every answer about an abandoned cart is in the demo data.
    expect(new Set(carts.map((cart) => cart.reminder.reason))).toEqual(
      new Set([null, "no_email", "no_marketing_consent", "reminded_recently"]),
    );
    // Every yes in force allows a reminder, whichever words it was given to.
    for (const cart of carts.filter((found) => found.reminder.allowed)) {
      expect(cart.marketingConsent).toBe(true);
    }
    expect(
      carts.filter((found) => found.reminder.allowed).length,
    ).toBeGreaterThan(1);
    const active = (await list("?status=active")).items[0]!;
    expect((await detail(active.id)).reminder).toEqual({
      allowed: false,
      reason: "not_abandoned",
    });

    await expect(detail("0".repeat(24))).rejects.toThrow(
      /SHOPPING_CART_NOT_FOUND/,
    );
  });

  it("counts the carts of a period by what they count as now", async () => {
    const figures = await api.request<CartAnalytics>(
      "GET",
      `${BASE}/analytics?${WIDE}`,
    );
    const { counts, customerTypes } = figures;
    expect(counts.total).toBeGreaterThan(0);
    expect(customerTypes.registered.counts.total).toBe(
      counts.total - customerTypes.guest.counts.total,
    );
    expect(figures.periods).toEqual({
      inactiveAfterMinutes: 30,
      abandonedAfterHours: 24,
      retentionDays: 90,
    });
    expect(figures.products.added.length).toBeGreaterThan(0);
    expect(figures.products.added[0]).toHaveProperty("times");
    expect(figures.products.abandoned[0]).not.toHaveProperty("times");

    const guests = await api.request<CartAnalytics>(
      "GET",
      `${BASE}/analytics?${WIDE}&customerType=guest`,
    );
    expect(guests.counts.total).toBe(customerTypes.guest.counts.total);
  });

  it("keeps periods that fit each other, and says which rule was broken", async () => {
    const put = (body: Partial<ShoppingCartSettings>) =>
      api.request<{ shoppingCarts: ShoppingCartSettings }>(
        "PUT",
        `${BASE}/settings`,
        body,
      );
    await expect(put({ inactiveAfterMinutes: 1440 })).rejects.toThrow(
      /A cart must become inactive before it is abandoned\./,
    );
    await expect(
      put({ abandonedAfterHours: 720, retentionDays: 30 }),
    ).rejects.toThrow(
      /A cart must be kept longer than it takes to be abandoned\./,
    );
    await expect(put({ retentionDays: 3 })).rejects.toThrow(
      /VALIDATION_FAILED/,
    );
    // Any part: what is left out stays, and the reminders are left alone.
    const { shoppingCarts } = await put({ abandonedAfterHours: 2 });
    expect(shoppingCarts).toEqual({
      enabled: true,
      inactiveAfterMinutes: 30,
      abandonedAfterHours: 2,
      retentionDays: 90,
      reminders: expect.objectContaining({ automatic: false, afterHours: 24 }),
    });
    // The periods count at once, for every cart.
    const quiet = db().shoppingCarts.find(
      (cart) => cart.open && cart.units > 0 && cart.events.length > 1,
    )!;
    quiet.lastActivityAt = new Date(Date.now() - 3 * 3600_000).toISOString();
    expect((await detail(quiet.id)).status).toBe("abandoned");
  });

  it("opens with carts.read, and saves the periods with settings.manage only", async () => {
    await api.signIn("viewer");
    await expect(list()).resolves.toHaveProperty("counts");
    await expect(
      api.request("PUT", `${BASE}/settings`, { enabled: false }),
    ).rejects.toThrow(/ADMIN_PERMISSION_DENIED/);
    // The order manager of the demo data has no `carts.read`.
    await api.signIn("orders");
    await expect(list()).rejects.toThrow(/ADMIN_PERMISSION_DENIED/);
  });
});

describe("the list of the carts", () => {
  it("shows every cart with the counts on the tabs, and links a cart to its page", async () => {
    const { counts, items } = await list();
    renderPanel(<CartsView />, { path: "/shopping-carts" });
    const table = await screen.findByRole("table", {
      name: "All Carts, the last changed first",
    });
    const first = items[0]!;
    const link = await within(table).findByRole("link", {
      name: first.cartId,
    });
    expect(link).toHaveAttribute("href", `/shopping-carts/${first.id}`);
    expect(within(table).getAllByRole("row")).toHaveLength(items.length + 1);
    // A visitor who has not reached the checkout has no name.
    expect(within(table).getAllByText("Visitor").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Recovered")).toHaveLength(
      counts!.recovered,
    );

    const tabs = within(
      screen.getByRole("navigation", { name: "Views of the carts" }),
    );
    await waitFor(() =>
      expect(tabs.getByRole("link", { name: /^All/ })).toHaveTextContent(
        `All${counts!.total}`,
      ),
    );
    expect(tabs.getByRole("link", { name: /^All/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(tabs.getByRole("link", { name: /^Abandoned/ })).toHaveAttribute(
      "href",
      "/shopping-carts/abandoned",
    );
    expect(tabs.getByRole("link", { name: /^Abandoned/ })).toHaveTextContent(
      `Abandoned${counts!.abandoned}`,
    );
    expect(
      tabs.getAllByRole("link").map((entry) => entry.getAttribute("href")),
    ).toEqual([
      "/shopping-carts",
      "/shopping-carts/active",
      "/shopping-carts/inactive",
      "/shopping-carts/abandoned",
      "/shopping-carts/converted",
      "/shopping-carts/recovered",
    ]);
  });

  it("asks for the status of its view, and keeps the filters of the address", async () => {
    const { counts } = await list();
    api.calls.length = 0;
    renderPanel(<CartsView status="abandoned" />, {
      path: "/shopping-carts/abandoned?customerType=registered",
    });
    const table = await screen.findByRole("table", {
      name: "Abandoned Carts, the last changed first",
    });
    await waitFor(() =>
      expect(api.calls.map((call) => call.path)).toContain(
        `${BASE}?status=abandoned&customerType=registered&limit=25`,
      ),
    );
    await waitFor(() =>
      expect(within(table).getAllByText("Abandoned").length).toBeGreaterThan(0),
    );
    expect(within(table).queryByText("Visitor")).not.toBeInTheDocument();
    expect(within(table).getAllByRole("row").length).toBeLessThanOrEqual(
      counts!.abandoned + 1,
    );
    // The tabs carry the filters on to the other views.
    expect(
      within(
        screen.getByRole("navigation", { name: "Views of the carts" }),
      ).getByRole("link", { name: /^Converted/ }),
    ).toHaveAttribute(
      "href",
      "/shopping-carts/converted?customerType=registered",
    );
  });

  it("shows the device, the source and the step of a cart, and a dash where the record does not say", async () => {
    const { items } = await list();
    renderPanel(<CartsView />, { path: "/shopping-carts" });
    const table = await screen.findByRole("table", {
      name: "All Carts, the last changed first",
    });
    const tagged = items.find(
      (cart) => cart.source === "email" && cart.step === "checkout",
    )!;
    expect(tagged.client?.device).toBe("mobile");
    const row = (
      await within(table).findByRole("link", { name: tagged.cartId })
    ).closest("tr")!;
    expect(within(row).getByText("Mobile")).toBeInTheDocument();
    expect(within(row).getByText("Email")).toBeInTheDocument();
    expect(within(row).getByText("Checkout")).toBeInTheDocument();

    // A record from before the visit was kept: a dash, never an error.
    const old = items.find((cart) => cart.client === null)!;
    const oldRow = within(table)
      .getByRole("link", { name: old.cartId })
      .closest("tr")!;
    expect(
      within(oldRow).getByText("Device and source not known"),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", {
        name: "Customer, device and source",
      }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", { name: "Status and step" }),
    ).toBeInTheDocument();
  });

  it("sends the filters of the visit, and only the values the API lists", async () => {
    api.calls.length = 0;
    // `source=tv` is no value of the API: it is not sent.
    const { user } = renderPanel(<CartsView />, {
      path: "/shopping-carts?device=mobile&step=checkout&source=tv",
    });
    await waitFor(() =>
      expect(api.calls.map((call) => call.path)).toContain(
        `${BASE}?device=mobile&step=checkout&limit=25`,
      ),
    );
    await user.click(screen.getByRole("button", { name: "Source" }));
    await user.click(await screen.findByRole("menuitem", { name: "Email" }));
    await waitFor(() =>
      expect(api.calls.map((call) => call.path)).toContain(
        `${BASE}?device=mobile&source=email&step=checkout&limit=25`,
      ),
    );
    // The operating system and the browser sit behind "More filters".
    await user.click(screen.getByRole("button", { name: "More filters" }));
    await user.selectOptions(
      await screen.findByLabelText("Operating system"),
      "Android",
    );
    await waitFor(() =>
      expect(api.calls.map((call) => call.path)).toContain(
        `${BASE}?device=mobile&os=android&source=email&step=checkout&limit=25`,
      ),
    );
    expect(
      (screen.getByLabelText("Browser") as HTMLSelectElement).querySelectorAll(
        "option",
      ),
    ).toHaveLength(8);
    expect(writes()).toEqual([]);
  });

  it("does not ask the API while the days are half chosen", async () => {
    api.calls.length = 0;
    renderPanel(<CartsView />, { path: "/shopping-carts?from=2026-12-01" });
    expect(
      (
        await screen.findAllByText(
          "Choose both days: the first and the last day the carts were created.",
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(api.calls.filter((call) => call.path.startsWith(BASE))).toEqual([]);
  });

  it("is closed without carts.read", () => {
    api.calls.length = 0;
    renderPanel(<CartsView />, {
      path: "/shopping-carts",
      permissions: ["orders.read", "settings.read"],
    });
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(/Shopping carts: read/)).toBeInTheDocument();
    expect(api.calls).toEqual([]);
  });
});

describe("the page of a cart", () => {
  it("shows the customer, the products with the bill of the API, the checkout and the history", async () => {
    const converted = (await list("?status=converted")).items.find(
      (cart) => cart.customer?.id,
    )!;
    const cart = await detail(converted.id);
    renderPanel(<CartView />, { params: { id: cart.id } });
    await screen.findByRole("heading", {
      level: 1,
      name: new RegExp(cart.cartId),
    });
    expect(screen.getByText(cart.customer!.email)).toBeInTheDocument();
    expect(screen.getAllByText("Converted").length).toBeGreaterThan(0);

    const products = within(
      screen.getByRole("table", { name: "The products of the cart" }),
    );
    expect(products.getAllByRole("row")).toHaveLength(cart.items.length + 1);
    // The figures of the bill are the API's.
    const bill = screen.getByText("Shipping").closest("dl")!;
    expect(bill).toHaveTextContent(
      `Subtotal${formatMoney(cart.totals.subtotal)}`,
    );
    expect(bill).toHaveTextContent(`Total${formatMoney(cart.totals.total)}`);

    expect(
      screen.getByRole("link", { name: cart.checkout.orderNumber! }),
    ).toHaveAttribute("href", `/orders/${cart.checkout.orderId}`);
    expect(screen.getByText("Order paid")).toBeInTheDocument();
    expect(screen.getByText("Cart created")).toBeInTheDocument();
    // A cart that is paid for gets no reminder: the box is there, the button is not.
    expect(
      screen.getByRole("heading", { name: "Reminders" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Send reminder/ })).toBeNull();
    expect(writes()).toEqual([]);
  });

  it("shows the box Visit and the new entries of the history", async () => {
    const { items } = await list("?limit=100");
    const tagged = items.find(
      (cart) => cart.source === "email" && cart.step === "checkout",
    )!;
    renderPanel(<CartView />, { params: { id: tagged.id } });
    const visit = (
      await screen.findByRole("heading", { name: "Visit" })
    ).closest("section")!;
    const fact = (label: string) =>
      within(visit).getByText(label, { selector: "dt" }).parentElement!;
    expect(fact("Device")).toHaveTextContent("Mobile");
    expect(fact("Operating system")).toHaveTextContent("Android");
    expect(fact("Browser")).toHaveTextContent("Chrome");
    expect(fact("Language")).toHaveTextContent("German");
    expect(fact("Source")).toHaveTextContent("Email");
    expect(fact("Customer")).toHaveTextContent("Returning");
    expect(fact("Campaign")).toHaveTextContent("diwali 2026");
    expect(fact("Campaign")).toHaveTextContent("newsletter / email");
    expect(fact("Step")).toHaveTextContent("Checkout");
    expect(fact("Free delivery reached")).toHaveTextContent("No");
    expect(fact("Sold-out contact")).toHaveTextContent("None recorded");
    expect(fact("Discount code")).toHaveTextContent(tagged.discount!.code);
    expect(fact("Discount code")).toHaveTextContent("Accepted");
    // The code opens the list of codes, searched for it.
    expect(
      within(visit).getByRole("link", { name: tagged.discount!.code }),
    ).toHaveAttribute(
      "href",
      `/catalogue/discounts?q=${encodeURIComponent(tagged.discount!.code)}`,
    );
    // In the box as a fact, and in the history as an entry.
    expect(
      screen.getByText("Checkout page opened", { selector: "p" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(`Discount code ${tagged.discount!.code} accepted`),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("says why a code was refused, and shows a dash for what an older record does not say", async () => {
    const { items } = await list("?limit=100");
    const refused = items.find((cart) => cart.discount?.reason === "expired")!;
    const first = renderPanel(<CartView />, { params: { id: refused.id } });
    const visit = (
      await screen.findByRole("heading", { name: "Visit" })
    ).closest("section")!;
    expect(within(visit).getByText("Refused")).toBeInTheDocument();
    expect(
      within(visit).getByText("Refused because the code has expired."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Discount code OLD5 refused: the code has expired"),
    ).toBeInTheDocument();
    first.unmount();

    const old = items.find((cart) => cart.client === null)!;
    renderPanel(<CartView />, { params: { id: old.id } });
    const box = (await screen.findByRole("heading", { name: "Visit" })).closest(
      "section",
    )!;
    for (const label of [
      "Device",
      "Operating system",
      "Browser",
      "Language",
      "Source",
      "Customer",
      "Free delivery reached",
    ]) {
      expect(
        within(box).getByText(label, { selector: "dt" }).parentElement,
      ).toHaveTextContent("—");
    }
    expect(within(box).queryByText("Campaign")).not.toBeInTheDocument();
  });

  it("says that the record is gone", async () => {
    renderPanel(<CartView />, { params: { id: "0".repeat(24) } });
    expect(
      await screen.findByText("This cart is not recorded"),
    ).toBeInTheDocument();
  });
});

describe("the figures of the carts", () => {
  it("shows the counts, values and rates of the API, and the four rankings", async () => {
    const figures = await api.request<CartAnalytics>(
      "GET",
      `${BASE}/analytics`,
    );
    renderPanel(<CartAnalyticsView />, { path: "/shopping-carts/analytics" });
    const total = (await screen.findByText("Total carts")).parentElement!;
    expect(total).toHaveTextContent(
      `Total carts${figures.counts.total}Worth ${formatMoney(figures.value.total)}`,
    );
    expect(screen.getByText("Conversion rate").parentElement).toHaveTextContent(
      `${figures.conversionRate.toLocaleString("en")} %`,
    );
    expect(
      screen.getAllByText("Recovered revenue")[0]!.parentElement,
    ).toHaveTextContent(formatMoney(figures.recoveredRevenue));

    const types = within(
      screen.getByRole("table", {
        name: "The carts of registered customers and of guests",
      }),
    );
    expect(types.getByRole("row", { name: /^Registered/ })).toHaveTextContent(
      `Registered${figures.customerTypes.registered.counts.total}`,
    );
    for (const title of [
      "Most added to a cart",
      "Most removed from a cart",
      "Most abandoned",
      "Most purchased",
    ]) {
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    }
    expect(
      screen.getByText(/a cart is inactive after 30 minutes, abandoned after/),
    ).toBeInTheDocument();
  });

  it("shows the analysis of the visit: the funnel, the breakdowns, the codes, the times", async () => {
    const figures = await api.request<CartAnalytics>(
      "GET",
      `${BASE}/analytics?${WIDE}`,
    );
    const { insights } = figures;
    renderPanel(<CartAnalyticsView />, {
      path: `/shopping-carts/analytics?${WIDE}`,
    });

    // The funnel: four steps, and the loss between two of them.
    const funnel = within(
      await screen.findByRole("list", {
        name: "The carts by the step they reached",
      }),
    );
    const steps = funnel.getAllByRole("listitem");
    expect(steps).toHaveLength(4);
    expect(steps[0]).toHaveTextContent(
      `Cart${insights.funnel[0]!.carts} carts · 100 %`,
    );
    const checkout = insights.funnel[1]!;
    const lost = Math.round((100 - checkout.fromPrevious!) * 10) / 10;
    expect(steps[1]).toHaveTextContent(`−${lost.toLocaleString("en")} %`);
    expect(steps[1]).toHaveTextContent(
      `${checkout.share.toLocaleString("en")} %`,
    );

    // Every breakdown is a table with the same columns.
    for (const name of [
      "Carts by device",
      "Carts by operating system",
      "Carts by browser",
      "Carts by language",
      "Carts by source",
      "Carts by campaign",
      "Carts by customer",
      "Carts by cart value",
      "Carts by free delivery",
      "Carts by sold-out contact",
      "Carts by discount code",
    ]) {
      const table = within(screen.getByRole("table", { name }));
      expect(
        table
          .getAllByRole("columnheader")
          .slice(1)
          .map((header) => header.textContent),
      ).toEqual(["Carts", "Conversion", "Abandonment", "Value"]);
    }
    const devices = within(
      screen.getByRole("table", { name: "Carts by device" }),
    );
    const mobile = insights.devices.find((row) => row.key === "mobile")!;
    expect(devices.getByRole("row", { name: /^Mobile/ })).toHaveTextContent(
      `Mobile${mobile.carts}${mobile.conversionRate.toLocaleString("en")} %${mobile.abandonmentRate.toLocaleString("en")} %${formatMoney(mobile.value)}`,
    );
    // "Not known" stands last, and is explained once.
    const deviceRows = devices.getAllByRole("row");
    expect(deviceRows.at(-1)).toHaveTextContent(/^Not known/);
    const sources = within(
      screen.getByRole("table", { name: "Carts by source" }),
    );
    expect(sources.getAllByRole("row").at(-1)).toHaveTextContent(/^Not known/);
    expect(
      screen.getAllByText(
        /carts recorded before 27 December 2026, and for the source: visitors who did not allow analytics/,
      ),
    ).toHaveLength(1);
    // The borders of the value bands are the API's.
    const bands = within(
      screen.getByRole("table", { name: "Carts by cart value" }),
    );
    expect(
      bands.getAllByRole("rowheader").map((header) => header.textContent),
    ).toEqual([
      "Under €25",
      "€25 to €50",
      "€50 to €75",
      "€75 to €100",
      "€100 and more",
    ]);

    // The codes, each with a link to the list of codes.
    const codes = within(
      screen.getByRole("table", {
        name: "The discount codes tried in the carts of the period",
      }),
    );
    expect(codes.getByRole("link", { name: "OLD5" })).toHaveAttribute(
      "href",
      "/catalogue/discounts?q=OLD5",
    );
    expect(codes.getByRole("row", { name: /^OLD5/ })).toHaveTextContent(
      "OLD51010",
    );

    // When the carts are begun: seven weekdays, twenty-four hours, with the converted ones.
    const weekdays = within(
      screen.getByRole("table", { name: "Carts begun per weekday" }),
    );
    expect(weekdays.getAllByRole("row")).toHaveLength(8);
    const monday = insights.weekdays[0]!;
    expect(weekdays.getByRole("row", { name: /^Mon/ })).toHaveTextContent(
      `Mon${monday.carts}${monday.converted}`,
    );
    expect(
      within(
        screen.getByRole("table", { name: "Carts begun per hour of the day" }),
      ).getAllByRole("row"),
    ).toHaveLength(25);
    expect(
      screen.getByText("The hours are the time of the shop (Europe/Berlin)."),
    ).toBeInTheDocument();

    // The time to buy.
    expect(
      screen.getByText("Average time to buy").parentElement,
    ).toHaveTextContent(`Of ${insights.timeToBuy.carts} converted cart`);
    const took = within(
      screen.getByRole("list", {
        name: "Converted carts by the time they took",
      }),
    );
    expect(
      took.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(
      insights.timeToBuy.bands.map(
        (band, index) =>
          `${["Within 1 hour", "Within 1 day", "Within 3 days", "Longer"][index]}${band.carts} cart${band.carts === 1 ? "" : "s"}`,
      ),
    );
  });

  it("shows the empty state for a period without a cart, and no error", async () => {
    renderPanel(<CartAnalyticsView />, {
      path: "/shopping-carts/analytics?range=custom&from=2020-01-01&to=2020-01-31",
    });
    expect(
      await screen.findByText("No cart in this period"),
    ).toBeInTheDocument();
    expect(screen.getByText("Total carts").parentElement).toHaveTextContent(
      "Total carts0",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("table", { name: "Carts by device" }),
    ).not.toBeInTheDocument();
  });

  it("asks for one kind of customer when it is chosen", async () => {
    const { user } = renderPanel(<CartAnalyticsView />, {
      path: "/shopping-carts/analytics",
    });
    await screen.findByText("Total carts");
    await user.click(
      within(screen.getByRole("group", { name: "Customer type" })).getByRole(
        "button",
        { name: "Guest" },
      ),
    );
    await waitFor(() =>
      expect(api.calls.map((call) => call.path)).toContain(
        `${BASE}/analytics?customerType=guest`,
      ),
    );
  });
});

describe("the periods of the shopping carts in the Shop Settings", () => {
  const field = (name: RegExp) => screen.getByRole("textbox", { name });

  it("shows the periods and saves what was changed", async () => {
    const { user } = renderPanel(<ShoppingCartsSection />, {
      path: "/settings/shopping-carts",
    });
    const hours = await screen.findByRole("textbox", {
      name: /Abandoned after/,
    });
    expect(hours).toHaveValue("24");
    expect(field(/Inactive after/)).toHaveValue("30");
    expect(field(/Keep the records for/)).toHaveValue("90");
    expect(
      screen.getByRole("switch", { name: "Record the carts of the shop" }),
    ).toBeChecked();

    await user.clear(hours);
    await user.type(hours, "48");
    await user.click(
      screen.getByRole("button", { name: "Save the shopping carts" }),
    );
    await waitFor(() =>
      expect(db().shoppingCartSettings.abandonedAfterHours).toBe(48),
    );
    expect(writes().at(-1)).toMatchObject({
      method: "PUT",
      path: `${BASE}/settings`,
      body: {
        enabled: true,
        inactiveAfterMinutes: 30,
        abandonedAfterHours: 48,
        retentionDays: 90,
      },
    });
  });

  it("shows the sentence of the API when the periods contradict each other", async () => {
    const { user } = renderPanel(<ShoppingCartsSection />, {
      path: "/settings/shopping-carts",
    });
    const minutes = await screen.findByRole("textbox", {
      name: /Inactive after/,
    });
    await user.clear(minutes);
    await user.type(minutes, "1440");
    await user.click(
      screen.getByRole("button", { name: "Save the shopping carts" }),
    );
    expect(
      await screen.findByText(
        "A cart must become inactive before it is abandoned.",
      ),
    ).toBeInTheDocument();
    expect(db().shoppingCartSettings.inactiveAfterMinutes).toBe(30);
  });

  it("can be read with carts.read, and saved only with settings.manage", async () => {
    renderPanel(<ShoppingCartsSection />, {
      path: "/settings/shopping-carts",
      permissions: ["carts.read"],
    });
    await screen.findByRole("textbox", { name: /Abandoned after/ });
    expect(
      screen.getByText("Your role can read the settings, not change them."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Save the shopping carts" }),
    ).toBeDisabled();
  });
});
