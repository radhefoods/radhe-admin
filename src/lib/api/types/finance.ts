// Section 32: costs and profit of an order
// (docs/reference/backend/order-profit.md).
//
// Amounts are cents. Everything is without VAT unless a field says
// otherwise. A buying price can have up to four decimals; everything
// worked out from it is rounded to the cent (an order from before the
// margin formula keeps its four decimals). Nothing is added up in the
// panel: every total comes from the API.

import type { Cents, Id, IsoDateTime, Translated, VatRate } from "./common";
import type { PackUnit } from "./catalog";
import type { OrderStatus } from "./orders";
import type { PaymentStatus } from "./payments";
import type {
  FineCents,
  MarkupRule,
  PriceCalculation,
  PriceMode,
  PriceRule,
} from "./supply";

// --- Settings: what one order costs --------------------------------------------

/** The estimate of the payment fee, used until Stripe reports the real one. */
export interface PaymentFeeEstimate {
  /** Percent of what the customer pays: 0 to 100, two decimals. */
  percent: number;
  /** Whole cents per payment: 0 to 10,000. */
  fixed: Cents;
}

/**
 * What one order costs the shop besides its goods (`GET` / `PUT
 * /finance/settings`): whole cents without VAT, 0 to 1,000,000 each. A
 * change counts for orders placed from then on; every order keeps the
 * costs that were valid when it was placed. The `PUT` takes the whole
 * document.
 */
export interface OrderCostSettings {
  deliveryCost: Cents;
  packagingCost: Cents;
  otherCost: Cents;
  paymentFee: PaymentFeeEstimate;
}

export const ORDER_COST_LIMITS = {
  cost: 1_000_000,
  feePercent: 100,
  feeFixed: 10_000,
} as const;

// --- The breakdown of an order --------------------------------------------------

/** A line, once as ordered and once as it ended. */
export interface ProfitLineFigures {
  /** Units the figures are about: ordered, or kept in the end. */
  units: number;
  /** What the customer pays for them, VAT included, after discounts. */
  gross: Cents;
  /** What the discount code and the coins took off them. */
  discount: Cents;
  vat: Cents;
  /** The revenue: `gross` without its VAT. */
  netRevenue: Cents;
  /** Units whose buying price is spent: not back on the shelf. */
  costUnits: number;
  /** Units that were picked and packed. */
  handledUnits: number;
  /** The buying price times `costUnits`. `null` (as the costs, the profit and the VAT of the supplier below): the buying price was not known. */
  buyingCost: FineCents | null;
  /** The fulfilment of one pack times `handledUnits`. */
  fulfilmentCost: FineCents | null;
  /** `buyingCost` and `fulfilmentCost`: what the goods cost without VAT. */
  buyingTotal: FineCents | null;
  /**
   * `buyingTotal` at the VAT rate of the supplier (Vorsteuer), to a tenth
   * of a cent: `16.4` is 0.164 €. The order rounds once (`vat.supplier`).
   */
  supplierVat: FineCents | null;
  /** `buyingTotal` and `supplierVat`: what the supplier is paid. Shown to a tenth of a cent. */
  supplierPayment: FineCents | null;
  /** The gross profit: `netRevenue` less `buyingTotal`. */
  profit: FineCents | null;
  /** The profit in percent of the revenue: the margin really made. */
  marginPercent: number | null;
  /** The VAT left to pay (Zahllast): `vat` less `supplierVat`, so to a tenth of a cent too. */
  netVat: FineCents | null;
}

/**
 * How a pack was priced. `margin`: by the margin formula. `markup`: an
 * order from before 2026-12-07, priced by percentages on top; it keeps
 * that rule and is worked out as it was then.
 */
export type PriceBasis = "margin" | "markup";

export interface ProfitLine {
  productId: Id;
  variantId: Id;
  sku: string;
  name: Translated;
  /** Without a label. */
  packSize: { value: number; unit: PackUnit };
  vatRate: VatRate;
  vatPercent: number;
  /** One pack: what it cost, how its price came about, what was charged. */
  unit: {
    /** The buying price when the order was placed. `null`: not known. */
    cost: FineCents | null;
    /** `null` without a recorded rule. */
    basis: PriceBasis | null;
    /** The rule of the pack size when it was ordered; the old one for `markup`. */
    rule: PriceRule | MarkupRule | null;
    /** The VAT rate of the supplier when it was ordered; where none was recorded, the rate of the product. */
    supplierVatRate: VatRate;
    supplierVatPercent: number;
    /** `auto`: the price followed the rule. `manual`: the admin set it. */
    priceMode: PriceMode | null;
    /** `null` without a buying price. */
    calculation: PriceCalculation | null;
    /** What the customer was charged for one pack, VAT included. */
    price: Cents;
    /** The crossed-out price, when the pack was reduced. */
    regularPrice: Cents | null;
  };
  quantity: {
    ordered: number;
    /** After corrections. */
    delivered: number;
    returned: number;
    /** Of the returned units, those put back on the shelf. */
    restocked: number;
    kept: number;
  };
  /** The line as the customer ordered it. */
  ordered: ProfitLineFigures;
  /** The line as it ended after corrections, returns and a cancellation. */
  final: ProfitLineFigures;
}

