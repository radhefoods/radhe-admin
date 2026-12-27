// Section 32: costs and profit of an order
// (docs/reference/backend/order-profit.md).

import { z } from "zod";
import type {
  MarkupRule,
  OrderFigures,
  OrderProfit,
  PriceBasis,
  PriceMode,
  PriceRule,
  ProfitLine,
  ProfitLineFigures,
} from "../../src/lib/api/types/index.ts";
import type { Db, OrderRecord } from "../db.ts";
import { vatOf } from "../domain.ts";
import { fail, json } from "../http.ts";
import {
  buyingCostOf,
  markupChargesOf,
  priceFromCost,
  priceFromMarkup,
  roundCents,
} from "../pricing.ts";
import type { Router } from "../router.ts";

/** Percent with at most two decimals. */
const twoDecimals = (value: number) =>
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-9;

const cost = z.number().int().min(0).max(1_000_000);

/**
 * The whole document, every time; unknown keys are refused as the API
 * refuses them. The VAT rate of the delivery service alone may be left
 * out: the stored one then stays. `null` clears it.
 */
const orderCostsBody = z.strictObject({
  deliveryCost: cost,
  deliveryCostVatRate: z
    .number()
    .int()
    .min(0)
    .max(10_000)
    .nullable()
    .optional(),
  packagingCost: cost,
  otherCost: cost,
  paymentFee: z.strictObject({
    percent: z.number().min(0).max(100).refine(twoDecimals, {
      message: "percent must have at most 2 decimal places",
    }),
    fixed: z.number().int().min(0).max(10_000),
  }),
});

// --- What the real API copies into an order when it is placed ---------------------
//
// The buying price of every pack, the price rule of its product and the
// costs of an order. The demo orders do not carry them, so they are worked
// out here, the same way for the same order every time.

/** Cents with four decimals, as the API keeps them. */
const fine = (value: number) => {
  const rounded = Math.round(value * 10_000) / 10_000;
  return rounded === 0 ? 0 : rounded;
};

/** A tenth of a cent, halves up: three decimals of a euro. */
const tenth = (value: number) => roundCents(value * 10) / 10;

/** The VAT the supplier adds to a buying cost, not rounded. */
const supplierVatOn = (buyingTotal: number, supplierVatRate: number) =>
  (buyingTotal * supplierVatRate) / 10_000;

/** The owner's rule: 10 % fulfilment and 40 % margin, both shares of the result. */
const RULE: PriceRule = { fulfilmentPercent: 10, marginPercent: 40 };

/** The rule of before 2026-12-07: 10 % and 35 % on top of the buying price. */
const MARKUP_RULE: MarkupRule = {
  fulfilmentPercent: 10,
  extraPercent: 0,
  extraAmount: 0,
  markupPercent: 35,
};

/** The digits of an article or order number: "RF-00042" is 42. */
const digitsOf = (text: string) => Number(text.replace(/\D/g, "")) || 0;

type Item = OrderRecord["items"][number];

/**
 * What Stripe reported as the fee of a payment, `null` until it did. In
 * the demo, Stripe has reported the fee of every second paid order.
 */
export function reportedPaymentFeeOf(
  order: Pick<OrderRecord, "orderNumber" | "payment">,
): number | null {
  const paid = order.payment.paidAmount > 0;
  return paid && digitsOf(order.orderNumber) % 2 === 0
    ? Math.round((order.payment.amount * 1.5) / 100) + 25
    : null;
}

/**
 * Every seventh demo order is "from before the margin formula": it was
 * priced by the markup and is worked out as it was then.
 */
export const pricedByMarkup = (order: Pick<OrderRecord, "orderNumber">) =>
  digitsOf(order.orderNumber) % 7 === 0;

/** What one pack cost, how its price was set and what handling it cost. */
interface Costing {
  cost: number | null;
  priceMode: PriceMode;
  basis: PriceBasis;
  rule: PriceRule | MarkupRule;
  /** The fulfilment of one pack; 0 without a buying price. */
  fulfilment: number;
}

/**
 * A buying price for which the margin rule gives exactly `listed`, or
 * `null` when the rule cannot give that price: every step is rounded to
 * the cent, so not every price is one the rule reaches.
 */
