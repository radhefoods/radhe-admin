// Section 26: discount codes of the retail shop. doc/DISCOUNT_CODES.md.
// The codes, their uses by orders, the arithmetic that spreads a discount
// over the lines of an order, and the admin routes.

import { z } from "zod";
import type {
  CustomerEligibility,
  DiscountCode,
  DiscountState,
  DiscountType,
  DiscountUse,
  DiscountUseState,
  OrderItem,
  StripeCodeBlocker,
} from "../../src/lib/api/types/index.ts";
import type { AdminRecord, Db, OrderRecord } from "../db.ts";
import {
  enumParam,
  fail,
  json,
  newId,
  noContent,
  page,
  searchParam,
  zId,
} from "../http.ts";
import type { Router } from "../router.ts";
import { DAY, HOUR, iso } from "../time.ts";
import {
  MAX_SCOPE_ENTRIES,
  cleanBrands,
  cleanIds,
  scopeView,
  unknownCategories,
} from "./automatic-discounts.ts";

export interface DiscountCodeRecord {
  id: string;
  code: string;
  note: string | null;
  type: DiscountType;
  value: number;
  appliesToSaleItems: boolean;
  /** The categories the code is for (section 2.1); absent or empty: every category. */
  categoryIds?: string[];
  /** The brands the code is for; absent or empty: every brand. */
  brands?: string[];
  /** Who may use the code (section 2.2); absent on a code made before 2026-12-24: all. */
  customerEligibility?: CustomerEligibility;
  /** The addresses of an `emails` code, trimmed and in lower case. */
  eligibleEmails?: string[];
  minOrderValue: number | null;
  startsAt: string | null;
  expiresAt: string | null;
  maxUses: number | null;
  oncePerCustomer: boolean;
  isActive: boolean;
  usedCount: number;
  reservedCount: number;
  /**
   * What Stripe knows of the code (26, "The code at Stripe"): whether it
   * has the code as it stands (`told`, with what it was made of), when it
   * was last told and why it could not be told. Absent: never told.
   */
  stripe?: {
    told: boolean;
    signature: string;
    syncedAt: string | null;
    error: string | null;
  };
  /** The admin who created it. */
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** One order made with a code. */
export interface DiscountUseRecord {
  id: string;
  codeId: string;
  code: string;
  customerId: string;
  customerEmail: string;
  orderId: string;
  orderNumber: string;
  amount: number;
  state: DiscountUseState;
  /** True while reserved or used. */
  counts: boolean;
  perCustomer: boolean;
  at: string;
  settledAt: string | null;
}

const CODE = /^[A-Z0-9](?:[A-Z0-9-]{2,18})[A-Z0-9]$/;
const GENERATED_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// --- Views ------------------------------------------------------------------------

/** Derived in this order: switched off, before the start, after the end, used up, active. */
export function discountState(
  record: DiscountCodeRecord,
  now: number,
): DiscountState {
  if (!record.isActive) return "inactive";
  if (record.startsAt && Date.parse(record.startsAt) > now) return "scheduled";
  if (record.expiresAt && Date.parse(record.expiresAt) <= now) return "expired";
  if (
    record.maxUses !== null &&
    record.usedCount + record.reservedCount >= record.maxUses
  ) {
    return "exhausted";
  }
  return "active";
}

// --- The code at Stripe -------------------------------------------------------------

/** The rules of a code that Stripe cannot check; empty: Stripe can take it. */
export function stripeBlockers(
  record: DiscountCodeRecord,
): StripeCodeBlocker[] {
  const blockers: StripeCodeBlocker[] = [];
  if (record.type === "free_delivery") blockers.push("free_delivery");
  if ((record.categoryIds ?? []).length + (record.brands ?? []).length > 0) {
    blockers.push("scope");
  }
  if (record.type !== "free_delivery" && !record.appliesToSaleItems) {
    blockers.push("sale_items");
  }
  if ((record.customerEligibility ?? "all") !== "all") {
    blockers.push("customers");
  }
  if (record.oncePerCustomer) blockers.push("once_per_customer");
  return blockers;
}

/**
 * What Stripe is to know of the code at this moment, as one text; empty
 * when Stripe is to refuse it: a rule it cannot check, switched off, not
 * begun, over or used up. The uses left count the paid orders only.
 */
function stripeSignature(record: DiscountCodeRecord, now: number): string {
  if (stripeBlockers(record).length > 0 || !record.isActive) return "";
  if (record.startsAt && Date.parse(record.startsAt) > now) return "";
  if (record.expiresAt && Date.parse(record.expiresAt) <= now) return "";
  const left =
    record.maxUses === null ? null : record.maxUses - record.usedCount;
  if (left !== null && left <= 0) return "";
  return [
    record.code,
    record.type,
    record.value,
    record.minOrderValue ?? "",
    record.expiresAt ?? "",
    left ?? "",
  ].join("|");
}

/**
 * Tells Stripe about one code, as the API does when a code is saved and
 * with its job. Nothing happens while Stripe knows the code as it stands.
 * `db.stripeCodesRefused` plays a Stripe that refuses: the reason is kept
 * and the save itself goes through. `patient` is the run over all codes,
 * which leaves a refused code alone (30 minutes at the API; here until
 * the code is saved again, so that the demo keeps its refused code).
 */
export function syncStripeCode(
  db: Db,
  record: DiscountCodeRecord,
  now: number,
  patient = false,
): void {
  const signature = stripeSignature(record, now);
  const known = record.stripe;
  const inLine =
    (known?.signature ?? "") === signature &&
    Boolean(known?.told) === (signature !== "") &&
    !known?.error;
  if (inLine || (patient && known?.error)) return;
  if (db.stripeCodesRefused) {
    record.stripe = {
      told: known?.told ?? false,
      signature: "",
      syncedAt: iso(now),
      error: db.stripeCodesRefused.slice(0, 300),
    };
    return;
  }
  record.stripe = {
    told: signature !== "",
    signature,
    syncedAt: iso(now),
    error: null,
  };
}

export function discountView(
  db: Db,
  record: DiscountCodeRecord,
  now: number,
): DiscountCode {
  const admin = db.admins.find((entry) => entry.id === record.createdBy);
  return {
    id: record.id,
    code: record.code,
    note: record.note,
    type: record.type,
    value: record.value,
    appliesToSaleItems: record.appliesToSaleItems,
    scope: scopeView(db, {
      categoryIds: record.categoryIds ?? [],
      brands: record.brands ?? [],
    }),
    customerEligibility: record.customerEligibility ?? "all",
    eligibleEmails: record.eligibleEmails ?? [],
    minOrderValue: record.minOrderValue,
    startsAt: record.startsAt,
    expiresAt: record.expiresAt,
    maxUses: record.maxUses,
    oncePerCustomer: record.oncePerCustomer,
    isActive: record.isActive,
    usedCount: record.usedCount,
    reservedCount: record.reservedCount,
    remainingUses:
      record.maxUses === null
        ? null
        : Math.max(0, record.maxUses - record.usedCount - record.reservedCount),
    state: discountState(record, now),
    stripe: {
      eligible: stripeBlockers(record).length === 0,
      blockers: stripeBlockers(record),
      active: Boolean(record.stripe?.told) && !record.stripe?.error,
      syncedAt: record.stripe?.syncedAt ?? null,
      error: record.stripe?.error ?? null,
    },
    createdBy: admin ? { id: admin.id, name: admin.name } : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function useView(record: DiscountUseRecord): DiscountUse {
  return {
    id: record.id,
    orderId: record.orderId,
    orderNumber: record.orderNumber,
    customer: { id: record.customerId, email: record.customerEmail },
    amount: record.amount,
    state: record.state,
    at: record.at,
    settledAt: record.settledAt,
  };
}

function discountById(db: Db, id: string): DiscountCodeRecord {
  const found = db.discountCodes.find((entry) => entry.id === id);
  if (!found) throw fail(404, "DISCOUNT_NOT_FOUND", "Discount code not found.");
  return found;
}

const inUse = (record: DiscountCodeRecord) =>
  record.usedCount + record.reservedCount > 0;

function inUseError(record: DiscountCodeRecord) {
  return fail(
    409,
    "DISCOUNT_IN_USE",
    "Orders were made with this code; it keeps its text and cannot be deleted.",
    { usedCount: record.usedCount, reservedCount: record.reservedCount },
  );
}

// --- The arithmetic (section 3) --------------------------------------------------------

/**
 * The discount of some lines: the amount, and each line's share in
 * proportion to its value, rounded down with the cents left over going to
 * the largest remainders. A line on sale is left out when the code says so.
 */
export function discountShares(
  items: Pick<OrderItem, "lineTotal" | "regularUnitPrice" | "unitPrice">[],
  code: Pick<DiscountCodeRecord, "type" | "value" | "appliesToSaleItems">,
): { amount: number; shares: number[] } {
  const eligible = items.map(
    (item) =>
      code.appliesToSaleItems ||
      item.regularUnitPrice === null ||
      item.regularUnitPrice === item.unitPrice,
  );
  const goods = items.reduce(
    (sum, item, index) => sum + (eligible[index] ? item.lineTotal : 0),
    0,
  );
  // A free-delivery code takes nothing off the goods (34).
  const amount =
    goods === 0 || code.type === "free_delivery"
      ? 0
      : code.type === "percent"
        ? Math.round((goods * code.value) / 100)
        : Math.min(code.value, goods);
  const exact = items.map((item, index) =>
    eligible[index] && goods > 0 ? (amount * item.lineTotal) / goods : 0,
  );
  const shares = exact.map((value) => Math.floor(value));
  let left = amount - shares.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .filter((entry) => eligible[entry.index])
    .sort((a, b) => b.remainder - a.remainder);
  for (const entry of order) {
    if (left <= 0) break;
    shares[entry.index] = (shares[entry.index] ?? 0) + 1;
    left -= 1;
  }
  return { amount, shares };
}

/** The part of a line's discount that belongs to `units` of its `quantity`. */
export function discountOfUnits(
  item: Pick<OrderItem, "discountAmount" | "quantity">,
  units: number,
): number {
  if (item.quantity === 0) return 0;
  return Math.round((item.discountAmount * units) / item.quantity);
}

// --- Uses by orders ------------------------------------------------------------------

/**
 * Checkout: the order is made with the code, one use is reserved. The
 * order's lines carry their shares already (`discountShares`).
 */
export function reserveDiscountUse(
  db: Db,
  order: OrderRecord,
  code: DiscountCodeRecord,
  amount: number,
  now: number,
): void {
  code.reservedCount += 1;
  code.updatedAt = iso(now);
  db.discountUses.push({
    id: newId(now),
    codeId: code.id,
    code: code.code,
    customerId: order.customer.id,
    customerEmail: order.customer.email ?? `deleted:${order.customer.id}`,
    orderId: order.id,
    orderNumber: order.orderNumber,
    amount,
    state: "reserved",
    counts: true,
    perCustomer: code.oncePerCustomer,
    at: iso(now),
    settledAt: null,
  });
  order.discount = {
    code: code.code,
    type: code.type,
    value: code.value,
    amount,
    state: "reserved",
  };
}

/** The payment counts the use (`used`); an order given up unpaid gives it back (`released`). */
export function settleDiscountUse(
  db: Db,
  order: OrderRecord,
  state: "used" | "released",
  now: number,
): void {
  const use = db.discountUses.find(
    (entry) => entry.orderId === order.id && entry.state === "reserved",
  );
  if (!use) return;
  use.state = state;
  use.counts = state === "used";
  use.settledAt = iso(now);
  const code = db.discountCodes.find((entry) => entry.id === use.codeId);
  if (code) {
    code.reservedCount = Math.max(0, code.reservedCount - 1);
    if (state === "used") code.usedCount += 1;
    code.updatedAt = iso(now);
  }
  if (order.discount) order.discount = { ...order.discount, state };
}

// --- Routes ------------------------------------------------------------------------

const zInstant = z.iso.datetime({ offset: true });
const zCode = z
  .string()
  .trim()
  .min(4)
  .max(20)
  .transform((value) => value.toUpperCase())
  .refine((value) => CODE.test(value), {
    message:
      "code must be 4 to 20 letters, digits and hyphens, starting and ending with a letter or digit",
  });

const MAX_ELIGIBLE_EMAILS = 500;
const normalizeEmail = (value: string) => value.trim().toLowerCase();

/** The addresses of a request: each a valid address, none twice, in any capitals. */
const zEligibleEmails = z
  .array(z.string())
  .max(
    MAX_ELIGIBLE_EMAILS,
    `eligibleEmails must contain no more than ${MAX_ELIGIBLE_EMAILS} elements`,
  )
  .transform((list) => list.map(normalizeEmail))
  .superRefine((list, context) => {
    if (
      list.some(
        (email) => email.length > 254 || !z.email().safeParse(email).success,
      )
    ) {
      context.addIssue({
        code: "custom",
        message: "each value in eligibleEmails must be an email",
      });
    }
    if (new Set(list).size !== list.length) {
      context.addIssue({
        code: "custom",
        message: "eligibleEmails must not name the same address twice",
      });
    }
  });

const zCreate = z.strictObject({
  code: zCode.optional(),
  note: z.string().max(200).optional(),
  type: z.enum(["percent", "fixed", "free_delivery"]),
  // 0 is the value of a free-delivery code; the other kinds need at least 1,
  // which is checked with the type (`valueFor`).
  value: z.number().int().min(0).max(1_000_000),
  appliesToSaleItems: z.boolean().optional(),
  categoryIds: z.array(zId).max(MAX_SCOPE_ENTRIES).nullish(),
  brands: z.array(z.string().max(80)).max(MAX_SCOPE_ENTRIES).nullish(),
  customerEligibility: z.enum(["all", "registered", "emails"]).optional(),
  eligibleEmails: zEligibleEmails.nullish(),
  minOrderValue: z.number().int().min(1).max(10_000_000).nullable().optional(),
  startsAt: zInstant.nullable().optional(),
  expiresAt: zInstant.nullable().optional(),
  maxUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
  oncePerCustomer: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

const zPatch = zCreate.partial();

const utc = (value: string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

/**
 * The value a code of a type is stored with (26, 34): at least 1 and, for
 * a percentage, at most 100. Free delivery takes nothing off the goods:
 * its value is 0, whatever was sent.
 */
function valueFor(type: DiscountType, value: number): number {
  if (type === "free_delivery") return 0;
  if (value < 1) {
    throw fail(
      400,
      "DISCOUNT_VALUE_INVALID",
      "A percentage or an amount is at least 1.",
    );
  }
  if (type === "percent" && value > 100) {
    throw fail(400, "DISCOUNT_VALUE_INVALID", "A percentage is at most 100.");
  }
  return value;
}

/**
 * The scope of a code, checked (section 2.1). Free delivery is for the
 * order and cannot have one; a category that is named must exist.
 */
function scopeOf(
  db: Db,
  type: DiscountType,
  categoryIds: string[] | null | undefined,
  brandNames: string[] | null | undefined,
  checkCategories = true,
): { categoryIds: string[]; brands: string[] } {
  const ids = cleanIds(categoryIds);
  const brands = cleanBrands(brandNames);
  if (type === "free_delivery" && ids.length + brands.length > 0) {
    throw fail(
      400,
      "DISCOUNT_SCOPE_INVALID",
      "A code for free delivery is for the whole order: it cannot be limited to categories or brands.",
    );
  }
  if (checkCategories) {
    const unknown = unknownCategories(db, ids);
    if (unknown.length > 0) {
      throw fail(
        400,
        "DISCOUNT_SCOPE_INVALID",
        "A category of the code does not exist.",
        { categoryIds: unknown },
      );
    }
  }
  return { categoryIds: ids, brands };
}

/**
 * Who may use a code, checked (section 2.2): a code for some email
 * addresses names at least one. The other kinds keep no addresses,
 * whatever was sent along.
 */
function eligibilityOf(
  kind: CustomerEligibility,
  emails: string[] | null | undefined,
): { customerEligibility: CustomerEligibility; eligibleEmails: string[] } {
  if (kind !== "emails")
    return { customerEligibility: kind, eligibleEmails: [] };
  const cleaned = [...new Set((emails ?? []).filter(Boolean))];
  if (cleaned.length === 0) {
    throw fail(
      400,
      "DISCOUNT_ELIGIBILITY_INVALID",
      "A code for specific email addresses needs at least one address.",
    );
  }
  return { customerEligibility: kind, eligibleEmails: cleaned };
}

function assertSchedule(
  startsAt: string | null,
  expiresAt: string | null,
): void {
  if (startsAt && expiresAt && Date.parse(expiresAt) <= Date.parse(startsAt)) {
    throw fail(
      400,
      "DISCOUNT_SCHEDULE_INVALID",
      "expiresAt must come after startsAt.",
    );
  }
}

function assertFree(db: Db, code: string, except?: string): void {
  if (
    db.discountCodes.some((entry) => entry.code === code && entry.id !== except)
  ) {
    throw fail(409, "DISCOUNT_CODE_TAKEN", "This code exists already.");
  }
}

/** Eight characters of `A–Z 2–9` without `I` and `O`, not taken yet. */
export function generateCode(
  db: Db,
  random: () => number = Math.random,
): string {
  for (;;) {
    let code = "";
    for (let index = 0; index < 8; index += 1) {
      code +=
        GENERATED_ALPHABET[Math.floor(random() * GENERATED_ALPHABET.length)];
    }
    if (!db.discountCodes.some((entry) => entry.code === code)) return code;
  }
}

export function registerDiscounts(router: Router): void {
  const base = "/v1/admin/discounts";
  const STATES: readonly DiscountState[] = [
    "active",
    "inactive",
    "scheduled",
    "expired",
    "exhausted",
  ];

  router.get(base, { permission: "discounts.read" }, (ctx) => {
    const q = searchParam(ctx.query)?.toLowerCase();
    const status = enumParam(ctx.query, "status", STATES);
    const rows = [...ctx.db.discountCodes]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .filter(
        (entry) =>
          !q ||
          entry.code.toLowerCase().includes(q) ||
          (entry.note ?? "").toLowerCase().includes(q),
      )
      .map((entry) => {
        // The job of the API: a code that ended meanwhile is off at Stripe.
        syncStripeCode(ctx.db, entry, ctx.now, true);
        return discountView(ctx.db, entry, ctx.now);
      })
      .filter((entry) => !status || entry.state === status);
    return json(page(rows, ctx.query, 24));
  });

  router.post(base, { permission: "discounts.manage" }, async (ctx) => {
    const input = await ctx.body(zCreate);
    const startsAt = utc(input.startsAt);
    const expiresAt = utc(input.expiresAt);
    assertSchedule(startsAt, expiresAt);
    const value = valueFor(input.type, input.value);
    const scope = scopeOf(ctx.db, input.type, input.categoryIds, input.brands);
    const eligibility = eligibilityOf(
      input.customerEligibility ?? "all",
      input.eligibleEmails,
    );
    const code = input.code ?? generateCode(ctx.db);
    assertFree(ctx.db, code);
    const record: DiscountCodeRecord = {
      id: newId(ctx.now),
      code,
      note: input.note?.trim() || null,
      type: input.type,
      value,
      appliesToSaleItems: input.appliesToSaleItems ?? true,
      ...scope,
      ...eligibility,
      minOrderValue: input.minOrderValue ?? null,
      startsAt,
      expiresAt,
      maxUses: input.maxUses ?? null,
      oncePerCustomer: input.oncePerCustomer ?? false,
      isActive: input.isActive ?? true,
      usedCount: 0,
      reservedCount: 0,
      createdBy: ctx.admin.id,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    ctx.db.discountCodes.push(record);
    syncStripeCode(ctx.db, record, ctx.now);
    return json({ discount: discountView(ctx.db, record, ctx.now) }, 201);
  });

  router.get(`${base}/:id`, { permission: "discounts.read" }, (ctx) => {
    const record = discountById(ctx.db, ctx.params.id ?? "");
    syncStripeCode(ctx.db, record, ctx.now, true);
    return json({ discount: discountView(ctx.db, record, ctx.now) });
  });

  router.patch(
    `${base}/:id`,
    { permission: "discounts.manage" },
    async (ctx) => {
      const input = await ctx.body(zPatch);
      const record = discountById(ctx.db, ctx.params.id ?? "");
      const type = input.type ?? record.type;
      // A change of the type can change the value too: free delivery has
      // none, and the way back needs a value in the same request.
      const value = valueFor(type, input.value ?? record.value);
      const startsAt =
        input.startsAt === undefined ? record.startsAt : utc(input.startsAt);
      const expiresAt =
        input.expiresAt === undefined ? record.expiresAt : utc(input.expiresAt);
      assertSchedule(startsAt, expiresAt);
      // The scope: what the request names replaces what was there; the
      // result must still fit the type.
      const scope =
        input.categoryIds !== undefined ||
        input.brands !== undefined ||
        input.type !== undefined
          ? scopeOf(
              ctx.db,
              type,
              input.categoryIds === undefined
                ? record.categoryIds
                : input.categoryIds,
              input.brands === undefined ? record.brands : input.brands,
              input.categoryIds !== undefined,
            )
          : null;
      // Who the code is for: a request that names neither field leaves
      // both as they are; the result must still have its addresses.
      const eligibility =
        input.customerEligibility !== undefined ||
        input.eligibleEmails !== undefined
          ? eligibilityOf(
              input.customerEligibility ?? record.customerEligibility ?? "all",
              input.eligibleEmails === undefined
                ? record.eligibleEmails
                : input.eligibleEmails,
            )
          : null;
      if (input.code !== undefined && input.code !== record.code) {
        if (inUse(record)) throw inUseError(record);
        assertFree(ctx.db, input.code, record.id);
        record.code = input.code;
      }
      if (input.note !== undefined) record.note = input.note.trim() || null;
      record.type = type;
      record.value = value;
      if (input.appliesToSaleItems !== undefined) {
        record.appliesToSaleItems = input.appliesToSaleItems;
      }
      if (input.minOrderValue !== undefined) {
        record.minOrderValue = input.minOrderValue;
      }
      record.startsAt = startsAt;
      record.expiresAt = expiresAt;
      if (input.maxUses !== undefined) record.maxUses = input.maxUses;
      if (input.oncePerCustomer !== undefined) {
        record.oncePerCustomer = input.oncePerCustomer;
      }
      if (input.isActive !== undefined) record.isActive = input.isActive;
      if (scope && input.categoryIds !== undefined) {
        record.categoryIds = scope.categoryIds;
      }
      if (scope && input.brands !== undefined) record.brands = scope.brands;
      if (eligibility) Object.assign(record, eligibility);
      record.updatedAt = iso(ctx.now);
      // Saving tries Stripe at once, also for a code Stripe refused before.
      syncStripeCode(ctx.db, record, ctx.now);
      return json({ discount: discountView(ctx.db, record, ctx.now) });
    },
  );

  router.delete(`${base}/:id`, { permission: "discounts.manage" }, (ctx) => {
    const record = discountById(ctx.db, ctx.params.id ?? "");
    if (inUse(record)) throw inUseError(record);
    ctx.db.discountCodes = ctx.db.discountCodes.filter(
      (entry) => entry !== record,
    );
    return noContent();
  });

  router.get(`${base}/:id/uses`, { permission: "discounts.read" }, (ctx) => {
    const record = discountById(ctx.db, ctx.params.id ?? "");
    const rows = ctx.db.discountUses
      .filter((entry) => entry.codeId === record.id)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map(useView);
    return json(page(rows, ctx.query, 24));
  });
}

// --- Demo data -------------------------------------------------------------------

/**
 * The codes of the demo, made before the orders so that some orders can
 * be placed with them. Their counts follow from the orders.
 */
export interface DemoDiscountCodes {
  spring: DiscountCodeRecord;
  earlyBird: DiscountCodeRecord;
  welcome: DiscountCodeRecord;
  diwali: DiscountCodeRecord;
  staff: DiscountCodeRecord;
  xmas: DiscountCodeRecord;
  thanks: DiscountCodeRecord;
  newYear: DiscountCodeRecord;
}

/** Why Stripe refused the one code of the demo that it could not be told. */
export const DEMO_STRIPE_REFUSAL =
  "The provided key does not have the required permissions for this endpoint.";

/**
 * What Stripe knows of the demo codes, once the orders of the demo have
 * counted their uses: every code was told two hours ago, and one of them
 * was refused.
 */
export function seedStripeCodes(db: Db, now: number): void {
  const at = now - 2 * HOUR;
  for (const record of db.discountCodes) {
    syncStripeCode(db, record, at);
    if (record.code === "NEWYEAR10") {
      record.stripe = {
        told: false,
        signature: "",
        syncedAt: iso(at),
        error: DEMO_STRIPE_REFUSAL,
      };
    }
  }
}

export function seedDiscountCodes(
  db: Db,
  now: number,
  admin: AdminRecord,
): DemoDiscountCodes {
  const long = now - 60 * DAY;
  let at = long;
  const make = (
    code: string,
    input: Partial<DiscountCodeRecord> &
      Pick<DiscountCodeRecord, "type" | "value">,
  ): DiscountCodeRecord => {
    at += 3 * DAY;
    const record: DiscountCodeRecord = {
      id: newId(at),
      code,
      note: null,
      appliesToSaleItems: true,
      minOrderValue: null,
      startsAt: null,
      expiresAt: null,
      maxUses: null,
      oncePerCustomer: false,
      isActive: true,
      usedCount: 0,
      reservedCount: 0,
      createdBy: admin.id,
      createdAt: iso(at),
      updatedAt: iso(at),
      ...input,
    };
    db.discountCodes.push(record);
    return record;
  };
  return {
    spring: make("SPRING15", {
      type: "percent",
      value: 15,
      note: "Spring sale on the homepage",
      expiresAt: iso(now - 30 * DAY),
    }),
    earlyBird: make("EARLYBIRD", {
      type: "percent",
      value: 12,
      note: "First three orders of the new range",
      maxUses: 3,
    }),
    welcome: make("WELCOME5", {
      type: "fixed",
      value: 500,
      note: "Sign-up email",
      minOrderValue: 2500,
      oncePerCustomer: true,
      // For customers with an account (section 2.2).
      customerEligibility: "registered",
    }),
    diwali: make("DIWALI10", {
      type: "percent",
      value: 10,
      note: "Diwali newsletter",
      maxUses: 100,
      oncePerCustomer: true,
      expiresAt: iso(now + 20 * DAY),
    }),
    staff: make("STAFF50", {
      type: "percent",
      value: 50,
      note: "Family and staff; switched off outside the test week",
      appliesToSaleItems: false,
      isActive: false,
      // The one code of the demo for some email addresses (section 2.2).
      customerEligibility: "emails",
      eligibleEmails: [
        "anna.schmidt@example.com",
        "gita.rao@example.com",
        "jonas.weber@example.com",
      ],
    }),
    // The one code of the demo for some products only (section 2.1).
    xmas: make("XMAS20", {
      type: "percent",
      value: 20,
      note: "Christmas campaign",
      categoryIds: db.categories
        .filter((entry) => entry.name.en === "Sweets")
        .map((entry) => entry.id),
      brands: ["Haldiram's"],
      startsAt: iso(now + 30 * DAY),
      expiresAt: iso(now + 60 * DAY),
      maxUses: 50,
    }),
    // The two codes without a rule Stripe cannot check (26, "The code at
    // Stripe"): one that Stripe has, and one that Stripe refused.
    thanks: make("THANKS5", {
      type: "percent",
      value: 5,
      note: "Thank-you card in every parcel",
    }),
    newYear: make("NEWYEAR10", {
      type: "percent",
      value: 10,
      note: "New Year newsletter",
      maxUses: 200,
      expiresAt: iso(now + 25 * DAY),
    }),
  };
}
