// Section 40: automatic discounts of the retail shop. Rules that reduce
// the prices of brands and categories without a code.
// docs/reference/backend/automatic-discounts.md: the rules of the shop
// (section 2), how the prices follow (3), the calls and the preview (6),
// the errors (8). The scope of a rule is that of a discount code (26,
// section 2.1), so the helpers for it live here and the codes use them.

import { z } from "zod";
import type {
  AutomaticDiscount,
  AutomaticDiscountPreview,
  AutomaticDiscountState,
  DiscountScope,
  PreviewOutcome,
  PreviewProduct,
  PriceRun,
} from "../../src/lib/api/types/index.ts";
import type { AdminRecord, Db, ProductRecord, VariantRecord } from "../db.ts";
import {
  ancestorsOf,
  effectivePriceOf,
  manualPriceOf,
  rulePriceOf,
  sortedVariants,
} from "../domain.ts";
import {
  enumParam,
  fail,
  json,
  newId,
  noContent,
  pageQuery,
  searchParam,
  zId,
} from "../http.ts";
import type { Router } from "../router.ts";
import { DAY, iso } from "../time.ts";

export interface AutomaticDiscountRecord {
  id: string;
  name: string;
  percent: number;
  categoryIds: string[];
  brands: string[];
  excludedProductIds: string[];
  excludedVariantIds: string[];
  startsAt: string;
  endsAt: string | null;
  isActive: boolean;
  /** The admin who created it. */
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

// --- The scope, shared with the discount codes ----------------------------------

/** The most categories or brands one discount can name. */
export const MAX_SCOPE_ENTRIES = 200;
const MAX_EXCLUSIONS = 2000;

export interface ProductScope {
  categoryIds: string[];
  brands: string[];
}

/** Ids as they are stored on a scope: none twice. */
export function cleanIds(ids: string[] | null | undefined): string[] {
  return [...new Set(ids ?? [])];
}

/** Brand names as they are stored on a scope: trimmed, none empty, none twice. */
export function cleanBrands(brands: string[] | null | undefined): string[] {
  return [
    ...new Set((brands ?? []).map((brand) => brand.trim()).filter(Boolean)),
  ];
}

/** The category of a product and every category above it. */
function categoryPath(db: Db, product: ProductRecord): Set<string> {
  const category = db.categories.find(
    (entry) => entry.id === product.categoryId,
  );
  return new Set([
    product.categoryId,
    ...(category ? ancestorsOf(db, category) : []),
  ]);
}

/**
 * Whether a product is in the scope. A category stands for itself and
 * everything below it; a brand is compared exactly. With both named, the
 * product must match both.
 */
export function inScope(
  db: Db,
  scope: ProductScope,
  product: ProductRecord,
): boolean {
  if (scope.categoryIds.length > 0) {
    const path = categoryPath(db, product);
    if (!scope.categoryIds.some((id) => path.has(id))) return false;
  }
  if (scope.brands.length > 0) {
    if (!product.brand || !scope.brands.includes(product.brand)) return false;
  }
  return true;
}

/** `scope` as the answers carry it: a deleted category has no name. */
export function scopeView(db: Db, scope: ProductScope): DiscountScope {
  const categories = scope.categoryIds.length > 0;
  const brands = scope.brands.length > 0;
  return {
    kind:
      categories && brands
        ? "categories_and_brands"
        : categories
          ? "categories"
          : brands
            ? "brands"
            : "all",
    categories: scope.categoryIds.map((id) => ({
      id,
      name: db.categories.find((entry) => entry.id === id)?.name ?? null,
    })),
    brands: scope.brands,
  };
}

/** The ids of `categoryIds` that no category has. */
export function unknownCategories(db: Db, categoryIds: string[]): string[] {
  return categoryIds.filter(
    (id) => !db.categories.some((entry) => entry.id === id),
  );
}

/** The brands of the catalogue with their number of products, by name. */
export function brandChoices(db: Db): { name: string; productCount: number }[] {
  const counts = new Map<string, number>();
  for (const product of db.products) {
    if (!product.brand) continue;
    counts.set(product.brand, (counts.get(product.brand) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, productCount]) => ({ name, productCount }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// --- The arithmetic (section 2) ----------------------------------------------------

/** Derived in this order: switched off, before the start, after the end, active. */
export function ruleState(
  record: Pick<AutomaticDiscountRecord, "isActive" | "startsAt" | "endsAt">,
  now: number,
): AutomaticDiscountState {
  if (!record.isActive) return "inactive";
  if (Date.parse(record.startsAt) > now) return "scheduled";
  if (record.endsAt && Date.parse(record.endsAt) <= now) return "expired";
  return "active";
}

type Terms = Pick<
  AutomaticDiscountRecord,
  | "id"
  | "percent"
  | "categoryIds"
  | "brands"
  | "excludedProductIds"
  | "excludedVariantIds"
>;

/** The highest percentage first; of two equal ones the older rule. */
function prepare(rules: Terms[]): Terms[] {
  return [...rules].sort(
    (a, b) => b.percent - a.percent || a.id.localeCompare(b.id),
  );
}

type Reach =
  "applies" | "out_of_scope" | "excluded_product" | "excluded_variant";

function reachOf(
  db: Db,
  rule: Terms,
  product: ProductRecord,
  variantId: string,
): Reach {
  if (!inScope(db, rule, product)) return "out_of_scope";
  if (rule.excludedProductIds.includes(product.id)) return "excluded_product";
  if (rule.excludedVariantIds.includes(variantId)) return "excluded_variant";
  return "applies";
}

/** The rule that counts for a pack size: the first that reaches it. */
function ruleFor(
  db: Db,
  prepared: Terms[],
  product: ProductRecord,
  variantId: string,
): Terms | null {
  return (
    prepared.find(
      (rule) => reachOf(db, rule, product, variantId) === "applies",
    ) ?? null
  );
}

/**
 * What a pack size costs under a rule. The price of the rule counts only
 * when it is lower than what the admin's own prices give: a sale price
 * that is as low stays the price.
 */
function outcomeOf(
  variant: Pick<VariantRecord, "regularPrice" | "salePrice">,
  rule: Terms | null,
): { price: number; discountPercent: number; rule: Terms | null } {
  const manual = manualPriceOf(variant);
  const reduced = rule ? rulePriceOf(variant.regularPrice, rule.percent) : null;
  const byRule = reduced !== null && reduced >= 1 && reduced < manual;
  const price = byRule ? reduced : manual;
  return {
    price,
    discountPercent:
      price < variant.regularPrice
        ? Math.floor(
            ((variant.regularPrice - price) * 100) / variant.regularPrice,
          )
        : 0,
    rule: byRule ? rule : null,
  };
}

/** The lowest price of the 30 days before `now` (§ 11 PAngV), or what the admin set. */
function priorPriceOf(db: Db, variant: VariantRecord, now: number): number {
  const from = now - 30 * DAY;
  const history = db.priceChanges.get(variant.id) ?? [];
  const prices = history
    .filter((entry) => Date.parse(entry.changedAt) >= from)
    .map((entry) => entry.price);
  // The price in force when the 30 days began counts too.
  const before = history.find((entry) => Date.parse(entry.changedAt) < from);
  if (before) prices.push(before.price);
  return Math.min(manualPriceOf(variant), ...prices);
}

/**
 * Works the rules into the prices of the pack sizes (section 3): every
 * pack size carries the rule that gives its price, or none. Running it
 * twice changes nothing the second time. A price that changes is an entry
 * in the price history of the pack size. Answers how many prices changed.
 */
export function syncAutomaticPrices(db: Db, now: number): PriceRun {
  const counting = prepare(
    db.automaticDiscounts.filter((rule) => ruleState(rule, now) === "active"),
  );
  const run: PriceRun = { products: 0, variants: 0 };
  for (const product of db.products) {
    let touched = false;
    for (const variant of product.variants) {
      const before = effectivePriceOf(variant);
      const outcome = outcomeOf(
        variant,
        ruleFor(db, counting, product, variant.id),
      );
      const applied = variant.automaticDiscount ?? null;
      if (outcome.rule) {
        variant.automaticDiscount = {
          ruleId: outcome.rule.id,
          percent: outcome.rule.percent,
          // A reduction that goes on, under another rule or percentage,
          // keeps its beginning and its reference price.
          since: applied?.since ?? iso(now),
          priorPrice: applied?.priorPrice ?? priorPriceOf(db, variant, now),
        };
      } else if (applied) {
        variant.automaticDiscount = null;
      }
      if (before === outcome.price) continue;
      const history = db.priceChanges.get(variant.id) ?? [];
      history.unshift({
        regularPrice: variant.regularPrice,
        salePrice: variant.salePrice,
        price: outcome.price,
        automaticDiscountId: outcome.rule?.id ?? null,
        vatRate: product.vatRate,
        changedBy: null,
        changedAt: iso(now),
      });
      db.priceChanges.set(variant.id, history.slice(0, 200));
      run.variants += 1;
      touched = true;
    }
    if (touched) run.products += 1;
  }
  return run;
}

// --- Views --------------------------------------------------------------------------

/** The products and pack sizes a rule gives the price of at this moment. */
function appliedOf(db: Db, ruleId: string): PriceRun {
  const applied: PriceRun = { products: 0, variants: 0 };
  for (const product of db.products) {
    const count = product.variants.filter(
      (variant) => variant.automaticDiscount?.ruleId === ruleId,
    ).length;
    if (count === 0) continue;
    applied.products += 1;
    applied.variants += count;
  }
  return applied;
}

export function automaticDiscountView(
  db: Db,
  record: AutomaticDiscountRecord,
  now: number,
): AutomaticDiscount {
  const admin = db.admins.find((entry) => entry.id === record.createdBy);
  return {
    id: record.id,
    name: record.name,
    percent: record.percent,
    scope: scopeView(db, record),
    exclusions: {
      products: record.excludedProductIds.map((id) => {
        const product = db.products.find((entry) => entry.id === id);
        return {
          id,
          name: product?.name ?? null,
          brand: product?.brand ?? null,
        };
      }),
      variants: record.excludedVariantIds.map((id) => {
        const product = db.products.find((entry) =>
          entry.variants.some((variant) => variant.id === id),
        );
        const variant = product?.variants.find((entry) => entry.id === id);
        return {
          id,
          productId: product?.id ?? null,
          name: product?.name ?? null,
          sku: variant?.sku ?? null,
          packSize: variant?.packSize ?? null,
        };
      }),
    },
    startsAt: record.startsAt,
    endsAt: record.endsAt,
    isActive: record.isActive,
    state: ruleState(record, now),
    applied: appliedOf(db, record.id),
    createdBy: admin ? { id: admin.id, name: admin.name } : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function invalid(message: string, field: string, ids?: string[]) {
  return fail(400, "AUTOMATIC_DISCOUNT_INVALID", message, {
    field,
    ...(ids ? { ids } : {}),
  });
}

function ruleById(db: Db, id: string): AutomaticDiscountRecord {
  const found = db.automaticDiscounts.find((entry) => entry.id === id);
  if (!found) {
    throw fail(
      404,
      "AUTOMATIC_DISCOUNT_NOT_FOUND",
      "Automatic discount not found.",
    );
  }
  return found;
}

interface TermsInput {
  percent: number;
  categoryIds?: string[] | null;
  brands?: string[] | null;
  excludedProductIds?: string[] | null;
  excludedVariantIds?: string[] | null;
}

/**
 * What a rule is for and leaves out, checked. A list the request does not
 * name stays as `current` has it; one it names is checked against the
 * catalogue.
 */
function termsOf(
  db: Db,
  input: Partial<TermsInput>,
  current?: AutomaticDiscountRecord,
): Omit<Terms, "id" | "percent"> {
  const kept = (
    sent: string[] | null | undefined,
    stored: string[] | undefined,
    fresh: string[],
  ): string[] => (sent === undefined && stored !== undefined ? stored : fresh);
  const categoryIds = kept(
    input.categoryIds,
    current?.categoryIds,
    cleanIds(input.categoryIds),
  );
  const brands = kept(input.brands, current?.brands, cleanBrands(input.brands));
  const excludedProductIds = kept(
    input.excludedProductIds,
    current?.excludedProductIds,
    cleanIds(input.excludedProductIds),
  );
  const excludedVariantIds = kept(
    input.excludedVariantIds,
    current?.excludedVariantIds,
    cleanIds(input.excludedVariantIds),
  );
  if (categoryIds.length + brands.length === 0) {
    throw invalid("A rule names at least one category or one brand.", "scope");
  }
  if (input.categoryIds !== undefined || !current) {
    const unknown = unknownCategories(db, categoryIds);
    if (unknown.length > 0) {
      throw invalid(
        "A category of the rule does not exist.",
        "categoryIds",
        unknown,
      );
    }
  }
  if (input.excludedProductIds !== undefined || !current) {
    const unknown = excludedProductIds.filter(
      (id) => !db.products.some((entry) => entry.id === id),
    );
    if (unknown.length > 0) {
      throw invalid(
        "An excluded product does not exist.",
        "excludedProductIds",
        unknown,
      );
    }
  }
  if (input.excludedVariantIds !== undefined || !current) {
    const known = new Set(
      db.products.flatMap((product) =>
        product.variants.map((variant) => variant.id),
      ),
    );
    const unknown = excludedVariantIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw invalid(
        "An excluded pack size does not exist.",
        "excludedVariantIds",
        unknown,
      );
    }
  }
  return { categoryIds, brands, excludedProductIds, excludedVariantIds };
}

function assertPeriod(startsAt: string, endsAt: string | null): void {
  if (endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    throw invalid("endsAt must be after startsAt.", "endsAt");
  }
}

// --- The preview -------------------------------------------------------------------

const OUTCOMES: readonly PreviewOutcome[] = [
  "discounted",
  "excluded_product",
  "excluded_variant",
  "sale_price_lower",
  "other_rule",
];

/**
 * What a rule does to the prices, saved or not: every product in its scope
 * with its pack sizes. The other rules that count at the moment are part
 * of the picture: a pack size goes to the rule that takes the most off.
 */
function previewOf(
  db: Db,
  input: TermsInput & { ruleId?: string },
  query: URLSearchParams,
  now: number,
): AutomaticDiscountPreview {
  const only = enumParam(query, "outcome", OUTCOMES);
  const { page, limit } = pageQuery(query, 24);
  // An unsaved rule is the youngest: of two with the same percentage the
  // older one keeps the pack size.
  const draft: Terms = {
    id: input.ruleId ?? newId(now),
    percent: input.percent,
    ...termsOf(db, input),
  };
  const all = prepare([
    ...db.automaticDiscounts.filter(
      (rule) => ruleState(rule, now) === "active" && rule.id !== draft.id,
    ),
    draft,
  ]);
  const summary = {
    products: 0,
    variants: 0,
    discounted: 0,
    excluded: 0,
    salePriceLower: 0,
    otherRule: 0,
  };
  const items: PreviewProduct[] = [];
  const products = db.products
    .filter((product) => inScope(db, draft, product))
    .sort((a, b) => a.name.en.localeCompare(b.name.en, "en"));
  for (const product of products) {
    const variants = sortedVariants(product).map((variant) => {
      const reach = reachOf(db, draft, product, variant.id);
      const result = outcomeOf(variant, ruleFor(db, all, product, variant.id));
      const outcome: PreviewOutcome =
        reach === "excluded_product" || reach === "excluded_variant"
          ? reach
          : result.rule?.id === draft.id
            ? "discounted"
            : result.rule
              ? "other_rule"
              : "sale_price_lower";
      return {
        id: variant.id,
        sku: variant.sku,
        packSize: variant.packSize,
        isEnabled: variant.isEnabled,
        regularPrice: variant.regularPrice,
        salePrice: variant.salePrice,
        currentPrice: effectivePriceOf(variant),
        price: result.price,
        discountPercent: result.discountPercent,
        outcome,
        otherRuleId:
          outcome === "other_rule" ? (result.rule?.id ?? null) : null,
      };
    });
    summary.products += 1;
    for (const variant of variants) {
      summary.variants += 1;
      if (variant.outcome === "discounted") summary.discounted += 1;
      else if (variant.outcome === "other_rule") summary.otherRule += 1;
      else if (variant.outcome === "sale_price_lower") {
        summary.salePriceLower += 1;
      } else summary.excluded += 1;
    }
    if (only && !variants.some((variant) => variant.outcome === only)) continue;
    items.push({
      id: product.id,
      name: product.name,
      brand: product.brand ?? null,
      category: {
        id: product.categoryId,
        name:
          db.categories.find((entry) => entry.id === product.categoryId)
            ?.name ?? null,
      },
      status: product.status,
      variants,
    });
  }
  return {
    summary,
    items: items.slice((page - 1) * limit, page * limit),
    page,
    limit,
    total: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / limit)),
  };
}

// --- Routes ------------------------------------------------------------------------

const zInstant = z.iso.datetime({ offset: true });

const terms = {
  percent: z.number().int().min(1).max(95),
  categoryIds: z.array(zId).max(MAX_SCOPE_ENTRIES).nullish(),
  brands: z.array(z.string().max(80)).max(MAX_SCOPE_ENTRIES).nullish(),
  excludedProductIds: z.array(zId).max(MAX_EXCLUSIONS).nullish(),
  excludedVariantIds: z.array(zId).max(MAX_EXCLUSIONS).nullish(),
};

const zCreate = z.strictObject({
  ...terms,
  name: z.string().trim().min(1).max(120),
  startsAt: zInstant.nullish(),
  endsAt: zInstant.nullish(),
  isActive: z.boolean().optional(),
});

const zPatch = zCreate.partial();

const zPreview = z.strictObject({ ...terms, ruleId: zId.optional() });

const utc = (value: string) => new Date(value).toISOString();

export function registerAutomaticDiscounts(router: Router): void {
  const base = "/v1/admin/automatic-discounts";
  const STATES: readonly AutomaticDiscountState[] = [
    "active",
    "inactive",
    "scheduled",
    "expired",
  ];

  router.get(base, { permission: "discounts.read" }, (ctx) => {
    const q = searchParam(ctx.query)?.toLowerCase();
    const status = enumParam(ctx.query, "status", STATES);
    const { page, limit } = pageQuery(ctx.query, 24);
    const rows = [...ctx.db.automaticDiscounts]
      .sort((a, b) => (a.id < b.id ? 1 : -1))
      .filter(
        (entry) =>
          (!q || entry.name.toLowerCase().includes(q)) &&
          (!status || ruleState(entry, ctx.now) === status),
      );
    return json({
      items: rows
        .slice((page - 1) * limit, page * limit)
        .map((entry) => automaticDiscountView(ctx.db, entry, ctx.now)),
      page,
      limit,
      total: rows.length,
      totalPages: Math.max(1, Math.ceil(rows.length / limit)),
    });
  });

  router.get(`${base}/brands`, { permission: "discounts.read" }, (ctx) =>
    json({ items: brandChoices(ctx.db) }),
  );

  router.post(
    `${base}/preview`,
    { permission: "discounts.read" },
    async (ctx) => {
      const input = await ctx.body(zPreview);
      return json(previewOf(ctx.db, input, ctx.query, ctx.now));
    },
  );

  router.post(base, { permission: "discounts.manage" }, async (ctx) => {
    const input = await ctx.body(zCreate);
    const scope = termsOf(ctx.db, input);
    const startsAt = input.startsAt ? utc(input.startsAt) : iso(ctx.now);
    const endsAt = input.endsAt ? utc(input.endsAt) : null;
    assertPeriod(startsAt, endsAt);
    const record: AutomaticDiscountRecord = {
      id: newId(ctx.now),
      name: input.name,
      percent: input.percent,
      ...scope,
      startsAt,
      endsAt,
      isActive: input.isActive ?? true,
      createdBy: ctx.admin.id,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    ctx.db.automaticDiscounts.push(record);
    const prices = syncAutomaticPrices(ctx.db, ctx.now);
    return json(
      {
        automaticDiscount: automaticDiscountView(ctx.db, record, ctx.now),
        prices,
      },
      201,
    );
  });

  router.get(`${base}/:id`, { permission: "discounts.read" }, (ctx) =>
    json({
      automaticDiscount: automaticDiscountView(
        ctx.db,
        ruleById(ctx.db, ctx.params.id ?? ""),
        ctx.now,
      ),
    }),
  );

  router.get(`${base}/:id/preview`, { permission: "discounts.read" }, (ctx) => {
    const record = ruleById(ctx.db, ctx.params.id ?? "");
    return json(
      previewOf(
        ctx.db,
        {
          ruleId: record.id,
          percent: record.percent,
          categoryIds: record.categoryIds,
          brands: record.brands,
          excludedProductIds: record.excludedProductIds,
          excludedVariantIds: record.excludedVariantIds,
        },
        ctx.query,
        ctx.now,
      ),
    );
  });

  router.patch(
    `${base}/:id`,
    { permission: "discounts.manage" },
    async (ctx) => {
      const input = await ctx.body(zPatch);
      const record = ruleById(ctx.db, ctx.params.id ?? "");
      const scope = termsOf(ctx.db, input, record);
      // A start that is left out, or `null`, stays; `endsAt: null` removes the end.
      const startsAt = input.startsAt ? utc(input.startsAt) : record.startsAt;
      const endsAt =
        input.endsAt === undefined
          ? record.endsAt
          : input.endsAt === null
            ? null
            : utc(input.endsAt);
      assertPeriod(startsAt, endsAt);
      Object.assign(record, scope, { startsAt, endsAt });
      if (input.name !== undefined) record.name = input.name;
      if (input.percent !== undefined) record.percent = input.percent;
      if (input.isActive !== undefined) record.isActive = input.isActive;
      record.updatedAt = iso(ctx.now);
      const prices = syncAutomaticPrices(ctx.db, ctx.now);
      return json({
        automaticDiscount: automaticDiscountView(ctx.db, record, ctx.now),
        prices,
      });
    },
  );

  router.delete(`${base}/:id`, { permission: "discounts.manage" }, (ctx) => {
    const record = ruleById(ctx.db, ctx.params.id ?? "");
    ctx.db.automaticDiscounts = ctx.db.automaticDiscounts.filter(
      (entry) => entry !== record,
    );
    syncAutomaticPrices(ctx.db, ctx.now);
    return noContent();
  });
}

// --- Demo data -------------------------------------------------------------------

/**
 * The rules of the demo, one in each state. The one that runs is for the
 * tea of one brand; the prices of the demo follow it before the first
 * request.
 */
export function seedAutomaticDiscounts(
  db: Db,
  now: number,
  admin: AdminRecord,
): void {
  const category = (name: string) =>
    db.categories.find((entry) => entry.name.en === name)?.id;
  let at = now - 40 * DAY;
  const make = (
    name: string,
    input: Partial<AutomaticDiscountRecord> &
      Pick<AutomaticDiscountRecord, "percent">,
  ): void => {
    at += 4 * DAY;
    db.automaticDiscounts.push({
      id: newId(at),
      name,
      categoryIds: [],
      brands: [],
      excludedProductIds: [],
      excludedVariantIds: [],
      startsAt: iso(at),
      endsAt: null,
      isActive: true,
      createdBy: admin.id,
      createdAt: iso(at),
      updatedAt: iso(at),
      ...input,
    });
  };
  const mangoes = category("Mangoes");
  make("Mango season", {
    percent: 5,
    categoryIds: mangoes ? [mangoes] : [],
    brands: mangoes ? [] : ["A-1"],
    endsAt: iso(now - 20 * DAY),
  });
  make("MDH spices", { percent: 20, brands: ["MDH"], isActive: false });
  // The leaf tea shows every outcome: its small pack gets the discount,
  // the middle one is left out, the large one keeps its lower sale price.
  const tea = db.products.find((entry) => entry.name.en === "Premium Leaf Tea");
  const middle = tea?.variants.find(
    (variant) => variant.packSize.label === "500 g",
  );
  make("Wagh Bakri tea week", {
    percent: 10,
    brands: ["Wagh Bakri"],
    excludedVariantIds: middle ? [middle.id] : [],
    endsAt: iso(now + 10 * DAY),
  });
  const sweets = category("Sweets");
  make("Diwali sweets", {
    percent: 15,
    categoryIds: sweets ? [sweets] : [],
    brands: ["Haldiram's"],
    startsAt: iso(now + 10 * DAY),
    endsAt: iso(now + 20 * DAY),
  });
  syncAutomaticPrices(db, now);
}