function costFor(listed: number, vatRate: number): number | null {
  const net = listed / (1 + vatRate / 10_000);
  const near = Math.round(net * (1 - RULE.marginPercent / 100));
  for (const buyingTotal of [near, near - 1, near + 1, near - 2, near + 2]) {
    const cost = fine(buyingTotal * (1 - RULE.fulfilmentPercent / 100));
    if (cost > 0 && priceFromCost(cost, RULE, vatRate).price === listed) {
      return cost;
    }
  }
  return null;
}

/**
 * What one pack cost and how its price was set. Most prices follow the
 * rule; every fifth article has a price set by hand, above what the rule
 * gives, and so has one whose price the rule cannot give; every ninth has
 * no buying price, so that the panel can be seen saying so.
 */
function costingOf(item: Item, markup: boolean): Costing {
  const number = digitsOf(item.sku);
  const basis: PriceBasis = markup ? "markup" : "margin";
  const rule = markup ? MARKUP_RULE : RULE;
  if (number % 9 === 0) {
    return { cost: null, priceMode: "auto", basis, rule, fulfilment: 0 };
  }
  const listed = item.regularUnitPrice ?? item.unitPrice;
  const net = listed / (1 + item.vatRate / 10_000);
  const byHand = number % 5 === 0;
  if (markup) {
    // Rule: cost × 1.10 × 1.35 is the net price. By hand: sold dearer.
    const cost = fine(net / (byHand ? 1.75 : 1.485));
    return {
      cost,
      priceMode: byHand ? "manual" : "auto",
      basis,
      rule,
      fulfilment: markupChargesOf(cost, MARKUP_RULE),
    };
  }
  // Rule: cost ÷ 0.9 ÷ 0.6 is the net price. By hand: sold dearer.
  const exact = byHand ? null : costFor(listed, item.vatRate);
  const cost = exact ?? fine(net * 0.45);
  return {
    cost,
    priceMode: exact === null ? "manual" : "auto",
    basis,
    rule,
    fulfilment: buyingCostOf(cost, RULE.fulfilmentPercent) - cost,
  };
}

/**
 * The costs of an order as they were when it was placed; the delivery cost
 * is what the delivery service is paid, VAT included. Every sixth demo
 * order is "from before they were kept" and has none.
 */
function snapshotOf(order: OrderRecord): OrderProfit["costs"] {
  if (digitsOf(order.orderNumber) % 6 === 0) return null;
  return {
    delivery: 450,
    packaging: 80,
    other: 20,
    paymentFeePercent: 1.5,
    paymentFeeFixed: 25,
  };
}

/**
 * The VAT rate of the delivery service kept with the order: what the
 * settings stated when it was placed. Every third demo order was placed
 * "while none was stated" (and so was every order from before the costs
 * were kept): it has `null`, and nothing is assumed for it. The others
 * have 19 %.
 */
export function deliveryVatRateOf(
  order: Pick<OrderRecord, "orderNumber">,
): number | null {
  return digitsOf(order.orderNumber) % 3 === 0 ? null : 1900;
}

/** Units per pack size that came back through a return and went on the shelf again. */
function restockedOf(db: Db, order: OrderRecord): Map<string, number> {
  const restocked = new Map<string, number>();
  for (const record of db.returns) {
    if (record.orderId !== order.id) continue;
    if (record.status !== "completed" || !record.restockedAt) continue;
    for (const item of record.items) {
      const units = item.approvedQuantity ?? item.quantity;
      restocked.set(
        item.variantId,
        (restocked.get(item.variantId) ?? 0) + units,
      );
    }
  }
  return restocked;
}

// --- The breakdown, as `order-profit.ts` of the API works it out -----------------

const percent = (part: number, whole: number): number | null =>
  whole > 0 ? Number(((part * 100) / whole).toFixed(2)) : null;

const sum = (values: (number | null)[]): number =>
  fine(values.reduce<number>((total, value) => total + (value ?? 0), 0));

/** The net delivery fee of the agreed bill: its share of each VAT rate, without that VAT. */
function deliveryNetOf(order: OrderRecord): number {
  if (order.totals.deliveryFee === 0) return 0;
  const goods = new Map<number, number>();
  for (const item of order.items) {
    goods.set(item.vatRate, (goods.get(item.vatRate) ?? 0) + item.lineTotal);
  }
  let net = 0;
  for (const part of order.totals.vat) {
    const share = Math.max(0, part.gross - (goods.get(part.vatRate) ?? 0));
    net += share - vatOf(share, part.vatRate);
  }
  return net;
}

