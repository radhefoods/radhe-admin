// The rules the mock shares between its seed data and its routes: bills,
// invoices, messages, the payment of an order, and how stored records
// become the API's objects.

import type {
  AdminImage,
  BillingAddress,
  Category,
  CategoryDetail,
  Customer,
  InvoiceDetail,
  InvoiceSummary,
  NotificationChannel,
  NotificationDetail,
  NotificationType,
  OrderDetail,
  OrderStatus,
  OrderSummary,
  PackUnit,
  PaymentBlock,
  PriceView,
  ProductDetail,
  ProductStock,
  ProductStockOverview,
  ProductSummary,
  ProductVariant,
  Refundable,
  SettableOrderStatus,
  Totals,
} from "../src/lib/api/types/index.ts";
import type {
  CategoryRecord,
  Db,
  OrderRecord,
  ProductRecord,
  StockRecord,
  VariantRecord,
} from "./db.ts";
import { newId } from "./http.ts";
import { discountOfUnits } from "./modules/discounts.ts";
import { berlinDay, iso } from "./time.ts";

// --- State machine (9.1) ----------------------------------------------------

/** What the admin can set from each status; a pending order is confirmed by its payment. */
export const ORDER_ALLOWED: Record<OrderStatus, SettableOrderStatus[]> = {
  pending_payment: [],
  confirmed: ["processing", "dispatched"],
  processing: ["confirmed", "dispatched"],
  dispatched: ["processing", "delivered"],
  delivered: ["dispatched"],
  returned: [],
  cancelled: [],
};

export const CANCELLABLE: OrderStatus[] = [
  "pending_payment",
  "confirmed",
  "processing",
  "dispatched",
];
/** Delivery method, tracking and quantity corrections. */
export const CHANGEABLE: OrderStatus[] = [
  "confirmed",
  "processing",
  "dispatched",
  "delivered",
];

// --- Catalogue --------------------------------------------------------------

const PER: Record<string, { per: "kg" | "l" | "pcs"; factor: number }> = {
  g: { per: "kg", factor: 1000 },
  kg: { per: "kg", factor: 1 },
  ml: { per: "l", factor: 1000 },
  l: { per: "l", factor: 1 },
  pcs: { per: "pcs", factor: 1 },
};

/** The unit family of a pack (8): weight, volume or pieces. */
export const UNIT_FAMILY: Record<PackUnit, "weight" | "volume" | "pieces"> = {
  g: "weight",
  kg: "weight",
  ml: "volume",
  l: "volume",
  pcs: "pieces",
};

/** The pack in its base unit (g, ml or pieces): it orders the pack sizes. */
export function baseQuantity(pack: { value: number; unit: PackUnit }): number {
  const factor = pack.unit === "kg" || pack.unit === "l" ? 1000 : 1;
  return Math.round(pack.value * factor * 1000) / 1000;
}

export function packLabel(value: number, unit: string): string {
  return `${value} ${unit}`;
}

/** The part a pack adds to the base slug: `1kg`, `1-5kg`, `250ml`, `6pcs` (German `6stk`). */
export function packSlug(
  pack: { value: number; unit: PackUnit },
  language: "en" | "de",
): string {
  const unit = pack.unit === "pcs" && language === "de" ? "stk" : pack.unit;
  return `${String(pack.value).replace(".", "-")}${unit}`;
}

/** The URL of a pack size in each language: the base slug plus the pack (8). */
export function variantSlug(
  slug: { en: string; de?: string | null },
  pack: { value: number; unit: PackUnit },
): { en: string; de: string | null } {
  return {
    en: `${slug.en}-${packSlug(pack, "en")}`,
    de: slug.de ? `${slug.de}-${packSlug(pack, "de")}` : null,
  };
}

/** The prices of a pack size as the admin set them, with the rule that may lower them (39). */
interface Priced {
  regularPrice: number;
  salePrice: number | null;
  automaticDiscount?: {
    ruleId: string;
    percent: number;
    since: string;
    priorPrice: number;
  } | null;
}

/** What the admin's own prices give: the sale price, else the regular price. */
export function manualPriceOf(
  variant: Pick<Priced, "regularPrice" | "salePrice">,
): number {
  return variant.salePrice ?? variant.regularPrice;
}

/** A percentage off the regular price, rounded down to the cent (39). */
export function rulePriceOf(regularPrice: number, percent: number): number {
  return Math.floor((regularPrice * (100 - percent)) / 100);
}

/** The automatic discount on a pack size, when it is what gives the price. */
function appliedRule(variant: Priced): Priced["automaticDiscount"] {
  const applied = variant.automaticDiscount;
  if (!applied) return null;
  const reduced = rulePriceOf(variant.regularPrice, applied.percent);
  // A sale price that is as low stays the price; a price below one cent is none.
  return reduced >= 1 && reduced < manualPriceOf(variant) ? applied : null;
}

/** What the customer pays: the lower of the admin's price and the price of a rule (39). */
export function effectivePriceOf(variant: Priced): number {
  const applied = appliedRule(variant);
  return applied
    ? rulePriceOf(variant.regularPrice, applied.percent)
    : manualPriceOf(variant);
}

