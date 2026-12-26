// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type {
  AnalyticsDiscounts,
  AnalyticsPayments,
  AnalyticsSummary,
} from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { TodayView } from "@/features/today/today-view";

let api: TestApi;

const analyticsCalls = () =>
  api.calls
    .filter((call) => call.path.startsWith("/v1/admin/analytics/"))
    .map((call) => call.path.replace("/v1/admin/analytics/", ""));

const tile = (label: string) => {
  const heading = screen.getByText(label, { selector: "p" });
  return heading.parentElement as HTMLElement;
};

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the Analytics tab of the start page", () => {
  it("is not there without analytics.read; the Decisions page stays as it was", async () => {
    renderPanel(<TodayView />, {
      path: "/?tab=analytics",
      permissions: ["orders.read"],
    });
    expect(
      await screen.findByRole("heading", { name: "Waiting for you" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "Analytics" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    await waitFor(() => expect(api.calls.length).toBeGreaterThan(0));
    expect(analyticsCalls()).toEqual([]);
  });

  it("opens on this month, loads the seven sections in parallel and prints the money from cents", async () => {
    const summary = await api.request<AnalyticsSummary>(
      "GET",
      "/v1/admin/analytics/summary",
    );
    expect(summary.range.preset).toBe("this_month");
    api.calls.length = 0;

    renderPanel(<TodayView />, { path: "/?tab=analytics" });
    expect(
      await screen.findByRole("tab", { name: "Analytics" }),
    ).toHaveAttribute("aria-selected", "true");
    await waitFor(() =>
      expect(tile("Gross revenue")).toHaveTextContent(
        formatMoney(summary.revenue.gross.value),
      ),
    );
    expect(tile("Paid orders")).toHaveTextContent(
      String(summary.orders.paid.value),
    );
    expect(tile("Net revenue")).toHaveTextContent(
      formatMoney(summary.revenue.net.value),
    );
    for (const name of [
      "Sales",
      "Best sellers and categories",
      "Customers",
      "Discount codes",
      "Payments, refunds and returns",
      "Inventory",
    ]) {
      expect(await screen.findByRole("region", { name })).toBeInTheDocument();
    }
    await waitFor(() =>
      expect(analyticsCalls().sort()).toEqual([
        "customers",
        "discounts",
        "inventory",
        "payments",
        "products?sortBy=units",
        "sales",
        "summary",
      ]),
    );
    // The chart carries its numbers for whoever cannot see it.
    const sales = screen.getByRole("region", { name: "Sales" });
    expect(
      within(sales).getByRole("table", { name: /Revenue per day/ }),
    ).toBeInTheDocument();
  });

  it("names the payment types in the words of the order page, and one it does not know as the API names it", async () => {
    // The four orders paid last: one of each, the last by a way of paying
    // the panel has no name for.
    const latest = api.mock
      .db()
      .orders.filter((order) => order.payment.paidAt !== null)
      .sort((a, b) =>
        (b.payment.paidAt ?? "").localeCompare(a.payment.paidAt ?? ""),
      )
      .slice(0, 4);
    ["card", "paypal", "klarna", "revolut_pay"].forEach((type, index) => {
      const order = latest[index];
      if (!order) throw new Error("The demo data has too few paid orders");
      order.payment.paymentType = type;
    });
    const { byType } = await api.request<AnalyticsPayments>(
      "GET",
      "/v1/admin/analytics/payments?range=last_7_days",
    );
    const types = byType.map((entry) => entry.type);
    expect(types).toEqual(
      expect.arrayContaining(["card", "paypal", "klarna", "revolut_pay"]),
    );

    renderPanel(<TodayView />, {
      path: "/?tab=analytics&range=last_7_days",
    });
    const section = await screen.findByRole("region", {
      name: "Payments, refunds and returns",
    });
    expect(
      await within(section).findByRole("heading", {
        name: "How customers paid",
      }),
    ).toBeInTheDocument();
    for (const name of ["Card", "PayPal", "Klarna", "revolut_pay"]) {
      expect(
        within(section).getByText(new RegExp(`^${name} · \\d+ orders?$`)),
      ).toBeInTheDocument();
    }
  });

  it("keeps the period in the address and sends it to every endpoint", async () => {
    const { user } = renderPanel(<TodayView />, { path: "/?tab=analytics" });
    await screen.findByRole("region", { name: "Sales" });
    api.calls.length = 0;

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Period" }),
      "last_7_days",
    );
    expect(testNavigation.location).toBe("/?tab=analytics&range=last_7_days");
    await waitFor(() =>
      expect(analyticsCalls().sort()).toEqual([
        "customers?range=last_7_days",
        "discounts?range=last_7_days",
        "inventory?range=last_7_days",
        "payments?range=last_7_days",
        "products?range=last_7_days&sortBy=units",
        "sales?range=last_7_days",
        "summary?range=last_7_days",
      ]),
    );
  });

  it("asks for nothing while a custom range is incomplete, then sends both days", async () => {
    const { user } = renderPanel(<TodayView />, { path: "/?tab=analytics" });
    await screen.findByRole("region", { name: "Sales" });
    api.calls.length = 0;

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Period" }),
      "custom",
    );
    expect(
      await screen.findByText("Choose the first and the last day."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Sales" }),
    ).not.toBeInTheDocument();
    expect(analyticsCalls()).toEqual([]);

    fireEvent.change(screen.getByLabelText("First day"), {
      target: { value: "2026-09-01" },
    });
    fireEvent.change(screen.getByLabelText("Last day"), {
      target: { value: "2026-08-01" },
    });
    expect(
      await screen.findByText("The first day must not come after the last."),
    ).toBeInTheDocument();
    expect(analyticsCalls()).toEqual([]);

    fireEvent.change(screen.getByLabelText("Last day"), {
      target: { value: "2026-10-31" },
    });
    expect(
      await screen.findByRole("region", { name: "Sales" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(analyticsCalls()).toContain(
        "summary?range=custom&from=2026-09-01&to=2026-10-31",
      ),
    );
    expect(testNavigation.location).toBe(
      "/?tab=analytics&range=custom&from=2026-09-01&to=2026-10-31",
    );
    // Longer than a month: the buckets can be chosen.
    expect(
      await screen.findByRole("group", { name: "Buckets of the charts" }),
    ).toBeInTheDocument();
  });

  it("shows what the discount codes did: the tiles, the chart and each code with a link", async () => {
    // A code that was deleted since: its orders stay in the figures.
    const used = await api.request<AnalyticsDiscounts>(
      "GET",
      "/v1/admin/analytics/discounts?range=last_month",
    );
    expect(used.codes.length).toBeGreaterThan(1);
    const gone = used.codes.at(-1)!;
    const db = api.mock.db();
    db.discountCodes = db.discountCodes.filter(
      (code) => code.id !== gone.codeId,
    );
    const data = await api.request<AnalyticsDiscounts>(
      "GET",
      "/v1/admin/analytics/discounts?range=last_month",
    );
    expect(data.codes.at(-1)!.current).toBeNull();
    expect(data.summary.codesUsed.value).toBe(data.totalCodes);
    // One point per day of the period, zero-filled.
    expect(data.series.current).toHaveLength(data.range.days);

    renderPanel(<TodayView />, { path: "/?tab=analytics&range=last_month" });
    const section = await screen.findByRole("region", {
      name: "Discount codes",
    });
    const part = within(section);
    const orders = (await part.findByText("Orders with a code")).parentElement!;
    expect(orders).toHaveTextContent(String(data.summary.orders.value));
    expect(orders).toHaveTextContent(
      `${data.summary.orderShare.value.toLocaleString("en")} % of all paid orders`,
    );
    // The tile; the chart toggle and the table name the figure too.
    expect(
      part.getByText("Discount given", { selector: "p" }).parentElement,
    ).toHaveTextContent(formatMoney(data.summary.discountGiven.value));
    expect(
      part.getByText("Average order without a code").parentElement,
    ).toHaveTextContent(
      formatMoney(data.summary.averageOrderValueWithoutCode.value),
    );
    expect(
      part.getByText("Abandoned checkouts with a code").parentElement,
    ).toHaveTextContent(String(data.summary.abandonedCheckouts));
    expect(
      part.getByRole("table", {
        name: /Discount given of orders with a code per day/,
      }),
    ).toBeInTheDocument();

    const codes = within(
      part.getByRole("table", {
        name: "The codes used in the period, the most used first",
      }),
    );
    const first = data.codes[0]!;
    expect(codes.getByRole("link", { name: first.code })).toHaveAttribute(
      "href",
      `/catalogue/discounts/${first.codeId}`,
    );
    const firstRow = codes.getByRole("row", { name: new RegExp(first.code) });
    expect(firstRow).toHaveTextContent(formatMoney(first.discountGiven));
    // The deleted code has no page any more: no link, and it says so.
    const goneRow = codes.getByRole("row", { name: new RegExp(gone.code) });
    expect(goneRow).toHaveTextContent("Deleted");
    expect(
      codes.queryByRole("link", { name: gone.code }),
    ).not.toBeInTheDocument();
  });

  it("sorts the best sellers by revenue on request", async () => {
    const { user } = renderPanel(<TodayView />, { path: "/?tab=analytics" });
    const products = await screen.findByRole("region", {
      name: "Best sellers and categories",
    });
    await within(products).findByRole("list", { name: "Best sellers" });
    api.calls.length = 0;
    await user.click(
      within(products).getByRole("button", { name: "By revenue" }),
    );
    await waitFor(() =>
      expect(analyticsCalls()).toEqual(["products?sortBy=revenue"]),
    );
  });

  it("switches back to Decisions and keeps the attention overview", async () => {
    const { user } = renderPanel(<TodayView />, { path: "/?tab=analytics" });
    await user.click(await screen.findByRole("tab", { name: "Decisions" }));
    expect(testNavigation.location).toBe("/");
    expect(
      await screen.findByRole("heading", { name: "Waiting for you" }),
    ).toBeInTheDocument();
  });
});

describe("the analytics endpoints of the mock", () => {
  it("resolves the presets with their previous period and the default buckets", async () => {
    const thisMonth = await api.request<AnalyticsSummary>(
      "GET",
      "/v1/admin/analytics/summary",
    );
    const { range } = thisMonth;
    expect(range.from.endsWith("-01")).toBe(true);
    expect(range.granularity).toBe("day");
    expect(range.previous.from.endsWith("-01")).toBe(true);
    expect(range.previous.to < range.from).toBe(true);
    expect(thisMonth.orders.averageOrderValue.value).toBe(
      thisMonth.orders.paid.value === 0
        ? 0
        : Math.round(
            thisMonth.revenue.gross.value / thisMonth.orders.paid.value,
          ),
    );
    expect(thisMonth.customers.returning.value).toBe(
      thisMonth.customers.buyers.value - thisMonth.customers.firstTime.value,
    );

    const year = await api.request<AnalyticsSummary>(
      "GET",
      "/v1/admin/analytics/summary?range=custom&from=2026-01-01&to=2026-12-31",
    );
    expect(year.range.days).toBe(365);
    expect(year.range.granularity).toBe("month");
    expect(year.range.previous).toEqual({
      from: "2025-01-01",
      to: "2025-12-31",
    });
  });

  it("refuses a custom range without days, backwards or longer than two years", async () => {
    for (const query of [
      "range=custom",
      "range=custom&from=2026-10-10&to=2026-10-01",
      "range=custom&from=2024-01-01&to=2026-12-31",
      "range=custom&from=2026-02-30&to=2026-03-01",
    ]) {
      await expect(
        api.request("GET", `/v1/admin/analytics/summary?${query}`),
      ).rejects.toThrow(/ANALYTICS_RANGE_INVALID/);
    }
    await expect(
      api.request("GET", "/v1/admin/analytics/summary?range=last_year"),
    ).rejects.toThrow(/VALIDATION_FAILED/);
  });

  it("needs analytics.read", async () => {
    await api.signIn("orders");
    await expect(
      api.request("GET", "/v1/admin/analytics/summary"),
    ).rejects.toThrow(/ADMIN_PERMISSION_DENIED/);
  });
});