function figuresOf(
  item: Item,
  costing: Costing,
  state: Pick<
    ProfitLineFigures,
    "units" | "gross" | "discount" | "vat" | "costUnits" | "handledUnits"
  >,
): ProfitLineFigures {
  const netRevenue = state.gross - state.vat;
  if (costing.cost === null) {
    return {
      ...state,
      netRevenue,
      buyingCost: null,
      fulfilmentCost: null,
      buyingTotal: null,
      supplierVat: null,
      supplierPayment: null,
      profit: null,
      marginPercent: null,
      netVat: null,
    };
  }
  const buyingCost = fine(costing.cost * state.costUnits);
  const fulfilmentCost = fine(costing.fulfilment * state.handledUnits);
  const buyingTotal = fine(buyingCost + fulfilmentCost);
  // The demo orders record no rate of the supplier: that of the line counts.
  // To a tenth of a cent: the order rounds once, the line shows its share.
  const supplierVat = tenth(supplierVatOn(buyingTotal, item.vatRate));
  const profit = fine(netRevenue - buyingTotal);
  return {
    ...state,
    netRevenue,
    buyingCost,
    fulfilmentCost,
    buyingTotal,
    supplierVat,
    supplierPayment: fine(buyingTotal + supplierVat),
    profit,
    marginPercent: percent(profit, netRevenue),
    netVat: fine(state.vat - supplierVat),
  };
}