/** An order as a whole, once as agreed and once as it ended. */
export interface OrderFigures {
  revenue: {
    products: Cents;
    /**
     * What the customer is charged for the delivery, as it stands in the
     * bill: **VAT included**. 0 for a free delivery, and in `final` for a
     * cancelled order.
     */
    deliveryFees: Cents;
    /** The VAT in `deliveryFees`. No revenue: `total` holds the fees without it. */
    deliveryFeesVat: Cents;
    /** The cent or two between VAT rounded per rate and per line. */
    vatRounding: Cents;
    /** `products + deliveryFees − deliveryFeesVat + vatRounding`. */
    total: Cents;
  };
  costs: {
    buying: FineCents;
    fulfilment: FineCents;
    delivery: Cents;
    packaging: Cents;
    paymentFee: FineCents;
    other: Cents;
    /** Money given back beyond the bill. Only in `final`. */
    goodwill: Cents;
    total: FineCents;
  };
  /** The goods alone: what they cost, what the supplier is paid, what they earn before the costs of the order. */
  goods: {
    buyingTotal: FineCents;
    /** `buyingTotal` and `vat.supplier`. */
    supplierPayment: FineCents;
    /** `revenue.products` less `buyingTotal`. */
    grossProfit: FineCents;
    /** In percent of `revenue.products`; `null` without revenue. */
    marginPercent: number | null;
  };
  /** The VAT of both sides. */
  vat: {
    /** The VAT of the bill, delivery fee included. */
    customer: Cents;
    /**
     * The VAT of the supplier on the goods, in whole cents: that of every
     * line added up unrounded and then rounded once. It can differ from
     * the sum of the lines' `supplierVat` by less than a cent. That of
     * delivery and packaging is not on record.
     */
    supplier: FineCents;
    /** `customer` less `supplier`. */
    net: FineCents;
  };
  netProfit: FineCents;
  /** `null` without revenue. */
  marginPercent: number | null;
}

/** The rows of the summary table. `profitAsOrdered + refundAdjustment = netProfit`. */
export interface ProfitSummary {
  productRevenue: Cents;
  buyingCosts: FineCents;
  fulfilmentCosts: FineCents;
  /**
   * What the customer was charged for the delivery, **VAT included**: the
   * only amount of the summary that is. 0 for a free delivery.
   */
  deliveryFees: Cents;
  /** The VAT in `deliveryFees`: the part of them the profit does not hold. */
  deliveryFeesVat: Cents;
  deliveryCost: Cents;
  packagingCost: Cents;
  paymentFee: FineCents;
  otherCosts: Cents;
  profitAsOrdered: FineCents;
  /** What corrections, returns, a cancellation and goodwill changed. */
  refundAdjustment: FineCents;
  netProfit: FineCents;
  marginPercent: number | null;
}

export type PaymentFeeSource = "actual" | "estimate" | "none";
export type ProfitState = "paid" | "not_paid" | "cancelled";

/** `GET /finance/orders/{id}/profit`: what an order cost and what it earned. */
export interface OrderProfit {
  orderId: Id;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  placedAt: IsoDateTime;
  currency: "EUR";
  /** `not_paid`: the figures are what is expected. */
  state: ProfitState;
  /** `false`: a line has no buying price, and the profit shown is too high. */
  complete: boolean;
  linesWithoutCost: number;
  /** The costs of an order as they were when it was placed; `null` on orders from before they were kept. */
  costs: {
    delivery: Cents;
    packaging: Cents;
    other: Cents;
    paymentFeePercent: number;
    paymentFeeFixed: Cents;
  } | null;
  lines: ProfitLine[];
  ordered: OrderFigures;
  final: OrderFigures;
  summary: ProfitSummary;
  /** How the refunds changed the result: `profit` is the sum of the others. */
  refunds: {
    /** Revenue that went back to the customer: 0 or negative. */
    revenue: FineCents;
    /** Costs that were not spent after all: 0 or positive. */
    costsRecovered: FineCents;
    goodwill: FineCents;
    profit: FineCents;
  };
  paymentFee: {
    /** The fee the figures use. */
    amount: FineCents;
    /** `actual` once Stripe reported it, `estimate` until then, `none` without a payment. */
    source: PaymentFeeSource;
    estimate: FineCents;
    actual: Cents | null;
    percent: number | null;
    fixed: Cents | null;
    reportedAt: IsoDateTime | null;
  };
  /** What the customer agreed to, paid and got back, VAT included. */
  customer: {
    agreed: Cents;
    paid: Cents;
    refunded: Cents;
    /** Paid and not refunded. */
    kept: Cents;
    /** What the final bill comes to. */
    bill: Cents;
    /** The VAT in the final bill. */
    vat: Cents;
    /** Credited or cancelled, and not paid back yet. */
    pendingRefund: Cents;
  };
}
