// @vitest-environment jsdom
import { configure, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderRecord } from "../../../mocks/db.ts";
import {
  deliveryVatRateOf,
  orderProfitOf,
  pricedByMarkup,
} from "../../../mocks/modules/finance.ts";
import {
  formatCost,
  formatExact,
  formatFine,
  formatPercent,
  formatTenth,
} from "@/features/finance/profit-format";
import type { OrderProfit, ProfitSummary } from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { OrderView } from "./order-view";

// The page of an order is long, and the machine may be busy with other work.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

let api: TestApi;

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

const digitsOf = (text: string) => Number(text.replace(/\D/g, "")) || 0;

function find(
  predicate: (order: OrderRecord) => boolean,
  what: string,
): OrderRecord {
  const order = api.mock.db().orders.find(predicate);
  if (!order) throw new Error(`The demo data has no ${what}`);
  return order;
}

/** What the API answers for the order right now. */
const breakdown = (order: OrderRecord) => orderProfitOf(api.mock.db(), order);

/** A delivered, paid order nobody corrected, with a buying price on every line. */
const settled = (entry: OrderRecord) =>
  entry.status === "delivered" &&
  entry.payment.paidAmount > 0 &&
  entry.payment.refundedAmount === 0 &&
  entry.adjustments.length === 0 &&
  entry.items.every((item) => item.returnedQuantity === 0);
/** Such an order, placed since the margin formula. */
const complete = (entry: OrderRecord) =>
  settled(entry) && !pricedByMarkup(entry) && breakdown(entry).complete;
/** Such an order from before it: priced by percentages on top. */
const earlier = (entry: OrderRecord) =>
  settled(entry) && pricedByMarkup(entry) && breakdown(entry).complete;

const profitCalls = () =>
  api.calls.filter((call) => call.path.startsWith("/v1/admin/finance"));

async function open(order: OrderRecord, permissions?: string[]) {
  const view = renderPanel(<OrderView />, {
    params: { id: order.id },
    permissions,
  });
  await screen.findByRole("heading", {
    level: 1,
    name: new RegExp(order.orderNumber),
  });
  return view;
}

const section = () => screen.findByRole("region", { name: "Cost & profit" });

/** The list of the order summary: the frame around it has the same name. */
async function summaryList(): Promise<HTMLElement> {
  const frame = within(await section()).getByRole("region", {
    name: "Order summary",
  });
  return within(frame).getByLabelText("Order summary");
}

/**
 * Lets the API answer these figures in the summary of every breakdown, so
 * that a case does not depend on which orders the demo data has.
 */
function answerSummary(change: Partial<ProfitSummary>) {
  const answer = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await answer(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (!/\/finance\/orders\/[^/]+\/profit$/.test(new URL(url).pathname)) {
        return response;
      }
      const profit = (await response.json()) as OrderProfit;
      return Response.json({
        ...profit,
        summary: { ...profit.summary, ...change },
      });
    }),
  );
}

/**
 * Lets the API answer this VAT for the order as it ended, in every
 * breakdown: the panel has to print what it is sent, whatever it is.
 */
function answerVat(vat: OrderProfit["final"]["vat"]) {
  const answer = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await answer(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (!/\/finance\/orders\/[^/]+\/profit$/.test(new URL(url).pathname)) {
        return response;
      }
      const profit = (await response.json()) as OrderProfit;
      return Response.json({ ...profit, final: { ...profit.final, vat } });
    }),
  );
}

/**
 * The figures of a product. Its name has a line of its own, and the figures
 * stand in the row under it.
 */
function figuresOf(nameRow: HTMLElement): HTMLElement[] {
  return within(nameRow.nextElementSibling as HTMLElement).getAllByRole("cell");
}

/** The amount next to a label of one of the lists of the section. */
function valueOf(list: HTMLElement, label: string | RegExp): string {
  const term = within(list).getByText(label, { selector: "dt, dt *" });
  const row = term.closest("div");
  return row?.querySelector("dd")?.textContent ?? "";
}