export function orderProfitOf(db: Db, order: OrderRecord): OrderProfit {
  const cancelled = order.status === "cancelled";
  const paid = order.payment.paidAmount > 0;
  const dispatched =
    Boolean(order.delivery.dispatchedAt) ||
    ["dispatched", "delivered", "returned"].includes(order.status);
  const snapshot = snapshotOf(order);
  const deliveryVatRate = snapshot ? deliveryVatRateOf(order) : null;
  const restocked = restockedOf(db, order);
  const markup = pricedByMarkup(order);

  const lines: ProfitLine[] = order.items.map((item) => {
    const kept = cancelled
      ? 0
      : Math.max(0, item.deliveredQuantity - item.returnedQuantity);
    const back = Math.min(
      item.returnedQuantity,
      restocked.get(item.variantId) ?? 0,
    );
    const costing = costingOf(item, markup);
    const unitCost = costing.cost;
    return {
      productId: item.productId,
      variantId: item.variantId,
      sku: item.sku,
      name: item.name,
      packSize: { value: item.packSize.value, unit: item.packSize.unit },
      vatRate: item.vatRate,
      vatPercent: item.vatRate / 100,
      unit: {
        cost: unitCost,
        basis: costing.basis,
        rule: costing.rule,
        supplierVatRate: item.vatRate,
        supplierVatPercent: item.vatRate / 100,
        priceMode: costing.priceMode,
        calculation:
          unitCost === null
            ? null
            : markup
              ? priceFromMarkup(unitCost, MARKUP_RULE, item.vatRate)
              : priceFromCost(unitCost, RULE, item.vatRate),
        price: item.unitPrice,
        regularPrice: item.regularUnitPrice,
      },
      quantity: {
        ordered: item.quantity,
        delivered: item.deliveredQuantity,
        returned: item.returnedQuantity,
        restocked: back,
        kept,
      },
      ordered: figuresOf(item, costing, {
        units: item.quantity,
        gross: item.lineTotal,
        discount: item.quantity * item.unitPrice - item.lineTotal,
        vat: vatOf(item.lineTotal, item.vatRate),
        costUnits: item.quantity,
        handledUnits: item.quantity,
      }),
      final: figuresOf(item, costing, {
        units: kept,
        gross: cancelled ? 0 : item.finalLineTotal,
        discount: cancelled ? 0 : kept * item.unitPrice - item.finalLineTotal,
        vat: cancelled ? 0 : vatOf(item.finalLineTotal, item.vatRate),
        // Kept by the customer, or come back and not put on the shelf.
        costUnits: cancelled ? 0 : kept + (item.returnedQuantity - back),
        // A cancelled order that never left was not packed.
        handledUnits: cancelled && !dispatched ? 0 : item.deliveredQuantity,
      }),
    };
  });

  // The fee of the payment: what Stripe reported, else the estimate that
  // was valid when the order was placed. In the demo, Stripe has reported
  // the fee of every second paid order.
  const estimate =
    snapshot && order.payment.amount > 0
      ? fine(
          (order.payment.amount * snapshot.paymentFeePercent) / 100 +
            snapshot.paymentFeeFixed,
        )
      : 0;
  const actual = reportedPaymentFeeOf(order);
  const known = actual ?? estimate;
  // Stripe keeps its fee when a payment is refunded. Without a payment,
  // there is none: expected while the order waits, never for one given up.
  const finalFee = paid ? known : cancelled ? 0 : estimate;

  const deliveryNet = deliveryNetOf(order);
  const figures = (
    which: "ordered" | "final",
    netTotal: number,
    customerVat: number,
    /** What the customer is charged for the delivery, VAT included. */
    deliveryFees: number,
    perOrder: boolean,
    paymentFee: number,
    goodwill: number,
  ): OrderFigures => {
    // The VAT in the fees: what is left of them above their net amount.
    const deliveryFeesVat = deliveryFees === 0 ? 0 : deliveryFees - deliveryNet;
    const delivery = deliveryFees - deliveryFeesVat;
    const products = sum(lines.map((line) => line[which].netRevenue));
    const buyingTotal = sum(lines.map((line) => line[which].buyingTotal));
    // Rounded here and nowhere before: adding the tenths of the lines up
    // would round twice.
    const supplierVat = roundCents(
      lines.reduce(
        (total, line) =>
          total +
          supplierVatOn(
            line[which].buyingTotal ?? 0,
            line.unit.supplierVatRate,
          ),
        0,
      ),
    );
    const grossProfit = fine(products - buyingTotal);
    const costs = {
      buying: sum(lines.map((line) => line[which].buyingCost)),
      fulfilment: sum(lines.map((line) => line[which].fulfilmentCost)),
      delivery: perOrder ? (snapshot?.delivery ?? 0) : 0,
      packaging: perOrder ? (snapshot?.packaging ?? 0) : 0,
      paymentFee,
      other: perOrder ? (snapshot?.other ?? 0) : 0,
      goodwill,
    };
    // The delivery cost holds the VAT of the delivery service: it is taken
    // out of the cost at the rate kept with the order (699 at 19 % holds
    // 112), not put on top of it. Without a rate there is none to take out.
    const deliverySupplierVat =
      deliveryVatRate === null ? null : vatOf(costs.delivery, deliveryVatRate);
    // That VAT comes back from the tax office and is no cost. It leaves
    // the costs here, once, and is counted nowhere else in the profit.
    const total = fine(sum(Object.values(costs)) - (deliverySupplierVat ?? 0));
    const netProfit = fine(netTotal - total);
    // The two parts of the VAT. The VAT in the delivery fees leaves the
    // VAT of the bill, so that it is counted with the delivery only.
    const goodsVat = customerVat - deliveryFeesVat;
    const goodsNetVat = fine(goodsVat - supplierVat);
    const deliveryNetVat = deliveryFeesVat - (deliverySupplierVat ?? 0);
    return {
      revenue: {
        products,
        deliveryFees,
        deliveryFeesVat,
        vatRounding: fine(netTotal - products - delivery),
        total: netTotal,
      },
      costs: { ...costs, deliveryVat: deliverySupplierVat, total },
      goods: {
        buyingTotal,
        supplierPayment: fine(buyingTotal + supplierVat),
        grossProfit,
        marginPercent: percent(grossProfit, products),
      },
      vat: {
        customer: customerVat,
        supplier: supplierVat + (deliverySupplierVat ?? 0),
        net: fine(goodsNetVat + deliveryNetVat),
        goods: {
          customer: goodsVat,
          supplier: supplierVat,
          net: goodsNetVat,
        },
        delivery: {
          customer: deliveryFeesVat,
          supplier: deliverySupplierVat,
          net: deliveryNetVat,
          supplierVatRate: deliveryVatRate,
          supplierVatPercent:
            deliveryVatRate === null ? null : deliveryVatRate / 100,
        },
      },
      netProfit,
      marginPercent: percent(netProfit, netTotal),
    };
  };

  const bill = cancelled ? 0 : order.finalTotals.total;
  const kept = order.payment.paidAmount - order.payment.refundedAmount;
  // Money given back that no credit note called for: a gift to the
  // customer, VAT and all.
  const goodwill = paid ? Math.max(0, bill - kept) : 0;

  const ordered = figures(
    "ordered",
    order.totals.netTotal,
    order.totals.vatTotal,
    order.totals.deliveryFee,
    true,
    known,
    0,
  );
  const final = figures(
    "final",
    cancelled ? 0 : order.finalTotals.netTotal,
    cancelled ? 0 : order.finalTotals.vatTotal,
    cancelled ? 0 : order.finalTotals.deliveryFee,
    // An order that was cancelled before it left was not packed or driven.
    !cancelled || dispatched,
    finalFee,
    goodwill,
  );

  const linesWithoutCost = lines.filter(
    (line) => line.unit.cost === null,
  ).length;
  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    placedAt: order.placedAt,
    currency: "EUR",
    state: cancelled ? "cancelled" : paid ? "paid" : "not_paid",
    complete: linesWithoutCost === 0,
    linesWithoutCost,
    costs: snapshot,
    lines,
    ordered,
    final,
    summary: {
      productRevenue: ordered.revenue.products,
      buyingCosts: ordered.costs.buying,
      fulfilmentCosts: ordered.costs.fulfilment,
      deliveryFees: ordered.revenue.deliveryFees,
      deliveryFeesVat: ordered.revenue.deliveryFeesVat,
      deliveryCost: ordered.costs.delivery,
      deliveryCostVat: ordered.costs.deliveryVat,
      packagingCost: ordered.costs.packaging,
      paymentFee: ordered.costs.paymentFee,
      otherCosts: ordered.costs.other,
      profitAsOrdered: ordered.netProfit,
      refundAdjustment: fine(final.netProfit - ordered.netProfit),
      netProfit: final.netProfit,
      marginPercent: final.marginPercent,
    },
    refunds: {
      revenue: fine(final.revenue.total - ordered.revenue.total),
      costsRecovered: fine(
        ordered.costs.total - (final.costs.total - final.costs.goodwill),
      ),
      goodwill,
      profit: fine(final.netProfit - ordered.netProfit),
    },
    paymentFee: {
      amount: finalFee,
      source: actual !== null ? "actual" : finalFee > 0 ? "estimate" : "none",
      estimate,
      actual,
      percent: snapshot?.paymentFeePercent ?? null,
      fixed: snapshot?.paymentFeeFixed ?? null,
      reportedAt: actual !== null ? order.payment.paidAt : null,
    },
    customer: {
      agreed: order.totals.total,
      paid: order.payment.paidAmount,
      refunded: order.payment.refundedAmount,
      kept,
      bill,
      vat: cancelled ? 0 : order.finalTotals.vatTotal,
      pendingRefund: paid ? Math.max(0, kept - bill) : 0,
    },
  };
}

export function registerFinance(router: Router): void {
  const base = "/v1/admin/finance";

  router.get(`${base}/settings`, { permission: "finance.read" }, (ctx) =>
    json({ settings: ctx.db.orderCosts }),
  );
  // A change counts for orders placed from then on: the orders that exist
  // keep the costs they were placed with.
  router.put(
    `${base}/settings`,
    { permission: "finance.manage" },
    async (ctx) => {
      const body = await ctx.body(orderCostsBody);
      ctx.db.orderCosts = {
        ...body,
        deliveryCostVatRate:
          body.deliveryCostVatRate === undefined
            ? ctx.db.orderCosts.deliveryCostVatRate
            : body.deliveryCostVatRate,
      };
      return json({ settings: ctx.db.orderCosts });
    },
  );

  router.get(
    `${base}/orders/:id/profit`,
    { permission: "finance.read" },
    (ctx) => {
      const order = ctx.db.orders.find((entry) => entry.id === ctx.params.id);
      if (!order) {
        throw fail(404, "ORDER_NOT_FOUND", "The order was not found.");
      }
      return json(orderProfitOf(ctx.db, order));
    },
  );
}