export function priceView(
  variant: Priced & { packSize: { value: number; unit: string } },
  vatRate: number,
): PriceView {
  const price = effectivePriceOf(variant);
  const applied = appliedRule(variant);
  const onSale = price < variant.regularPrice;
  const base = PER[variant.packSize.unit];
  return {
    currency: "EUR",
    price,
    regularPrice: variant.regularPrice,
    // The sale price typed on the pack size, never the price of a rule (39).
    salePrice: variant.salePrice,
    onSale,
    discountPercent: onSale
      ? Math.round((1 - price / variant.regularPrice) * 100)
      : null,
    discountAmount: onSale ? variant.regularPrice - price : null,
    automaticDiscount: applied
      ? {
          ruleId: applied.ruleId,
          percent: applied.percent,
          since: applied.since,
        }
      : null,
    lowestPriorPrice: applied ? applied.priorPrice : null,
    vatIncluded: true,
    vatRate,
    vatPercent: vatRate / 100,
    vatAmount: vatOf(price, vatRate),
    basePrice: base
      ? {
          amount: Math.round((price * base.factor) / variant.packSize.value),
          per: base.per,
        }
      : null,
  };
}

export function vatOf(gross: number, rate: number): number {
  return Math.round((gross * rate) / (10000 + rate));
}

/** The stock of a pack size as the API shows it (8): `isLow` needs a threshold. */
export function stockView(stock: StockRecord): ProductStock {
  return {
    quantity: stock.quantity,
    lowStockThreshold: stock.lowStockThreshold,
    isLow:
      stock.lowStockThreshold !== null &&
      stock.quantity <= stock.lowStockThreshold,
  };
}

/** The pack sizes of a product, smallest first. */
export function sortedVariants(product: ProductRecord): VariantRecord[] {
  return [...product.variants].sort(
    (a, b) => baseQuantity(a.packSize) - baseQuantity(b.packSize),
  );
}

/**
 * The pack size that stands for the product (8): the smallest enabled one
 * whose stock covers the smallest order quantity, else the smallest enabled
 * one, else the smallest of all. Never the cheapest.
 */
export function defaultVariantOf(product: ProductRecord): VariantRecord {
  const sorted = sortedVariants(product);
  const enabled = sorted.filter((variant) => variant.isEnabled);
  return (
    enabled.find(
      (variant) => variant.stock.quantity >= product.minOrderQuantity,
    ) ??
    enabled[0] ??
    sorted[0]!
  );
}

/** The most pictures one pack size holds (8). */
export const MAX_IMAGES_PER_VARIANT = 8;

/** The pictures of a pack size in the admin's order, exactly one of them the main one. */
export function variantImages(variant: VariantRecord): AdminImage[] {
  const marked = variant.images.some((image) => image.isPrimary);
  return variant.images.map((image, index) => ({
    ...image,
    isPrimary: marked ? image.isPrimary : index === 0,
  }));
}

/**
 * The gallery that stands for the product in lists (8.1): that of the
 * default pack size, else of the smallest pack size that has pictures;
 * the main picture first. Empty when no pack size has any.
 */
export function productGallery(product: ProductRecord): AdminImage[] {
  const first = defaultVariantOf(product);
  const holder =
    first.images.length > 0
      ? first
      : sortedVariants(product).find((variant) => variant.images.length > 0);
  if (!holder) return [];
  const images = variantImages(holder);
  return [
    ...images.filter((image) => image.isPrimary),
    ...images.filter((image) => !image.isPrimary),
  ];
}

export function variantView(
  product: ProductRecord,
  variant: VariantRecord,
): ProductVariant {
  const label = variant.packSize.label;
  return {
    id: variant.id,
    sku: variant.sku,
    supplierSku: variant.supplierSku ?? null,
    gtin: variant.gtin,
    packSize: variant.packSize,
    slug: variantSlug(product.slug, variant.packSize),
    displayName: {
      en: `${product.name.en} (${label})`,
      de: product.name.de ? `${product.name.de} (${label})` : null,
    },
    pricing: priceView(variant, product.vatRate),
    cost: variant.cost,
    costVatRate: variant.costVatRate ?? null,
    priceMode: variant.priceMode,
    priceRule: variant.priceRule,
    isEnabled: variant.isEnabled,
    isDefault: defaultVariantOf(product).id === variant.id,
    stock: stockView(variant.stock),
    shipsSeparately: variant.shipsSeparately ?? false,
    images: variantImages(variant),
    createdAt: variant.createdAt,
  };
}

/** The stock over the pack sizes (8.1): the sum and the number of low ones. */
export function stockOverview(product: ProductRecord): ProductStockOverview {
  const lowVariants = product.variants.filter(
    (variant) => stockView(variant.stock).isLow,
  ).length;
  return {
    quantity: product.variants.reduce(
      (sum, variant) => sum + variant.stock.quantity,
      0,
    ),
    lowVariants,
    isLow: lowVariants > 0,
  };
}