describe("the mock breakdown", () => {
  it("adds up as the API says, for every order of the demo data", () => {
    for (const order of api.mock.db().orders) {
      const { summary, refunds, ordered, final } = breakdown(order);
      const near = (a: number, b: number) =>
        expect(Math.abs(a - b)).toBeLessThan(0.001);
      near(
        summary.profitAsOrdered + summary.refundAdjustment,
        summary.netProfit,
      );
      near(ordered.revenue.total - ordered.costs.total, ordered.netProfit);
      near(final.revenue.total - final.costs.total, final.netProfit);
      // Every cost as it is paid, less the VAT in the delivery cost: that
      // comes back from the tax office. Without a rate nothing is taken off.
      for (const { costs, vat } of [ordered, final]) {
        near(
          costs.total,
          costs.buying +
            costs.fulfilment +
            costs.delivery -
            (costs.deliveryVat ?? 0) +
            costs.packaging +
            costs.paymentFee +
            costs.other +
            costs.goodwill,
        );
        expect(costs.deliveryVat).toBe(vat.delivery.supplier);
      }
      expect(summary.deliveryCost).toBe(ordered.costs.delivery);
      expect(summary.deliveryCostVat).toBe(ordered.costs.deliveryVat);
      // The revenue holds the delivery fees without their VAT.
      for (const { revenue } of [ordered, final]) {
        near(
          revenue.total,
          revenue.products +
            revenue.deliveryFees -
            revenue.deliveryFeesVat +
            revenue.vatRounding,
        );
        if (revenue.deliveryFees === 0) expect(revenue.deliveryFeesVat).toBe(0);
        else expect(revenue.deliveryFeesVat).toBeGreaterThan(0);
      }
      // The fees are those of the bill, VAT included.
      expect(summary.deliveryFees).toBe(order.totals.deliveryFee);
      expect(summary.deliveryFeesVat).toBe(ordered.revenue.deliveryFeesVat);
      near(
        refunds.revenue + refunds.costsRecovered - refunds.goodwill,
        refunds.profit,
      );
    }
  });

  it("calculates the price a pack is sold at when the price follows the rule", () => {
    const lines = api.mock
      .db()
      .orders.flatMap((order) => breakdown(order).lines)
      .filter(
        (line) =>
          line.unit.priceMode === "auto" &&
          line.unit.calculation !== null &&
          line.unit.regularPrice === null,
      );
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.unit.calculation?.price).toBe(line.unit.price);
    }
    // Both ways of pricing are in the demo data.
    expect(new Set(lines.map((line) => line.unit.basis))).toEqual(
      new Set(["margin", "markup"]),
    );
  });

  it("adds the goods and the VAT of both sides up from the lines", () => {
    const near = (a: number, b: number) =>
      expect(Math.abs(a - b)).toBeLessThan(0.001);
    for (const order of api.mock.db().orders) {
      const profit = breakdown(order);
      for (const which of ["ordered", "final"] as const) {
        const { goods, vat, revenue } = profit[which];
        const sum = (pick: (line: (typeof profit.lines)[number]) => number) =>
          profit.lines.reduce((total, line) => total + pick(line), 0);
        near(
          goods.buyingTotal,
          sum((line) => line[which].buyingTotal ?? 0),
        );
        // The VAT of the supplier is rounded once, for the order: whole
        // cents, and less than a cent from the tenths the lines show.
        expect(Number.isInteger(vat.goods.supplier)).toBe(true);
        expect(
          Math.abs(
            vat.goods.supplier - sum((line) => line[which].supplierVat ?? 0),
          ),
        ).toBeLessThan(1);
        near(goods.supplierPayment, goods.buyingTotal + vat.goods.supplier);
        near(goods.grossProfit, revenue.products - goods.buyingTotal);
        near(vat.net, vat.customer - vat.supplier);
      }
      for (const line of profit.lines) {
        const { final } = line;
        if (final.buyingTotal === null) {
          expect(final.supplierVat).toBeNull();
          expect(final.netVat).toBeNull();
          continue;
        }
        near(
          final.buyingTotal,
          (final.buyingCost ?? 0) + (final.fulfilmentCost ?? 0),
        );
        near(final.profit ?? 0, final.netRevenue - final.buyingTotal);
        near(final.netVat ?? 0, final.vat - (final.supplierVat ?? 0));
        // A line carries a tenth of a cent, and no more.
        const tenths = (final.supplierVat ?? 0) * 10;
        near(tenths, Math.round(tenths));
        near(
          final.supplierPayment ?? 0,
          final.buyingTotal + (final.supplierVat ?? 0),
        );
      }
    }
  });

  it("states the VAT of the goods and of the delivery apart, as the API does", () => {
    const near = (a: number, b: number) =>
      expect(Math.abs(a - b)).toBeLessThan(0.001);
    for (const order of api.mock.db().orders) {
      const profit = breakdown(order);
      const rate = profit.costs ? deliveryVatRateOf(order) : null;
      for (const which of ["ordered", "final"] as const) {
        const { vat, revenue, costs } = profit[which];
        // The VAT in the delivery fees stands with the delivery only: the
        // two parts add up to the bill, and nothing is counted twice.
        expect(vat.delivery.customer).toBe(revenue.deliveryFeesVat);
        near(vat.goods.customer + vat.delivery.customer, vat.customer);
        near(vat.goods.net, vat.goods.customer - vat.goods.supplier);
        near(vat.net, vat.goods.net + vat.delivery.net);
        expect(vat.delivery.supplierVatRate).toBe(rate);
        if (rate === null) {
          // No rate on record: nothing is assumed, and nothing taken off.
          expect(vat.delivery.supplier).toBeNull();
          expect(vat.delivery.supplierVatPercent).toBeNull();
          expect(vat.delivery.net).toBe(vat.delivery.customer);
          expect(vat.supplier).toBe(vat.goods.supplier);
        } else {
          expect(vat.delivery.supplierVatPercent).toBe(rate / 100);
          // The VAT in the delivery cost: taken out of it at that rate,
          // never put on top.
          expect(vat.delivery.supplier).toBe(
            Math.round((costs.delivery * rate) / (10_000 + rate)),
          );
          near(
            vat.delivery.net,
            vat.delivery.customer - (vat.delivery.supplier ?? 0),
          );
          near(vat.supplier, vat.goods.supplier + (vat.delivery.supplier ?? 0));
        }
      }
      // The VAT of the final bill is what the customer block shows.
      expect(profit.final.vat.customer).toBe(profit.customer.vat);
    }
    // Both kinds of order are in the demo data, and a free delivery that
    // leaves the shop with VAT to get back.
    const finals = api.mock
      .db()
      .orders.map((order) => breakdown(order).final.vat.delivery);
    expect(finals.some((part) => part.supplier === null)).toBe(true);
    expect(finals.some((part) => (part.supplier ?? 0) > 0)).toBe(true);
    expect(finals.some((part) => part.net < 0)).toBe(true);
  });

  it("takes the VAT out of the delivery cost, and counts the cost without it", () => {
    const orders = api.mock.db().orders;
    // 4.50 at 19 % hold 0.72, as in the example of the API's document.
    const withRate = orders
      .map((order) => breakdown(order))
      .filter((profit) => profit.ordered.vat.delivery.supplierVatRate === 1900);
    expect(withRate.length).toBeGreaterThan(0);
    for (const { ordered, summary } of withRate) {
      expect(ordered.costs.delivery).toBe(450);
      expect(ordered.costs.deliveryVat).toBe(72);
      expect(summary.deliveryCostVat).toBe(72);
      // The profit is higher by that VAT than the costs as paid would give.
      const asPaid =
        ordered.costs.buying +
        ordered.costs.fulfilment +
        ordered.costs.delivery +
        ordered.costs.packaging +
        ordered.costs.paymentFee +
        ordered.costs.other;
      expect(
        Math.abs(ordered.netProfit - (ordered.revenue.total - asPaid) - 72),
      ).toBeLessThan(0.001);
    }
    // Without a rate: no VAT in the answer, and the whole cost counts.
    const without = orders
      .map((order) => breakdown(order))
      .filter((profit) => profit.ordered.vat.delivery.supplierVatRate === null);
    expect(without.length).toBeGreaterThan(0);
    for (const { ordered, final, summary } of without) {
      expect(ordered.costs.deliveryVat).toBeNull();
      expect(final.costs.deliveryVat).toBeNull();
      expect(summary.deliveryCostVat).toBeNull();
    }
    expect(without.some((profit) => profit.ordered.costs.delivery > 0)).toBe(
      true,
    );
  });

  it("rounds the VAT of the supplier once, for the order, not line by line", () => {
    const lines = api.mock
      .db()
      .orders.flatMap((order) => breakdown(order).lines)
      .map((line) => line.final.supplierVat)
      .filter((value): value is number => value !== null);
    // Lines with a fraction of a cent are in the demo data.
    expect(lines.some((value) => !Number.isInteger(value))).toBe(true);
    // And orders whose total is not the sum of the lines rounded to the cent.
    const apart = api.mock.db().orders.filter((order) => {
      const profit = breakdown(order);
      const cents = profit.lines.reduce(
        (total, line) => total + Math.round(line.final.supplierVat ?? 0),
        0,
      );
      return cents !== profit.final.vat.goods.supplier;
    });
    expect(apart.length).toBeGreaterThan(0);
  });
});

