// Section 31: the price rule of the shop and the pricing of a product
// (docs/reference/backend/supplier-import.md). The upload of the supplier's
// file, the review list and the supplier price changes are in
// `supply-import.ts`.

import { z } from "zod";
import type {
  ProductPricing,
  VariantPricing,
} from "../../src/lib/api/types/index.ts";
import type { Db, ProductRecord } from "../db.ts";
import { sortedVariants } from "../domain.ts";
import { fail, json } from "../http.ts";
import {
  MAX_RULE_PERCENT,
  priceFromCost,
  profitOf,
  ruleOf,
} from "../pricing.ts";
import type { Router } from "../router.ts";
import { repriceProducts } from "./catalog.ts";

const twoDecimals = (value: number) =>
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-9;
/** A share of the result: below 100. */
const percent = z.number().min(0).max(MAX_RULE_PERCENT).refine(twoDecimals, {
  message: "must have at most 2 decimal places",
});

/**
 * `safetyUnits` and `pricing` every time; `brands` and `publishCheck` left
 * out stay as they are. The fields of before (`markupPercent`,
 * `extraPercent`, `extraAmount`) are unknown keys and refused.
 */
const settingsBody = z.strictObject({
  safetyUnits: z.number().int().min(0).max(1000),
  pricing: z.strictObject({
    fulfilmentPercent: percent,
    marginPercent: percent,
  }),
  brands: z
    .array(
      z.strictObject({
        prefix: z.string().trim().min(1).max(60),
        // An empty name says "not a brand". The mock drops empty strings
        // from every body (0.2), so a name that is not there is that.
        name: z.string().trim().max(80).default(""),
      }),
    )
    .max(2000)
    .optional(),
  publishCheck: z.boolean().optional(),
});

/** A prefix as the import compares it: case and punctuation do not matter. */
const prefixKey = (prefix: string) =>
  prefix
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** How the price of each pack size of a product comes about. */
export function pricingOf(db: Db, product: ProductRecord): ProductPricing {
  const { rule, sources } = ruleOf(db, product);
  const variants: VariantPricing[] = sortedVariants(product).map((variant) => {
    // The line of the supplier's file the pack size follows, if any (51).
    const line = db.supplierItems.find(
      (item) => item.state === "linked" && item.variantId === variant.id,
    );
    const cost = variant.cost && variant.cost > 0 ? variant.cost : null;
    const price = variant.salePrice ?? variant.regularPrice;
    // Its own values, and those of the product where it has none.
    const own = ruleOf(db, product, variant);
    // The rate of the supplier, or that of the product where none is on record.
    const supplierVatRate = variant.costVatRate ?? product.vatRate;
    return {
      variantId: variant.id,
      sku: variant.sku,
      packSize: {
        value: variant.packSize.value,
        unit: variant.packSize.unit,
      },
      priceMode: variant.priceMode,
      cost,
      costVatRate: variant.costVatRate ?? null,
      rule: own.rule,
      sources: own.sources,
      override: variant.priceRule,
      // What the rule of the pack size gives, whatever the price mode.
      calculated:
        cost === null
          ? null
          : priceFromCost(cost, own.rule, product.vatRate, supplierVatRate),
      regularPrice: variant.regularPrice,
      salePrice: variant.salePrice,
      price,
      profit:
        cost === null
          ? null
          : profitOf(price, product.vatRate, cost, own.rule, supplierVatRate),
      stock: variant.stock.quantity,
      supplier: line
        ? {
            itemId: line.id,
            supplierSku: line.supplierSku,
            name: line.name,
            quantity: line.quantity,
            cost: line.cost,
            vatRate: line.vatRate,
            hints: line.hints,
            lastSeenAt: line.lastSeenAt,
            missingSince: line.missingSince,
          }
        : null,
    };
  });
  return {
    productId: product.id,
    vatRate: product.vatRate,
    vatPercent: product.vatRate / 100,
    rule,
    sources,
    override: product.pricing,
    variants,
  };
}

export function registerSupply(router: Router): void {
  const base = "/v1/admin/supply";

  router.get(`${base}/settings`, { permission: "catalog.read" }, (ctx) =>
    json({ settings: ctx.db.supplySettings }),
  );

  router.put(
    `${base}/settings`,
    { permission: "catalog.manage" },
    async (ctx) => {
      const input = await ctx.body(settingsBody);
      const current = ctx.db.supplySettings;
      // Two rows for one prefix are one row: the last one wins.
      const brands = input.brands
        ? [
            ...new Map(
              input.brands.map((row) => [prefixKey(row.prefix), row]),
            ).values(),
          ]
        : current.brands;
      ctx.db.supplySettings = {
        safetyUnits: input.safetyUnits,
        pricing: input.pricing,
        brands,
        publishCheck: input.publishCheck ?? current.publishCheck,
      };
      // The calculated prices are calculated again only when the rule
      // itself changed (51): another buffer or other brands change no price.
      const ruleChanged =
        input.pricing.fulfilmentPercent !== current.pricing.fulfilmentPercent ||
        input.pricing.marginPercent !== current.pricing.marginPercent;
      const repriced = ruleChanged
        ? repriceProducts(ctx.db, ctx.db.products, ctx.admin.id, ctx.now)
        : 0;
      return json({ settings: ctx.db.supplySettings, repriced });
    },
  );

  router.get(
    `${base}/products/:id/pricing`,
    { permission: "catalog.read" },
    (ctx) => {
      const product = ctx.db.products.find(
        (entry) => entry.id === ctx.params.id,
      );
      if (!product) {
        throw fail(404, "PRODUCT_NOT_FOUND", "The product was not found.");
      }
      return json(pricingOf(ctx.db, product));
    },
  );
}
