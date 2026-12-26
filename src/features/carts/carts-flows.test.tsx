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
  cartEventText,
  cartFilterProblem,
  cartFiltersOf,
  minutesText,
  reminderText,
  type CartFilterState,
} from "./carts";
import { CartsView } from "./carts-view";

// Shopping Carts (47), against the mock API: the one list behind every
// view with its counts, filters and pages; one cart in full; the figures
// of a period; and the periods of the module in the Shop Settings.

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

    expect(reminderText({ allowed: true, reason: null }).title).toBe(
      "Reminder email allowed",
    );
    expect(
      reminderText({ allowed: false, reason: "no_marketing_consent" }).text,
    ).toBe("The customer did not agree to marketing emails.");
    expect(minutesText(30)).toBe("30 minutes");
    expect(minutesText(60)).toBe("1 hour");
    expect(minutesText(150)).toBe("2 hours 30 minutes");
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

  it("answers one cart with its products, its history from the oldest, and the reminder", async () => {
    const { items } = await list("?status=abandoned");
    const carts = await Promise.all(items.map((cart) => detail(cart.id)));
    for (const cart of carts) {
      expect(cart.items.length).toBe(cart.lines);
      expect(cart.history[0]!.type).toBe("created");
      const moments = cart.history.map((event) => event.at);
      expect(moments).toEqual([...moments].sort());
    }
    // Abandoned, a known address, a yes to marketing emails: allowed.
    const allowed = carts.find((cart) => cart.reminder.allowed)!;
    expect(allowed.customer).not.toBeNull();
    expect(allowed.marketingConsent).toBe(true);
    // Every reason the API knows for an abandoned cart is in the demo data.
    expect(new Set(carts.map((cart) => cart.reminder.reason))).toEqual(
      new Set([null, "no_email", "no_marketing_consent"]),
    );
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
    // Any part: what is left out stays.
    const { shoppingCarts } = await put({ abandonedAfterHours: 2 });
    expect(shoppingCarts).toEqual({
      enabled: true,
      inactiveAfterMinutes: 30,
      abandonedAfterHours: 2,
      retentionDays: 90,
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
    // Nothing can be sent or changed here.
    expect(screen.getByText("No reminder email allowed")).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("says when a reminder email would be allowed, without sending one", async () => {
    const carts = await Promise.all(
      (await list("?status=abandoned")).items.map((cart) => detail(cart.id)),
    );
    const allowed = carts.find((cart) => cart.reminder.allowed)!;
    renderPanel(<CartView />, { params: { id: allowed.id } });
    expect(
      await screen.findByText("Reminder email allowed"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /send/i })).toBeNull();
    expect(writes()).toEqual([]);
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