describe("cost and profit of an order", () => {
  it("shows the products, the summary and what the customer paid, with the figures of the API", async () => {
    const order = find(complete, "delivered order with every buying price");
    const profit = breakdown(order);
    await open(order);
    const card = await section();

    // One row per pack size, with the figures as the order ended.
    const table = within(card).getByRole("table");
    const line = profit.lines[0]!;
    const row = within(table).getByText(line.sku).closest("tr") as HTMLElement;
    expect(row).toHaveTextContent(line.name.en);
    expect(row).toHaveTextContent(
      `${line.packSize.value} ${line.packSize.unit}`,
    );
    expect(within(row).getByRole("rowheader")).toHaveTextContent(line.sku);
    const cells = figuresOf(row);
    // Quantity and discount, then the figures in the owner's order.
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual([
      "Product",
      "Quantity",
      "Discount",
      "Buying price",
      "Fulfilment cost",
      "Total buying cost excl. VAT",
      "Supplier VAT (Vorsteuer)",
      "Total supplier payment",
      "Selling price excl. VAT",
      "Customer VAT (Umsatzsteuer)",
      "Final price incl. VAT",
      "Gross profit",
      "Actual margin %",
      "Net VAT (Zahllast)",
    ]);
    expect(cells.map((cell) => cell.textContent)).toEqual([
      String(line.quantity.ordered),
      formatCost(line.final.discount),
      formatFine(line.final.buyingCost),
      formatFine(line.final.fulfilmentCost),
      formatFine(line.final.buyingTotal),
      formatTenth(line.final.supplierVat),
      formatTenth(line.final.supplierPayment),
      formatFine(line.final.netRevenue),
      formatFine(line.final.vat),
      formatFine(line.final.gross),
      formatFine(line.final.profit),
      formatPercent(line.final.marginPercent),
      formatTenth(line.final.netVat),
    ]);
    // Three decimals in the three columns that carry a tenth of a cent,
    // two in every other amount.
    cells.forEach((cell, index) => {
      if (index === 0 || index === 11) return;
      expect(cell.textContent).toMatch(
        [5, 6, 12].includes(index)
          ? /^−?€[\d,]+\.\d{3}$/
          : /^−?€[\d,]+\.\d{2}$/,
      );
    });

    const summary = within(card).getByRole("region", { name: "Order summary" });
    const list = within(summary).getByLabelText("Order summary");
    expect(valueOf(list, "Total product revenue")).toBe(
      formatFine(profit.summary.productRevenue),
    );
    expect(valueOf(list, "Total buying costs")).toBe(
      formatCost(profit.summary.buyingCosts),
    );
    expect(valueOf(list, "Total fulfilment costs")).toBe(
      formatCost(profit.summary.fulfilmentCosts),
    );
    expect(valueOf(list, "Delivery fees")).toBe(
      formatFine(profit.summary.deliveryFees),
    );
    // The row the API gave up has no place any more.
    expect(within(list).queryByText("Delivery revenue")).toBeNull();
    expect(valueOf(list, "Delivery cost")).toBe(
      formatCost(profit.summary.deliveryCost),
    );
    // The VAT in it stands under the label where the API sent one.
    const costVat = profit.summary.deliveryCostVat;
    const costRow = within(list).getByText("Delivery cost").closest("div");
    if (costVat !== null && costVat > 0) {
      expect(costRow).toHaveTextContent(`of which VAT ${formatFine(costVat)}`);
    } else {
      expect(costRow).not.toHaveTextContent("of which VAT");
    }
    expect(valueOf(list, "Packaging cost")).toBe(
      formatCost(profit.summary.packagingCost),
    );
    expect(valueOf(list, /Stripe processing fee/)).toBe(
      formatCost(profit.summary.paymentFee),
    );
    expect(valueOf(list, "Other operational costs")).toBe(
      formatCost(profit.summary.otherCosts),
    );
    expect(valueOf(list, "Profit as ordered")).toBe(
      formatFine(profit.summary.profitAsOrdered),
    );
    expect(valueOf(list, "Final net profit")).toBe(
      formatFine(profit.summary.netProfit),
    );
    expect(valueOf(list, "Actual profit margin")).toBe(
      formatPercent(profit.summary.marginPercent),
    );
    // The other expenses of the rule of before have no row any more.
    expect(within(list).queryByText("Other product costs")).toBeNull();
    // Nothing was refunded: no row and no block for it.
    expect(within(list).queryByText("Refund adjustments")).toBeNull();
    expect(within(card).queryByRole("region", { name: "Refunds" })).toBeNull();
    expect(
      within(summary).getByText(
        "All amounts without VAT, except the delivery fees and the delivery cost. The profit counts both without their VAT.",
      ),
    ).toBeInTheDocument();

    // The goods alone and the VAT of both sides, as the order ended.
    const goods = within(
      within(card).getByRole("region", { name: "Goods and VAT" }),
    ).getByLabelText("Goods and VAT");
    expect(valueOf(goods, "Total buying cost")).toBe(
      formatFine(profit.final.goods.buyingTotal),
    );
    expect(valueOf(goods, "Total supplier payment")).toBe(
      formatFine(profit.final.goods.supplierPayment),
    );
    expect(valueOf(goods, "Gross profit of the goods")).toBe(
      formatFine(profit.final.goods.grossProfit),
    );
    expect(valueOf(goods, "Margin of the goods")).toBe(
      formatPercent(profit.final.goods.marginPercent),
    );
    // The four rows of the goods, and no VAT among them any more.
    expect(
      [...goods.querySelectorAll("dt")].map((term) => term.textContent),
    ).toEqual([
      "Total buying cost",
      "Total supplier payment",
      "Gross profit of the goods",
      "Margin of the goods",
    ]);
    // The VAT in three groups under them: goods, delivery, total.
    const frame = within(card).getByRole("region", { name: "Goods and VAT" });
    expect(
      within(frame)
        .getAllByRole("heading", { level: 4 })
        .map((heading) => heading.textContent),
    ).toEqual(["Goods VAT", "Delivery VAT", "Total"]);
    const goodsVat = within(frame).getByLabelText("Goods VAT");
    expect(valueOf(goodsVat, "Customer VAT (Umsatzsteuer)")).toBe(
      formatFine(profit.final.vat.goods.customer),
    );
    expect(valueOf(goodsVat, "Supplier VAT (Vorsteuer)")).toBe(
      formatFine(profit.final.vat.goods.supplier),
    );
    expect(valueOf(goodsVat, "Net VAT – Goods (Zahllast)")).toBe(
      formatFine(profit.final.vat.goods.net),
    );
    const deliveryVat = within(frame).getByLabelText("Delivery VAT");
    expect(valueOf(deliveryVat, "Customer VAT (Umsatzsteuer)")).toBe(
      formatFine(profit.final.vat.delivery.customer),
    );
    expect(valueOf(deliveryVat, "Net VAT – Delivery (Zahllast)")).toBe(
      formatFine(profit.final.vat.delivery.net),
    );
    const totalVat = within(frame).getByLabelText("Total");
    expect(
      [...totalVat.querySelectorAll("dt")].map((term) => term.textContent),
    ).toEqual(["Total Net VAT (Zahllast)"]);
    expect(valueOf(totalVat, "Total Net VAT (Zahllast)")).toBe(
      formatFine(profit.final.vat.net),
    );
    expect(
      within(totalVat).getByText("Total Net VAT (Zahllast)").closest("div"),
    ).toHaveClass("font-semibold");
    expect(
      within(frame).getByText(
        'As the order ended. The goods without VAT, before the costs of the order itself. The VAT in the delivery fees is counted with the delivery only. Supplier VAT of the delivery is the VAT included in the delivery cost, at the VAT rate that was set when the order was placed; orders placed without a rate show "not on record".',
      ),
    ).toBeInTheDocument();

    const paid = within(
      within(card).getByRole("region", { name: "What the customer paid" }),
    ).getByLabelText("What the customer paid");
    expect(valueOf(paid, "Agreed")).toBe(formatMoney(order.totals.total));
    expect(valueOf(paid, "Paid")).toBe(formatMoney(order.payment.paidAmount));
    expect(valueOf(paid, "Refunded")).toBe(formatMoney(0));
    expect(valueOf(paid, "Kept")).toBe(formatMoney(order.payment.paidAmount));
    expect(valueOf(paid, "of which VAT")).toBe(
      formatMoney(order.finalTotals.vatTotal),
    );
    expect(within(paid).queryByText("Still to refund")).toBeNull();
    // Only reading: the section changes nothing.
    expect(api.calls.filter((call) => call.method !== "GET")).toEqual([]);
  });

  it("shows the delivery fees as the customer was charged them, with the VAT in them", async () => {
    const order = find(complete, "delivered order with every buying price");
    answerSummary({ deliveryFees: 499, deliveryFeesVat: 33 });
    await open(order);
    const list = await summaryList();
    expect(valueOf(list, "Delivery fees")).toBe("€4.99");
    const row = within(list).getByText("Delivery fees").closest("div");
    expect(row).toHaveTextContent("of which VAT €0.33");
    // The cost of the delivery is a row of its own and stays what it was.
    expect(valueOf(list, "Delivery cost")).toBe(
      formatCost(breakdown(order).summary.deliveryCost),
    );
  });

  it("shows a free delivery as €0.00, without a note on VAT", async () => {
    const order = find(complete, "delivered order with every buying price");
    answerSummary({ deliveryFees: 0, deliveryFeesVat: 0 });
    await open(order);
    const list = await summaryList();
    expect(valueOf(list, "Delivery fees")).toBe("€0.00");
    expect(
      within(list).getByText("Delivery fees").closest("div"),
    ).not.toHaveTextContent("of which VAT");
  });

  it("names the VAT in the delivery cost under it, on the left, as under the delivery fees", async () => {
    const order = find(complete, "delivered order with every buying price");
    // 6.99 at 19 % hold 1.12; the rows as paid would give 7.50, and the
    // API counts 5.87 of the delivery cost: 8.62.
    answerSummary({
      deliveryFees: 499,
      deliveryFeesVat: 40,
      deliveryCost: 699,
      deliveryCostVat: 112,
      profitAsOrdered: 862,
      refundAdjustment: 0,
      netProfit: 862,
    });
    await open(order);
    const list = await summaryList();
    // The amount of the row is what the delivery service is paid.
    expect(valueOf(list, "Delivery cost")).toBe("−€6.99");
    const term = within(list).getByText("Delivery cost");
    expect(term.tagName).toBe("DT");
    expect(term).toHaveTextContent("Delivery costof which VAT €1.12");
    // One row, and nothing of the line in the amount column.
    const row = term.closest("div") as HTMLElement;
    expect(row.querySelectorAll("dt, dd")).toHaveLength(2);
    expect(row.querySelector("dd")).not.toHaveTextContent("1.12");
    // The same element and classes as the line under the delivery fees.
    const line = within(term).getByText("of which VAT €1.12");
    const feesLine = within(within(list).getByText("Delivery fees")).getByText(
      "of which VAT €0.40",
    );
    expect(line.tagName).toBe(feesLine.tagName);
    expect(line.className).toBe(feesLine.className);
    expect(line).toHaveClass("block", "text-13", "text-ink-subtle");
    // The profit is the API's, not the rows added up.
    expect(valueOf(list, "Profit as ordered")).toBe("€8.62");
    expect(valueOf(list, "Final net profit")).toBe("€8.62");
    // No row of its own for the cost with or without its VAT.
    expect(
      [...list.querySelectorAll("dt")].filter((entry) =>
        /delivery cost/i.test(entry.textContent ?? ""),
      ),
    ).toHaveLength(1);
  });

  it.each([
    ["no VAT on record (null)", null],
    ["a VAT of 0", 0],
  ])(
    "shows no line under the delivery cost for %s",
    async (_what, deliveryCostVat) => {
      const order = find(complete, "delivered order with every buying price");
      answerSummary({ deliveryCost: 699, deliveryCostVat });
      await open(order);
      const list = await summaryList();
      expect(valueOf(list, "Delivery cost")).toBe("−€6.99");
      expect(
        within(list).getByText("Delivery cost").closest("div"),
      ).not.toHaveTextContent("of which VAT");
    },
  );

  it("names the VAT rate of the delivery service where the order has one on record", async () => {
    const order = find(
      (entry) =>
        complete(entry) &&
        breakdown(entry).final.vat.delivery.supplier !== null,
      "delivered order with a VAT rate of the delivery service",
    );
    const { delivery } = breakdown(order).final.vat;
    expect(delivery.supplierVatPercent).toBe(19);
    await open(order);
    const list = within(
      within(await section()).getByRole("region", { name: "Goods and VAT" }),
    ).getByLabelText("Delivery VAT");
    expect(
      [...list.querySelectorAll("dt")].map((term) => term.textContent),
    ).toEqual([
      "Customer VAT (Umsatzsteuer)",
      "Supplier VAT (Vorsteuer, 19 %)",
      "Net VAT – Delivery (Zahllast)",
    ]);
    expect(valueOf(list, "Supplier VAT (Vorsteuer, 19 %)")).toBe(
      formatFine(delivery.supplier),
    );
    expect(within(list).queryByText("not on record")).toBeNull();
  });

  it('says "not on record" for an order placed without a rate, and keeps the total it had', async () => {
    const order = find(
      (entry) =>
        complete(entry) &&
        breakdown(entry).final.vat.delivery.supplier === null,
      "delivered order without a VAT rate of the delivery service",
    );
    const { vat } = breakdown(order).final;
    expect(vat.delivery.supplierVatPercent).toBeNull();
    await open(order);
    const frame = within(await section()).getByRole("region", {
      name: "Goods and VAT",
    });
    const list = within(frame).getByLabelText("Delivery VAT");
    // No rate in the label, and words in place of an amount: not €0.00.
    expect(
      [...list.querySelectorAll("dt")].map((term) => term.textContent),
    ).toEqual([
      "Customer VAT (Umsatzsteuer)",
      "Supplier VAT (Vorsteuer)",
      "Net VAT – Delivery (Zahllast)",
    ]);
    expect(valueOf(list, "Supplier VAT (Vorsteuer)")).toBe("not on record");
    expect(breakdown(order).summary.deliveryCostVat).toBeNull();
    expect(
      within(await summaryList())
        .getByText("Delivery cost")
        .closest("div"),
    ).not.toHaveTextContent("of which VAT");
    // Nothing was taken off for the delivery: the total is the VAT of the
    // bill less the VAT of the goods' supplier, what the card showed before.
    expect(vat.supplier).toBe(vat.goods.supplier);
    expect(vat.net).toBe(vat.customer - vat.goods.supplier);
    expect(
      valueOf(
        within(frame).getByLabelText("Total"),
        "Total Net VAT (Zahllast)",
      ),
    ).toBe(formatFine(vat.net));
  });

  it("shows a free delivery as the API states it: no VAT from the customer, and a negative net VAT", async () => {
    const order = find(complete, "delivered order with every buying price");
    // A delivery that cost the shop 6.99 at 19 % and the customer nothing.
    answerVat({
      customer: 84,
      supplier: 162,
      net: -78,
      goods: { customer: 84, supplier: 50, net: 34 },
      delivery: {
        customer: 0,
        supplier: 112,
        net: -112,
        supplierVatRate: 1900,
        supplierVatPercent: 19,
      },
    });
    await open(order);
    const frame = within(await section()).getByRole("region", {
      name: "Goods and VAT",
    });
    const goodsVat = within(frame).getByLabelText("Goods VAT");
    expect(valueOf(goodsVat, "Customer VAT (Umsatzsteuer)")).toBe("€0.84");
    expect(valueOf(goodsVat, "Supplier VAT (Vorsteuer)")).toBe("€0.50");
    expect(valueOf(goodsVat, "Net VAT – Goods (Zahllast)")).toBe("€0.34");
    const deliveryVat = within(frame).getByLabelText("Delivery VAT");
    expect(valueOf(deliveryVat, "Customer VAT (Umsatzsteuer)")).toBe("€0.00");
    expect(valueOf(deliveryVat, "Supplier VAT (Vorsteuer, 19 %)")).toBe(
      "€1.12",
    );
    expect(valueOf(deliveryVat, "Net VAT – Delivery (Zahllast)")).toBe(
      "−€1.12",
    );
    expect(
      valueOf(
        within(frame).getByLabelText("Total"),
        "Total Net VAT (Zahllast)",
      ),
    ).toBe("−€0.78");
  });

  it("shows the VAT of a paid delivery as the API states it: 0.40 from the customer, 1.12 in the cost", async () => {
    const order = find(complete, "delivered order with every buying price");
    // Delivery fees of 4.99 holding 0.40, a delivery cost of 6.99 at 19 %.
    answerVat({
      customer: 124,
      supplier: 162,
      net: -38,
      goods: { customer: 84, supplier: 50, net: 34 },
      delivery: {
        customer: 40,
        supplier: 112,
        net: -72,
        supplierVatRate: 1900,
        supplierVatPercent: 19,
      },
    });
    await open(order);
    const frame = within(await section()).getByRole("region", {
      name: "Goods and VAT",
    });
    const deliveryVat = within(frame).getByLabelText("Delivery VAT");
    expect(valueOf(deliveryVat, "Customer VAT (Umsatzsteuer)")).toBe("€0.40");
    expect(valueOf(deliveryVat, "Supplier VAT (Vorsteuer, 19 %)")).toBe(
      "€1.12",
    );
    expect(valueOf(deliveryVat, "Net VAT – Delivery (Zahllast)")).toBe(
      "−€0.72",
    );
  });

  it("prints a rate of 0 % and its €0.00 as figures, not as missing", async () => {
    const order = find(complete, "delivered order with every buying price");
    answerVat({
      customer: 133,
      supplier: 50,
      net: 83,
      goods: { customer: 84, supplier: 50, net: 34 },
      delivery: {
        customer: 49,
        supplier: 0,
        net: 49,
        supplierVatRate: 0,
        supplierVatPercent: 0,
      },
    });
    await open(order);
    const list = within(
      within(await section()).getByRole("region", { name: "Goods and VAT" }),
    ).getByLabelText("Delivery VAT");
    expect(valueOf(list, "Supplier VAT (Vorsteuer, 0 %)")).toBe("€0.00");
    expect(within(list).queryByText("not on record")).toBeNull();
  });

  it("colours the net profit by its sign", async () => {
    const order = find(complete, "delivered order with every buying price");
    const profit = breakdown(order);
    await open(order);
    const card = await section();
    const value = within(card)
      .getByText("Final net profit")
      .closest("div")
      ?.querySelector("dd");
    const cents = Math.round(profit.summary.netProfit);
    if (cents > 0) expect(value).toHaveClass("text-success-fg");
    else if (cents < 0) expect(value).toHaveClass("text-danger-fg");
    else expect(value).not.toHaveClass("text-success-fg", "text-danger-fg");
  });

  it("opens a row to the calculation of one pack", async () => {
    const order = find(complete, "delivered order with every buying price");
    const line = breakdown(order).lines[0]!;
    const steps = line.unit.calculation!;
    const { user } = await open(order);
    const card = await section();
    const toggle = within(card).getAllByRole("button", {
      name: /^Show the calculation of one pack of /,
    })[0]!;
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(card).queryByText("Supplier buying price")).toBeNull();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const panel = within(card)
      .getByText("How the price of one pack comes about")
      .closest("div") as HTMLElement;
    expect(valueOf(panel, "Supplier buying price")).toBe(
      formatExact(steps.cost),
    );
    expect(line.unit.basis).toBe("margin");
    expect(valueOf(panel, "Fulfilment (10 %)")).toBe(
      formatExact(steps.fulfilment),
    );
    expect(valueOf(panel, "Buying cost without VAT")).toBe(
      formatExact(steps.buyingTotal),
    );
    expect(
      valueOf(
        panel,
        `VAT of the supplier (${formatPercent(line.unit.supplierVatPercent)})`,
      ),
    ).toBe(formatExact(steps.supplierVat));
    expect(valueOf(panel, "Paid to the supplier")).toBe(
      formatExact(steps.supplierPayment),
    );
    expect(valueOf(panel, "Margin (40 %)")).toBe(formatExact(steps.margin));
    expect(valueOf(panel, "Selling price before VAT")).toBe(
      formatExact(steps.net),
    );
    expect(valueOf(panel, `VAT (${formatPercent(line.vatPercent)})`)).toBe(
      formatExact(steps.vat),
    );
    expect(valueOf(panel, "Final customer selling price")).toBe(
      formatMoney(steps.price),
    );
    // The rows in the order of the documentation.
    expect(
      [...panel.querySelectorAll("dt")].map((term) => term.textContent),
    ).toEqual([
      "Supplier buying price",
      "Fulfilment (10 %)",
      "Buying cost without VAT",
      `VAT of the supplier (${formatPercent(line.unit.supplierVatPercent)})`,
      "Paid to the supplier",
      "Margin (40 %)",
      "Selling price before VAT",
      `VAT (${formatPercent(line.vatPercent)})`,
      "Final customer selling price",
    ]);
    // Priced by the margin: nothing says "markup" or "on top".
    expect(within(panel).queryByText(/Markup|on top/)).toBeNull();

    await user.click(toggle);
    expect(within(card).queryByText("Supplier buying price")).toBeNull();
  });

  it("shows an order from before the margin formula as it was priced then", async () => {
    const order = find(
      earlier,
      "delivered order from before the margin formula",
    );
    const line = breakdown(order).lines[0]!;
    const steps = line.unit.calculation!;
    expect(line.unit.basis).toBe("markup");
    const { user } = await open(order);
    const card = await section();
    await user.click(
      within(card).getAllByRole("button", {
        name: /^Show the calculation of one pack of /,
      })[0]!,
    );
    const panel = within(card)
      .getByText("How the price of one pack comes about")
      .closest("div") as HTMLElement;
    expect(
      within(panel).getByText(/Ordered before the margin formula/),
    ).toBeInTheDocument();
    // Its percentages were added on top, and are named so: nothing is converted.
    expect(valueOf(panel, "Fulfilment (on top, 10 %)")).toBe(
      formatExact(steps.fulfilment),
    );
    expect(valueOf(panel, "Markup (35 %)")).toBe(formatExact(steps.margin));
    expect(within(panel).queryByText(/^Margin \(/)).toBeNull();
    expect(valueOf(panel, "Buying cost without VAT")).toBe(
      formatExact(steps.buyingTotal),
    );
    expect(valueOf(panel, "Final customer selling price")).toBe(
      formatMoney(steps.price),
    );
    // 10 % on top of the buying price, not 10 % of the result.
    expect(steps.fulfilment).toBeCloseTo(steps.cost * 0.1, 3);
  });

  it("says when the price charged was set by hand or reduced", async () => {
    const order = find(settled, "delivered order");
    // Every fifth article of the mock has a price set by hand.
    const item = order.items[0]!;
    item.sku = "RF-00005";
    const line = breakdown(order).lines[0]!;
    expect(line.unit.priceMode).toBe("manual");
    expect(line.unit.calculation?.price).not.toBe(line.unit.price);
    const { user } = await open(order);
    const card = await section();
    await user.click(
      within(card).getAllByRole("button", {
        name: /^Show the calculation of one pack of /,
      })[0]!,
    );
    const panel = within(card)
      .getByText("How the price of one pack comes about")
      .closest("div") as HTMLElement;
    expect(
      valueOf(
        panel,
        line.unit.regularPrice === null
          ? "Charged (price set by hand)"
          : "Charged (price set by hand, reduced)",
      ),
    ).toBe(formatMoney(line.unit.price));
  });

  it("names a product without a buying price and warns that the profit is too high", async () => {
    const order = find(settled, "delivered order");
    // Every ninth article of the mock has no buying price.
    order.items[0]!.sku = "RF-00009";
    const profit = breakdown(order);
    expect(profit.complete).toBe(false);
    await open(order);
    const card = await section();
    expect(
      within(card).getByText(
        `The buying price of ${profit.linesWithoutCost} product${profit.linesWithoutCost === 1 ? "" : "s"} is not known: the profit shown is too high.`,
      ),
    ).toBeInTheDocument();
    const row = within(card).getByText("RF-00009").closest("tr") as HTMLElement;
    expect(row).toHaveTextContent("buying price not known");
    const cells = figuresOf(row).map((cell) => cell.textContent);
    // What the customer paid is known: selling price, its VAT, final price.
    expect([cells[7], cells[8], cells[9]]).toEqual([
      formatFine(profit.lines[0]!.final.netRevenue),
      formatFine(profit.lines[0]!.final.vat),
      formatFine(profit.lines[0]!.final.gross),
    ]);
    // Buying price, fulfilment, buying cost, supplier VAT and payment,
    // profit, margin and net VAT: not known.
    expect([2, 3, 4, 5, 6, 10, 11, 12].map((index) => cells[index])).toEqual([
      "–",
      "–",
      "–",
      "–",
      "–",
      "–",
      "–",
      "–",
    ]);
    // Without a buying price there is no calculation to open.
    expect(
      within(row).queryByRole("button", { name: /calculation of one pack/ }),
    ).toBeNull();
  });

  it("marks the payment fee as actual or as an estimate", async () => {
    // In the mock Stripe has reported the fee of every second paid order,
    // and every sixth order is from before order costs were kept.
    const withCosts = (entry: OrderRecord) =>
      settled(entry) && digitsOf(entry.orderNumber) % 6 !== 0;
    const reported = find(
      (entry) => withCosts(entry) && digitsOf(entry.orderNumber) % 2 === 0,
      "paid order with a reported fee",
    );
    const view = await open(reported);
    let card = await section();
    let fee = within(card).getByText("Stripe processing fee").closest("div");
    expect(fee).toHaveTextContent("actual");
    expect(
      within(card).queryByText(
        "The payment fee is an estimate until Stripe reports it.",
      ),
    ).toBeNull();
    view.unmount();

    const waiting = find(
      (entry) => withCosts(entry) && digitsOf(entry.orderNumber) % 2 === 1,
      "paid order with an estimated fee",
    );
    await open(waiting);
    card = await section();
    fee = within(card).getByText("Stripe processing fee").closest("div");
    expect(fee).toHaveTextContent("estimate");
    expect(
      within(card).getByText(
        "The payment fee is an estimate until Stripe reports it.",
      ),
    ).toBeInTheDocument();
  });

  it("says what kind of figures these are: not paid, cancelled, from before the costs were kept", async () => {
    const pending = find(
      (entry) => entry.status === "pending_payment",
      "order that waits for its payment",
    );
    let view = await open(pending);
    let card = await section();
    expect(
      within(card).getByText(
        "Not paid yet: these figures are what is expected.",
      ),
    ).toBeInTheDocument();
    view.unmount();

    const cancelled = find(
      (entry) => entry.status === "cancelled",
      "cancelled order",
    );
    view = await open(cancelled);
    card = await section();
    expect(
      within(card).getByText(
        "Cancelled: only what the order still cost is shown.",
      ),
    ).toBeInTheDocument();
    view.unmount();

    const early = find(
      (entry) => digitsOf(entry.orderNumber) % 6 === 0,
      "order from before order costs were kept",
    );
    await open(early);
    card = await section();
    expect(
      within(card).getByText("Placed before order costs were recorded."),
    ).toBeInTheDocument();
  });

  it("loads the breakdown again after a correction, and shows what refunds changed", async () => {
    const correctable = (entry: OrderRecord) =>
      complete(entry) &&
      entry.totals.discount === 0 &&
      entry.totals.rewards === 0 &&
      entry.items.some((item) => item.quantity > 1);
    const order = find(correctable, "delivered order with more than one unit");
    const item = order.items.find((entry) => entry.quantity > 1)!;
    const before = breakdown(order);
    const { user } = await open(order);
    let card = await section();
    await waitFor(() => expect(profitCalls()).toHaveLength(1));
    expect(within(card).queryByRole("region", { name: "Refunds" })).toBeNull();

    await user.click(
      screen.getByRole("button", {
        name: new RegExp(`Correct the delivered units of ${item.name.en}`),
      }),
    );
    const dialog = await screen.findByRole("alertdialog");
    const units = within(dialog).getByRole("textbox", {
      name: "Units delivered",
    });
    await user.clear(units);
    await user.type(units, String(item.quantity - 1));
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Reason" }),
      "damaged",
    );
    await user.click(
      within(dialog).getByRole("button", {
        name: `Correct and lower the bill by ${formatMoney(item.unitPrice)}`,
      }),
    );

    // The order was loaded again, and its breakdown with it.
    await waitFor(() => expect(profitCalls().length).toBeGreaterThan(1));
    const after = breakdown(order);
    expect(after.summary.refundAdjustment).not.toBe(0);
    card = await section();
    const row = (
      await within(card).findByText(
        `${item.quantity} ordered, ${item.quantity - 1} kept`,
      )
    ).closest("tr") as HTMLElement;
    // The revenue as it ended, with the ordered one crossed out next to it.
    const line = after.lines.find(
      (entry) => entry.variantId === item.variantId,
    )!;
    const revenue = within(row).getAllByRole("cell")[7]!;
    expect(revenue).toHaveTextContent(formatFine(line.final.netRevenue));
    expect(within(revenue).getByText("As ordered:")).toBeInTheDocument();
    expect(revenue.querySelector("s")).toHaveTextContent(
      formatFine(line.ordered.netRevenue),
    );
    // The unit went back on the shelf: its buying price was not spent.
    const buying = within(row).getAllByRole("cell")[2]!;
    expect(buying).toHaveTextContent(formatFine(line.final.buyingCost));
    expect(buying.querySelector("s")).toHaveTextContent(
      formatFine(line.ordered.buyingCost),
    );
    // The VAT of the supplier follows, with three decimals in both.
    const supplierVat = within(row).getAllByRole("cell")[5]!;
    expect(supplierVat).toHaveTextContent(formatTenth(line.final.supplierVat));
    expect(supplierVat.querySelector("s")).toHaveTextContent(
      formatTenth(line.ordered.supplierVat),
    );

    const list = within(
      within(card).getByRole("region", { name: "Order summary" }),
    ).getByLabelText("Order summary");
    // The rows of the order as it was agreed stay; the adjustment follows.
    expect(valueOf(list, "Profit as ordered")).toBe(
      formatFine(before.summary.profitAsOrdered),
    );
    expect(valueOf(list, "Refund adjustments")).toBe(
      formatFine(after.summary.refundAdjustment),
    );
    expect(valueOf(list, "Final net profit")).toBe(
      formatFine(after.summary.netProfit),
    );
    const refunds = within(
      within(card).getByRole("region", { name: "Refunds" }),
    ).getByLabelText("Refunds");
    expect(valueOf(refunds, "Revenue given back")).toBe(
      formatFine(after.refunds.revenue),
    );
    expect(valueOf(refunds, "Costs recovered")).toBe(
      formatFine(after.refunds.costsRecovered),
    );
    const paid = within(
      within(card).getByRole("region", { name: "What the customer paid" }),
    ).getByLabelText("What the customer paid");
    expect(valueOf(paid, "Still to refund")).toBe(
      formatMoney(after.customer.pendingRefund),
    );
  });
});