export function productSummary(db: Db, product: ProductRecord): ProductSummary {
  const category = db.categories.find(
    (entry) => entry.id === product.categoryId,
  );
  const primary = productGallery(product)[0];
  const variants = sortedVariants(product).map((variant) =>
    variantView(product, variant),
  );
  const defaultVariant = variants.find((variant) => variant.isDefault)!;
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    brand: product.brand,
    category: {
      id: product.categoryId,
      name: category?.name ?? { en: "Unknown" },
    },
    status: product.status,
    isAvailable: product.isAvailable,
    isFeatured: product.isFeatured,
    sortOrder: product.sortOrder,
    vatRate: product.vatRate,
    priceFrom: defaultVariant.pricing.price,
    defaultVariant,
    variants,
    variantCount: variants.length,
    stock: stockOverview(product),
    // The pictures of all pack sizes together; a copy counts where it is shown.
    imageCount: product.variants.reduce(
      (count, variant) => count + variant.images.length,
      0,
    ),
    image: primary
      ? {
          id: primary.id,
          alt: primary.alt.en ?? product.name.en,
          isPrimary: true,
          url: primary.url,
          sizes: primary.sizes,
        }
      : null,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

/** Orders that count for "in use": every one that was not cancelled. */
export function productInUse(db: Db, productId: string): number {
  return db.orders.filter(
    (order) =>
      order.status !== "cancelled" &&
      order.items.some((item) => item.productId === productId),
  ).length;
}

/** Orders that hold one pack size, cancelled ones not counted. */
export function variantInUse(db: Db, variantId: string): number {
  return db.orders.filter(
    (order) =>
      order.status !== "cancelled" &&
      order.items.some((item) => item.variantId === variantId),
  ).length;
}

export function productDetail(db: Db, product: ProductRecord): ProductDetail {
  // Whether `DELETE` would succeed now (8), with the reason of a refusal.
  const orders = productInUse(db, product.id);
  const notDeletableReason =
    product.status === "active"
      ? {
          code: "PRODUCT_IS_ACTIVE" as const,
          message: "Archive the product before deleting it.",
        }
      : orders > 0
        ? {
            code: "PRODUCT_IN_USE" as const,
            message: `The product cannot be deleted. It is part of ${orders} order(s). Archive it instead.`,
          }
        : null;
  return {
    ...productSummary(db, product),
    deletable: notDeletableReason === null,
    notDeletableReason,
    subtitle: product.subtitle,
    shortDescription: product.shortDescription,
    description: product.description,
    highlights: product.highlights,
    uses: product.uses,
    categoryId: product.categoryId,
    minOrderQuantity: product.minOrderQuantity,
    maxOrderQuantity: product.maxOrderQuantity,
    storageType: product.storageType,
    food: product.food,
    tags: product.tags,
    searchKeywords: product.searchKeywords,
    seo: product.seo,
    pricing: product.pricing,
    publishedAt: product.publishedAt,
  };
}

export function ancestorsOf(db: Db, category: CategoryRecord): string[] {
  const chain: string[] = [];
  let parentId = category.parentId;
  while (parentId) {
    chain.unshift(parentId);
    parentId =
      db.categories.find((entry) => entry.id === parentId)?.parentId ?? null;
  }
  return chain;
}

export function descendantIds(db: Db, id: string): string[] {
  const children = db.categories.filter((entry) => entry.parentId === id);
  return [id, ...children.flatMap((child) => descendantIds(db, child.id))];
}

/**
 * A category as a list or another answer carries it (7.1): without the
 * long description, with `hasRichDescription` per language.
 */
export function categoryView(db: Db, category: CategoryRecord): Category {
  const ancestorIds = ancestorsOf(db, category);
  const inside = new Set(descendantIds(db, category.id));
  const { richDescription, ...record } = category;
  return {
    ...record,
    hasRichDescription: {
      en: Boolean(richDescription?.en),
      de: Boolean(richDescription?.de),
    },
    ancestorIds,
    level: (ancestorIds.length + 1) as 1 | 2 | 3,
    productCount: db.products.filter((product) =>
      inside.has(product.categoryId),
    ).length,
  };
}

/**
 * One category (7.1): with the stored HTML of each language, `null` for a
 * language without one and `null` as a whole when it has none.
 */
export function categoryDetail(
  db: Db,
  category: CategoryRecord,
): CategoryDetail {
  const text = category.richDescription;
  return {
    ...categoryView(db, category),
    richDescription:
      text?.en || text?.de
        ? { en: text.en ?? null, de: text.de ?? null }
        : null,
  };
}

/** The flat list in display order: each parent followed by its children. */
export function orderedCategories(
  db: Db,
  parentId: string | null = null,
): CategoryRecord[] {
  return db.categories
    .filter((entry) => entry.parentId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((entry) => [entry, ...orderedCategories(db, entry.id)]);
}

// --- Bills ------------------------------------------------------------------

export function deliveryFeeFor(db: Db, subtotal: number): number {
  const tiers = [...db.settings.deliveryFee.tiers].sort(
    (a, b) => a.minOrderValue - b.minOrderValue,
  );
  let fee = 0;
  for (const tier of tiers) if (subtotal >= tier.minOrderValue) fee = tier.fee;
  return fee;
}

/**
 * The bill of some lines and a delivery fee. The fee carries the VAT rate
 * of the largest share of the goods (the API shares it by net value; the
 * tax adviser still has to confirm that, architecture 15).
 */
export function totalsOf(
  /** Each line at what is paid for it: after its share of the discount. */
  lines: { gross: number; vatRate: number }[],
  deliveryFee: number,
  /** What a discount code took off the goods (26). */
  discount = 0,
  /** What the redeemed coins took off the goods (30). */
  rewards = 0,
): Totals {
  const byRate = new Map<number, number>();
  for (const line of lines) {
    byRate.set(line.vatRate, (byRate.get(line.vatRate) ?? 0) + line.gross);
  }
  const goods = lines.reduce((sum, line) => sum + line.gross, 0);
  // The goods before the discount and the coins; VAT is on what is paid.
  const subtotal = goods + discount + rewards;
  if (deliveryFee > 0) {
    const main =
      [...byRate.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 700;
    byRate.set(main, (byRate.get(main) ?? 0) + deliveryFee);
  }
  const vat = [...byRate.entries()]
    .filter(([, gross]) => gross > 0)
    .sort((a, b) => a[0] - b[0])
    .map(([vatRate, gross]) => {
      const tax = vatOf(gross, vatRate);
      return { vatRate, gross, net: gross - tax, vat: tax };
    });
  const vatTotal = vat.reduce((sum, entry) => sum + entry.vat, 0);
  const total = goods + deliveryFee;
  return {
    currency: "EUR",
    subtotal,
    discount,
    rewards,
    deliveryFee,
    total,
    netTotal: total - vatTotal,
    vatTotal,
    vat,
  };
}

/**
 * The final bill: delivered minus returned units at the agreed prices. The
 * agreed delivery fee stays, and is 0 only when nothing was kept.
 */
export function recomputeFinal(order: OrderRecord): void {
  let discount = 0;
  let rewards = 0;
  for (const item of order.items) {
    const kept = Math.max(0, item.deliveredQuantity - item.returnedQuantity);
    // A kept unit is paid at its unit price less its part of the line's
    // discount (26) and of the coins (30).
    const share = discountOfUnits(item, kept);
    const coinShare =
      item.quantity === 0
        ? 0
        : Math.round(((item.rewardAmount ?? 0) * kept) / item.quantity);
    discount += share;
    rewards += coinShare;
    item.finalLineTotal = kept * item.unitPrice - share - coinShare;
  }
  const kept = order.items.some((item) => item.finalLineTotal > 0);
  order.finalTotals = totalsOf(
    order.items.map((item) => ({
      gross: item.finalLineTotal,
      vatRate: item.vatRate,
    })),
    kept ? order.totals.deliveryFee : 0,
    discount,
    rewards,
  );
}

// --- Orders -----------------------------------------------------------------

/** `refundableAmount` and `needsRefund` of the payment block (11.1). */
export function refundState(order: OrderRecord): {
  refundableAmount: number;
  needsRefund: boolean;
} {
  const payment = order.payment;
  const refundableAmount = Math.max(
    0,
    payment.paidAmount - payment.refundedAmount,
  );
  return {
    refundableAmount,
    needsRefund:
      refundableAmount > 0 &&
      (order.status === "cancelled" ||
        payment.creditedAmount - payment.refundedAmount > 0),
  };
}

export function paymentBlock(
  db: Db,
  order: OrderRecord,
  now: number,
): PaymentBlock {
  const payment = order.payment;
  const invoice = payment.invoiceId
    ? db.invoices.find((entry) => entry.id === payment.invoiceId)
    : undefined;
  const pageOpen =
    order.status === "pending_payment" &&
    payment.checkoutUrl !== null &&
    payment.checkoutExpiresAt !== null &&
    Date.parse(payment.checkoutExpiresAt) > now;
  return {
    status: order.paymentStatus,
    amount: payment.amount,
    paidAmount: payment.paidAmount,
    creditedAmount: payment.creditedAmount,
    refundedAmount: payment.refundedAmount,
    method: payment.paymentType,
    wallet: payment.wallet ?? null,
    paidAt: payment.paidAt,
    receiptUrl: payment.receiptUrl,
    invoice: invoice
      ? {
          number: invoice.number,
          issuedAt: invoice.issuedAt,
          pdfPath: `/v1/store/invoices/${invoice.number}/pdf`,
        }
      : null,
    checkout: pageOpen
      ? { url: payment.checkoutUrl!, expiresAt: payment.checkoutExpiresAt! }
      : null,
    canPayOnline:
      order.status === "pending_payment" &&
      (order.paymentStatus === "pending" || order.paymentStatus === "failed") &&
      db.config.stripe,
    lastFailure: payment.lastFailure,
    attempts: payment.attempts,
    checkoutSessionId: payment.checkoutSessionId,
    checkoutExpiresAt: payment.checkoutExpiresAt,
    paymentIntentId: payment.paymentIntentId,
    chargeId: payment.chargeId,
    authorizedAt: payment.authorizedAt,
    invoiceId: payment.invoiceId,
    ...refundState(order),
  };
}

/** What can be refunded, and what the cancellation or the credit notes call for (11). */
export function refundableOf(db: Db, order: OrderRecord): Refundable {
  const payment = order.payment;
  const openAmount = db.refunds
    .filter(
      (refund) =>
        refund.orderId === order.id &&
        (refund.status === "pending" || refund.status === "processing"),
    )
    .reduce((sum, refund) => sum + refund.amount, 0);
  const maximum = Math.max(
    0,
    payment.paidAmount - payment.refundedAmount - openAmount,
  );
  const calledFor =
    order.status === "cancelled" ? payment.paidAmount : payment.creditedAmount;
  const suggested = Math.min(
    maximum,
    Math.max(0, calledFor - payment.refundedAmount - openAmount),
  );
  return {
    paidAmount: payment.paidAmount,
    refundedAmount: payment.refundedAmount,
    openAmount,
    maximum,
    suggested,
    // Stripe can refund what it captured, once it is connected (18).
    stripePossible: db.config.stripe && payment.paymentIntentId !== null,
  };
}

const CARRIER_URL: Record<string, (tracking: string) => string> = {
  dhl: (tracking) =>
    `https://www.dhl.de/de/privatkunden/pakete-empfangen/verfolgen.html?piececode=${tracking}&lang=en`,
  hermes: (tracking) =>
    `https://www.myhermes.de/empfangen/sendungsverfolgung/sendungsinformation#${tracking}`,
};

export function trackingUrl(
  method: string,
  tracking: string | null,
): string | null {
  return tracking && CARRIER_URL[method] ? CARRIER_URL[method](tracking) : null;
}

export function orderSummary(order: OrderRecord): OrderSummary {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    placedAt: order.placedAt,
    // The summary names the customer (0.9); a closed account has no name left (4).
    customer: {
      ...order.customer,
      name: order.customer.deleted
        ? (order.customer.name ?? "Deleted account")
        : [order.customer.firstName, order.customer.lastName]
            .filter((part) => part && part.trim() !== "")
            .join(" ") || null,
    },
    isGuest: order.isGuest,
    discountCode: order.discount?.code ?? null,
    total: order.totals.total,
    finalTotal: order.finalTotals.total,
    paidAmount: order.payment.paidAmount,
    currency: "EUR",
    lineCount: order.items.length,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    city: order.deliveryAddress.city,
    postalCode: order.deliveryAddress.postalCode,
    delivery: {
      ...order.delivery,
      trackingUrl: trackingUrl(
        order.delivery.method,
        order.delivery.trackingNumber,
      ),
    },
  };
}

/** Who the invoice of an order is made out to (45). */
export function billingAddressOf(
  order: Pick<OrderRecord, "deliveryAddress" | "billingAddress">,
): BillingAddress {
  return order.billingAddress ?? order.deliveryAddress;
}

/**
 * What reduced products took off the goods: for every line the regular
 * price less the price it was sold at, times its units. A line without a
 * regular price, or sold at it or above, saved nothing.
 */
function productDiscountOf(
  items: OrderRecord["items"],
  unitsOf: (item: OrderRecord["items"][number]) => number,
): number {
  return items.reduce(
    (sum, item) =>
      sum +
      Math.max(0, (item.regularUnitPrice ?? 0) - item.unitPrice) *
        Math.max(0, unitsOf(item)),
    0,
  );
}

/**
 * The two amounts every bill of the shop begins with (9.2, since
 * 2026-12-26): the goods at their regular prices, and what reduced
 * products took off them. `subtotal` is what is left.
 */
const billStart = (subtotal: number, productDiscount: number) => ({
  regularSubtotal: subtotal + productDiscount,
  productDiscount,
});

export function orderDetail(
  db: Db,
  order: OrderRecord,
  now: number,
): OrderDetail {
  return {
    ...orderSummary(order),
    language: order.language,
    items: order.items,
    totals: {
      ...order.totals,
      ...billStart(
        order.totals.subtotal,
        productDiscountOf(order.items, (item) => item.quantity),
      ),
    },
    finalTotals: {
      ...order.finalTotals,
      ...billStart(
        order.finalTotals.subtotal,
        productDiscountOf(
          order.items,
          (item) => item.deliveredQuantity - item.returnedQuantity,
        ),
      ),
    },
    discount: order.discount,
    rewards: order.rewards ?? null,
    // The boxes and the rules the order was placed with (34); `null` for an
    // order that paid the flat delivery fee.
    shipping: order.shipping ?? null,
    adjustments: order.adjustments,
    deliveryAddress: order.deliveryAddress,
    // Always an address (45): the delivery address where there is no other.
    billingAddress: billingAddressOf(order),
    billingSameAsDelivery: !order.billingAddress,
    note: order.note,
    payment: paymentBlock(db, order, now),
    canCancel: CANCELLABLE.includes(order.status),
    allowedStatuses: ORDER_ALLOWED[order.status],
    cancellation: order.cancellation,
    consent: order.consent,
    statusHistory: order.statusHistory,
    updatedAt: order.updatedAt,
  };
}

export function pushHistory(
  order: OrderRecord,
  entry: {
    field: "order" | "payment" | "delivery";
    from: string | null;
    to: string;
    by?: "customer" | "admin" | "system";
    adminId?: string | null;
    note?: string | null;
  },
  now: number,
): void {
  order.statusHistory.push({
    field: entry.field,
    from: entry.from,
    to: entry.to,
    at: iso(now),
    by: entry.by ?? "admin",
    adminId: entry.adminId ?? null,
    note: entry.note ?? null,
  });
  order.updatedAt = iso(now);
}

/** Whether the money of an order is listed as waiting for a refund (9: `needsRefund`). */
export function orderNeedsRefund(order: OrderRecord): boolean {
  return refundState(order).needsRefund;
}

// --- Messages (13) ----------------------------------------------------------

const WHATSAPP_TYPES: NotificationType[] = ["order_dispatched", "announcement"];

// The quotation emails (24) are English only and queued by the quotations
// module with their own subjects; the table needs no line for them.
const SUBJECT: Partial<Record<NotificationType, [string, string]>> = {
  // The subject names the shop (notifications.md, section 1; 2026-12-25).
  order_confirmed: [
    "Radhe Order {n} is confirmed",
    "Radhe Bestellung {n} ist bestätigt",
  ],
  order_cancelled: [
    "Radhe Order {n} cancelled",
    "Radhe Bestellung {n} storniert",
  ],
  order_dispatched: [
    "Radhe Order {n} is on its way",
    "Radhe Bestellung {n} ist unterwegs",
  ],
  order_delivered: [
    "Radhe Order {n} delivered",
    "Radhe Bestellung {n} geliefert",
  ],
  return_requested: [
    "We received your return request",
    "Wir haben Ihre Rücksendeanfrage erhalten",
  ],
  return_approved: [
    "Your return was approved",
    "Ihre Rücksendung wurde genehmigt",
  ],
  return_rejected: ["About your return request", "Zu Ihrer Rücksendeanfrage"],
  return_completed: [
    "Your return is complete",
    "Ihre Rücksendung ist abgeschlossen",
  ],
  payment_failed: [
    "Payment for Radhe Order {n} did not go through",
    "Zahlung für Radhe Bestellung {n} nicht erfolgreich",
  ],
  refund_completed: [
    "Refund for Radhe Order {n}",
    "Erstattung für Radhe Bestellung {n}",
  ],
  checkout_not_accepted: [
    "Your order could not be accepted",
    "Ihre Bestellung konnte nicht angenommen werden",
  ],
  announcement: ["{s}", "{s}"],
};

export interface MessageInput {
  type: NotificationType;
  customer: Customer;
  order?: OrderRecord;
  returnId?: string;
  refundId?: string;
  announcementId?: string;
  productId?: string;
  data?: Record<string, unknown>;
  /** For announcements: the chosen channels. */
  channels?: NotificationChannel[];
  attachInvoiceId?: string;
  subject?: { en: string; de?: string | null };
  /** Seeds: how this message ended. Routes send at once. */
  outcome?: "sent" | "failed" | "queued";
  error?: string;
}

/**
 * Queues the message of an event. One record per channel: email always;
 * WhatsApp for the types that have a template, to customers who gave a
 * number and said yes. While WhatsApp is not configured, such a record is
 * stored as `skipped` and can be retried later (section 18).
 */
/**
 * The stand-in for the provider takes a message: it is `sent`, which says
 * that the provider has it and nothing more (13.2). What became of an email
 * afterwards is `delivery`: nothing was reported yet, except for an address
 * under `.invalid`, which the mail server of the recipient refuses.
 */
export function takenByProvider(record: NotificationDetail, now: number): void {
  const at = iso(now);
  record.status = "sent";
  record.attempts += 1;
  record.sentAt = at;
  record.nextAttemptAt = null;
  record.lastError = null;
  record.reason = null;
  record.providerMessageId =
    record.channel === "email"
      ? `0100018${newId(now).slice(-12)}@email.amazonses.com`
      : `wamid.${newId(now).slice(-16)}`;
  record.delivery =
    record.channel === "email" && record.to.endsWith(".invalid")
      ? {
          status: "bounced",
          at,
          detail: "Permanent · General · smtp; 550 5.1.1 user unknown",
        }
      : null;
  record.history.push({ at, ok: true });
  record.updatedAt = at;
}

export function queueMessage(db: Db, input: MessageInput, now: number): void {
  const { customer, order } = input;
  const locale = order?.language ?? customer.locale;
  const pattern = (SUBJECT[input.type] ?? ["", ""])[locale === "de" ? 1 : 0];
  const announcementSubject =
    (locale === "de" ? input.subject?.de : null) ?? input.subject?.en ?? "";
  const subject = pattern
    .replace("{n}", order?.orderNumber ?? "")
    .replace("{s}", announcementSubject);

  const wantsWhatsapp =
    WHATSAPP_TYPES.includes(input.type) &&
    customer.communication.whatsappOptIn &&
    Boolean(customer.communication.whatsappNumber) &&
    (input.type !== "announcement" ||
      (input.channels ?? []).includes("whatsapp"));
  const channels: NotificationChannel[] = [
    ...(input.type !== "announcement" ||
    (input.channels ?? ["email"]).includes("email")
      ? (["email"] as const)
      : []),
    ...(wantsWhatsapp ? (["whatsapp"] as const) : []),
  ];

  for (const channel of channels) {
    const skipped = channel === "whatsapp" && !db.config.whatsapp;
    const outcome = skipped ? "skipped" : (input.outcome ?? "sent");
    const at = iso(now);
    const record: NotificationDetail = {
      id: newId(now),
      type: input.type,
      channel,
      to:
        channel === "email"
          ? customer.email
          : (customer.communication.whatsappNumber ?? ""),
      customerId: customer.id,
      orderId: order?.id ?? null,
      orderNumber: order?.orderNumber ?? null,
      productId: input.productId ?? null,
      returnId: input.returnId ?? null,
      refundId: input.refundId ?? null,
      announcementId: input.announcementId ?? null,
      quotationId: null,
      emailId: null,
      from: null,
      cc: [],
      bcc: [],
      locale,
      subject: channel === "email" ? subject : null,
      attachments:
        channel === "email" && input.attachInvoiceId
          ? [{ kind: "invoice_pdf", id: input.attachInvoiceId }]
          : [],
      status: outcome,
      attempts: outcome === "sent" ? 1 : outcome === "failed" ? 6 : 0,
      maxAttempts: 6,
      nextAttemptAt: outcome === "queued" ? at : null,
      sentAt: outcome === "sent" ? at : null,
      providerMessageId:
        outcome === "sent"
          ? channel === "email"
            ? `0100018${newId(now).slice(-12)}@email.amazonses.com`
            : `wamid.${newId(now).slice(-16)}`
          : null,
      // No report yet; the demo data adds some (seed.ts).
      delivery: null,
      lastError:
        outcome === "failed"
          ? (input.error ?? "Provider refused the message.")
          : null,
      reason: skipped ? "WhatsApp is not configured." : null,
      history:
        outcome === "sent"
          ? [{ at, ok: true }]
          : outcome === "failed"
            ? [
                {
                  at,
                  ok: false,
                  error: input.error ?? "Provider refused the message.",
                },
              ]
            : [],
      createdAt: at,
      updatedAt: at,
      data: {
        ...(order
          ? {
              orderNumber: order.orderNumber,
              customerName:
                `${order.customer.firstName ?? ""} ${order.customer.lastName ?? ""}`.trim(),
            }
          : {}),
        ...input.data,
      },
    };
    db.notifications.push(record);
  }
}

// --- Invoices (12) ----------------------------------------------------------

function nextNumber(
  db: Db,
  kind: "invoice" | "creditNote",
  now: number,
): string {
  const year = berlinDay(now).slice(0, 4);
  if (kind === "invoice") {
    db.counters.invoice += 1;
    return `INV-${year}-${String(db.counters.invoice).padStart(6, "0")}`;
  }
  db.counters.creditNote += 1;
  return `CN-${year}-${String(db.counters.creditNote).padStart(6, "0")}`;
}

function sellerOf(db: Db): InvoiceDetail["seller"] {
  const {
    missingForInvoices: _missing,
    logoUrl: _logo,
    invoiceFooter: _footer,
    ...seller
  } = db.settings.company;
  return seller;
}

function partyOf(
  address: BillingAddress,
): NonNullable<InvoiceDetail["deliveryAddress"]> {
  return {
    name: `${address.firstName} ${address.lastName}`,
    company: address.company ?? null,
    addressLines: [
      `${address.street} ${address.houseNumber}`,
      ...(address.additionalLine ? [address.additionalLine] : []),
      `${address.postalCode} ${address.city}`,
    ],
  };
}

/** Who the document is made out to: the billing address of the order (45). */
function customerBlock(order: OrderRecord): InvoiceDetail["customer"] {
  return {
    ...partyOf(billingAddressOf(order)),
    email: order.customer.email ?? "",
  };
}

/**
 * Where the goods went, for an order with a billing address of its own
 * (45); `null` for the others: the address of the customer says it.
 */
function deliveryBlock(order: OrderRecord): InvoiceDetail["deliveryAddress"] {
  return order.billingAddress ? partyOf(order.deliveryAddress) : null;
}

/** What still blocks invoicing (5). */
export function companyMissing(db: Db) {
  const company = db.settings.company;
  const missing: ("name" | "addressLines" | "email" | "vatId or taxNumber")[] =
    [];
  if (!company.name.trim()) missing.push("name");
  if (company.addressLines.length === 0) missing.push("addressLines");
  if (!company.email.trim()) missing.push("email");
  if (!company.vatId && !company.taxNumber) missing.push("vatId or taxNumber");
  return missing;
}

/**
 * The invoice of a paid order, issued the moment the money is captured
 * (12): from the agreed bill, issued and paid at the same moment.
 */
function discountLines(
  order: OrderRecord,
  language: "en" | "de",
): InvoiceDetail["lines"] {
  if (!order.discount || order.totals.discount === 0) return [];
  const byRate = new Map<number, number>();
  for (const item of order.items) {
    if (item.discountAmount === 0) continue;
    byRate.set(
      item.vatRate,
      (byRate.get(item.vatRate) ?? 0) + item.discountAmount,
    );
  }
  return [...byRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([vatRate, amount]) => ({
      description: `${language === "de" ? "Rabatt" : "Discount"} ${order.discount?.code}`,
      sku: null,
      quantity: 1,
      unitPrice: -amount,
      vatRate,
      vatPercent: vatRate / 100,
      lineTotal: -amount,
    }));
}

/** The redeemed coins as one negative line per VAT rate (30). */
function rewardLines(
  order: OrderRecord,
  language: "en" | "de",
): InvoiceDetail["lines"] {
  if (!order.rewards || order.totals.rewards === 0) return [];
  const byRate = new Map<number, number>();
  for (const item of order.items) {
    const amount = item.rewardAmount ?? 0;
    if (amount === 0) continue;
    byRate.set(item.vatRate, (byRate.get(item.vatRate) ?? 0) + amount);
  }
  return [...byRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([vatRate, amount]) => ({
      description: `${language === "de" ? "Eingelöste Coins" : "Coins redeemed"} (${order.rewards?.coins})`,
      sku: null,
      quantity: 1,
      unitPrice: -amount,
      vatRate,
      vatPercent: vatRate / 100,
      lineTotal: -amount,
    }));
}

export function issueInvoice(
  db: Db,
  order: OrderRecord,
  now: number,
): InvoiceDetail {
  const language = order.language;
  const invoice: InvoiceDetail = {
    id: newId(now),
    number: nextNumber(db, "invoice", now),
    type: "invoice",
    orderNumber: order.orderNumber,
    issuedAt: iso(now),
    paidAt: iso(now),
    total: order.totals.total,
    currency: "EUR",
    language,
    invoiceNumber: null,
    creditReason: null,
    orderId: order.id,
    customerId: order.customer.id,
    creditReference: null,
    seller: sellerOf(db),
    customer: customerBlock(order),
    deliveryAddress: deliveryBlock(order),
    lines: [
      ...order.items.map((item) => ({
        description: `${(language === "de" ? item.name.de : null) ?? item.name.en}, ${item.packSize.label}`,
        sku: item.sku,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        vatRate: item.vatRate,
        vatPercent: item.vatPercent,
        lineTotal: item.lineTotal,
      })),
      // The discount as one negative line per VAT rate (26, section 3).
      ...discountLines(order, language),
      ...rewardLines(order, language),
      ...(order.totals.deliveryFee > 0
        ? [
            {
              description: language === "de" ? "Lieferung" : "Delivery",
              sku: null,
              quantity: 1,
              unitPrice: order.totals.deliveryFee,
              vatRate: order.totals.vat[0]?.vatRate ?? 700,
              vatPercent: (order.totals.vat[0]?.vatRate ?? 700) / 100,
              lineTotal: order.totals.deliveryFee,
            },
          ]
        : []),
    ],
    totals: order.totals,
    footer: db.settings.company.invoiceFooter ?? null,
  };
  db.invoices.push(invoice);
  order.payment.invoiceId = invoice.id;
  order.payment.invoiceNumber = invoice.number;
  return invoice;
}

/**
 * A credit note after a correction or a return of a paid order (12). The
 * final bill went down; what was paid too much waits for a refund the
 * admin decides (`needsRefund`).
 */
export function issueCreditNote(
  db: Db,
  order: OrderRecord,
  amount: number,
  reason: "return" | "adjustment",
  now: number,
  reference: string | null = null,
): InvoiceDetail | null {
  const payment = order.payment;
  if (!payment.invoiceNumber || amount <= 0) return null;
  const rate =
    order.finalTotals.vat[0]?.vatRate ?? order.totals.vat[0]?.vatRate ?? 700;
  const totals = totalsOf([{ gross: amount, vatRate: rate }], 0);
  const note: InvoiceDetail = {
    id: newId(now),
    number: nextNumber(db, "creditNote", now),
    type: "credit_note",
    orderNumber: order.orderNumber,
    issuedAt: iso(now),
    paidAt: null,
    total: amount,
    currency: "EUR",
    language: order.language,
    invoiceNumber: payment.invoiceNumber,
    creditReason: reason,
    orderId: order.id,
    customerId: order.customer.id,
    creditReference: reference,
    seller: sellerOf(db),
    customer: customerBlock(order),
    deliveryAddress: deliveryBlock(order),
    lines: [
      {
        description:
          reason === "return"
            ? "Credit for returned goods"
            : "Credit for goods not delivered",
        sku: null,
        quantity: 1,
        unitPrice: amount,
        vatRate: rate,
        vatPercent: rate / 100,
        lineTotal: amount,
      },
    ],
    totals,
    footer: db.settings.company.invoiceFooter ?? null,
  };
  db.invoices.push(note);
  payment.creditedAmount += amount;
  pushHistory(
    order,
    {
      field: "payment",
      from: order.paymentStatus,
      to: "credited",
      by: "system",
      note: note.number,
    },
    now,
  );
  return note;
}

export function invoiceSummary(invoice: InvoiceDetail): InvoiceSummary {
  return {
    id: invoice.id,
    number: invoice.number,
    type: invoice.type,
    orderNumber: invoice.orderNumber,
    issuedAt: invoice.issuedAt,
    paidAt: invoice.paidAt,
    total: invoice.total,
    currency: invoice.currency,
    language: invoice.language,
    invoiceNumber: invoice.invoiceNumber,
    creditReason: invoice.creditReason,
  };
}

export function customerOf(db: Db, order: OrderRecord): Customer | undefined {
  return db.customers.find((entry) => entry.id === order.customer.id);
}