describe("the figures that carry a tenth of a cent", () => {
  /** The API answers `profit` for the order once, in place of the mock. */
  function answerOnce(profit: ReturnType<typeof breakdown>) {
    const real = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!url.endsWith("/profit")) return real(input, init);
        vi.stubGlobal("fetch", real);
        return new Response(JSON.stringify(profit), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );
  }

  it("prints the example of the documentation: 21.4, 327.4 and 14.6", async () => {
    const order = find(complete, "delivered order with every buying price");
    const profit = breakdown(order);
    const line = profit.lines[0]!;
    // Two packs that cost 3.06 together at 7 %, sold for 5.46.
    const figures = {
      ...line.final,
      buyingTotal: 306,
      supplierVat: 21.4,
      supplierPayment: 327.4,
      vat: 36,
      netVat: 14.6,
    };
    line.ordered = figures;
    line.final = { ...figures };
    answerOnce(profit);
    await open(order);
    const card = await section();
    const row = within(within(card).getByRole("table"))
      .getByText(line.sku)
      .closest("tr") as HTMLElement;
    const cells = figuresOf(row);
    expect(cells[5]).toHaveTextContent("€0.214");
    expect(cells[6]).toHaveTextContent("€3.274");
    expect(cells[12]).toHaveTextContent("€0.146");
    // Ordered and final are the same: nothing is crossed out.
    expect(row.nextElementSibling?.querySelector("s")).toBeNull();
    // The order keeps two decimals, and shows what the API answers.
    const goods = within(
      within(card).getByRole("region", { name: "Goods and VAT" }),
    ).getByLabelText("Goods VAT");
    expect(valueOf(goods, "Supplier VAT (Vorsteuer)")).toBe(
      formatFine(profit.final.vat.goods.supplier),
    );
    expect(valueOf(goods, "Supplier VAT (Vorsteuer)")).toMatch(/\.\d{2}$/);
  });

  it("crosses the ordered value out when it differs in the third decimal only", async () => {
    const order = find(complete, "delivered order with every buying price");
    const profit = breakdown(order);
    const line = profit.lines[0]!;
    // 0.164 as it ended against 0.160 as ordered: the same to the cent.
    line.final = {
      ...line.final,
      supplierVat: 16.4,
      supplierPayment: 250.4,
      netVat: -3.4,
    };
    line.ordered = {
      ...line.ordered,
      supplierVat: 16,
      supplierPayment: 250,
      netVat: -3,
      // To the cent the same, and a column of two decimals: not crossed out.
      buyingTotal: (line.final.buyingTotal ?? 0) + 0.004,
    };
    answerOnce(profit);
    await open(order);
    const card = await section();
    const row = within(within(card).getByRole("table"))
      .getByText(line.sku)
      .closest("tr") as HTMLElement;
    const cells = figuresOf(row);
    expect(cells[5]).toHaveTextContent("€0.164");
    expect(cells[5]!.querySelector("s")).toHaveTextContent("€0.160");
    expect(cells[6]!.querySelector("s")).toHaveTextContent("€2.500");
    // A negative net VAT keeps the minus sign of the other amounts.
    expect(cells[12]).toHaveTextContent("−€0.034");
    expect(cells[12]!.querySelector("s")).toHaveTextContent("−€0.030");
    expect(cells[4]!.querySelector("s")).toBeNull();
  });
});

describe("who sees cost and profit", () => {
  it("shows no section and asks nothing without the right to see costs and profit", async () => {
    const order = find(settled, "delivered order");
    await open(order, [
      "orders.read",
      "orders.manage",
      "payments.read",
      "payments.manage",
      "customers.read",
    ]);
    await screen.findByRole("table", {
      name: new RegExp(`Items of ${order.orderNumber}`),
    });
    expect(
      screen.queryByRole("region", { name: "Cost & profit" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Final net profit")).not.toBeInTheDocument();
    expect(profitCalls()).toEqual([]);
  });

  it("shows the section to a role that may only read", async () => {
    const order = find(complete, "delivered order with every buying price");
    await open(order, ["orders.read", "finance.read"]);
    const card = await section();
    expect(
      await within(card).findByText("Final net profit"),
    ).toBeInTheDocument();
    expect(profitCalls().map((call) => call.path)).toEqual([
      `/v1/admin/finance/orders/${order.id}/profit`,
    ]);
  });

  it("is refused by the API without the permission, whatever the panel shows", async () => {
    await api.signIn("orders");
    const order = find(settled, "delivered order");
    await expect(
      api.request("GET", `/v1/admin/finance/orders/${order.id}/profit`),
    ).rejects.toThrow(/answered 403/);
    await expect(
      api.request("GET", "/v1/admin/finance/settings"),
    ).rejects.toThrow(/answered 403/);
  });
});

describe("the products where the table has no room", () => {
  it("lists every figure under its label instead of scrolling sideways", async () => {
    // jsdom has no layout: say that the table needs more than the card has.
    const needed = vi
      .spyOn(Element.prototype, "scrollWidth", "get")
      .mockReturnValue(1200);
    const room = vi
      .spyOn(Element.prototype, "clientWidth", "get")
      .mockReturnValue(700);
    try {
      const order = find(complete, "delivered order with every buying price");
      const line = breakdown(order).lines[0]!;
      const { user } = await open(order);
      const card = await section();
      const list = await within(card).findByRole("list", {
        name: `Cost and profit of the products of ${order.orderNumber}`,
      });
      expect(within(card).queryByRole("table")).toBeNull();

      const item = within(list).getByText(line.sku).closest("li")!;
      expect(item).toHaveTextContent(line.name.en);
      // The same thirteen figures as the columns of the table, in its order.
      expect(
        [...item.querySelectorAll("dl:first-of-type > div")].map((entry) => [
          entry.querySelector("dt")?.textContent,
          entry.querySelector("dd")?.textContent,
        ]),
      ).toEqual([
        ["Quantity", String(line.quantity.ordered)],
        ["Discount", formatCost(line.final.discount)],
        ["Buying price", formatFine(line.final.buyingCost)],
        ["Fulfilment cost", formatFine(line.final.fulfilmentCost)],
        ["Total buying cost excl. VAT", formatFine(line.final.buyingTotal)],
        ["Supplier VAT (Vorsteuer)", formatTenth(line.final.supplierVat)],
        ["Total supplier payment", formatTenth(line.final.supplierPayment)],
        ["Selling price excl. VAT", formatFine(line.final.netRevenue)],
        ["Customer VAT (Umsatzsteuer)", formatFine(line.final.vat)],
        ["Final price incl. VAT", formatFine(line.final.gross)],
        ["Gross profit", formatFine(line.final.profit)],
        ["Actual margin %", formatPercent(line.final.marginPercent)],
        ["Net VAT (Zahllast)", formatTenth(line.final.netVat)],
      ]);

      // The calculation of one pack opens here as well.
      await user.click(
        within(item).getByRole("button", {
          name: /^Show the calculation of one pack of /,
        }),
      );
      expect(
        within(item).getByText("How the price of one pack comes about"),
      ).toBeInTheDocument();
    } finally {
      needed.mockRestore();
      room.mockRestore();
    }
  });
});
