// Section 34: box-based shipping. The weights of the pack sizes and the
// calculator; the rules themselves are a group of the shop settings
// (`PUT /settings/shipping`, modules/shop.ts).

import { z } from "zod";
import type {
  ShippingWeightRow,
  ShippingWeightSummary,
  WeightSort,
  WeightState,
} from "../../src/lib/api/types/index.ts";
import type { Db, ProductRecord, VariantRecord } from "../db.ts";
import { sortedVariants } from "../domain.ts";
import {
  enumParam,
  fail,
  json,
  page,
  validationFailed,
  zCents,
  zId,
} from "../http.ts";
import type { Router } from "../router.ts";
import {
  MAX_SHIPPING_WEIGHT,
  boxLimitsOf,
  estimatedWeightOf,
  orderShippingOf,
  packWeightOf,
  shippingOf,
  shippingSettingsFrom,
  zShippingRules,
} from "../shipping.ts";
import { matchesSearch } from "./catalog.ts";

const WEIGHT_STATES = [
  "all",
  "missing",
  "recorded",
  "overweight",
  "separate",
] as const;
const WEIGHT_SORTS = ["name", "sku", "weight_desc", "weight_asc"] as const;

const IN_STATE: Record<WeightState, (row: ShippingWeightRow) => boolean> = {
  all: () => true,
  missing: (row) => row.source === "estimated",
  recorded: (row) => row.source === "recorded",
  overweight: (row) => row.overweight,
  separate: (row) => row.shipsSeparately,
};

const BY: Record<
  WeightSort,
  (a: ShippingWeightRow, b: ShippingWeightRow) => number
> = {
  // The rows are read in this order already.
  name: () => 0,
  sku: (a, b) => a.sku.localeCompare(b.sku),
  weight_desc: (a, b) => b.weight - a.weight,
  weight_asc: (a, b) => a.weight - b.weight,
};

function weightRow(
  db: Db,
  product: ProductRecord,
  variant: VariantRecord,
): ShippingWeightRow {
  const rules = db.settings.shipping;
  const weight = packWeightOf(variant, rules.estimate);
  return {
    productId: product.id,
    variantId: variant.id,
    sku: variant.sku,
    name: {
      en: product.name.en,
      ...(product.name.de ? { de: product.name.de } : {}),
    },
    brand: product.brand ?? null,
    status: product.status,
    isEnabled: variant.isEnabled,
    packSize: { value: variant.packSize.value, unit: variant.packSize.unit },
    shippingWeight: variant.shippingWeight ?? null,
    estimatedWeight: estimatedWeightOf(variant.packSize, rules.estimate),
    weight: weight.weight,
    source: weight.estimated ? "estimated" : "recorded",
    shipsSeparately: variant.shipsSeparately ?? false,
    overweight: weight.weight > rules.maxBoxWeight,
  };
}

const weightsBody = z.strictObject({
  items: z
    .array(
      z.strictObject({
        variantId: zId,
        shippingWeight: z
          .number()
          .int()
          .min(1)
          .max(MAX_SHIPPING_WEIGHT)
          .nullish(),
        shipsSeparately: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(500)
    .refine(
      (items) =>
        new Set(items.map((item) => item.variantId)).size === items.length,
      { message: "All items's elements must be unique" },
    ),
});

const previewBody = z.strictObject({
  orderValue: zCents(0),
  packs: z
    .array(
      z.strictObject({
        weight: z.number().int().min(1).max(MAX_SHIPPING_WEIGHT),
        quantity: z.number().int().min(1).max(10_000),
        separate: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(100),
  freeByCode: z.boolean().optional(),
  rules: zShippingRules.optional(),
});

export function registerShipping(router: Router): void {
  const base = "/v1/admin/shipping";

  router.get(`${base}/weights`, { permission: "catalog.read" }, (ctx) => {
    const state = enumParam(ctx.query, "state", WEIGHT_STATES) ?? "all";
    const status = enumParam(ctx.query, "status", [
      "draft",
      "active",
      "archived",
    ] as const);
    const sort = enumParam(ctx.query, "sort", WEIGHT_SORTS) ?? "name";
    const q = ctx.query.get("q")?.trim();
    if (q !== undefined && q !== "" && (q.length < 2 || q.length > 80)) {
      throw validationFailed([
        { field: "q", problems: ["q must be 2 to 80 characters long"] },
      ]);
    }
    const brands = ctx.query
      .getAll("brand")
      .map((brand) => brand.trim())
      .filter(Boolean);
    const rules = ctx.db.settings.shipping;

    // One row per pack size, by product name and then by pack size.
    const rows = ctx.db.products
      .filter(
        (product) =>
          (!status || product.status === status) &&
          (brands.length === 0 ||
            (product.brand !== null && brands.includes(product.brand))) &&
          (!q || matchesSearch(product, q)),
      )
      .sort(
        (a, b) => a.name.en.localeCompare(b.name.en) || (a.id < b.id ? -1 : 1),
      )
      .flatMap((product) =>
        sortedVariants(product).map((variant) =>
          weightRow(ctx.db, product, variant),
        ),
      );
    // The counts cover every pack size under `status`, `q` and `brand`,
    // whatever `state` says.
    const summary: ShippingWeightSummary = {
      total: rows.length,
      recorded: rows.filter(IN_STATE.recorded).length,
      estimated: rows.filter(IN_STATE.missing).length,
      overweight: rows.filter(IN_STATE.overweight).length,
      separate: rows.filter(IN_STATE.separate).length,
    };
    const wanted = rows.filter(IN_STATE[state]).sort(BY[sort]);
    return json({
      ...page(wanted, ctx.query),
      summary,
      box: boxLimitsOf(rules),
      estimate: rules.estimate,
    });
  });

  router.put(
    `${base}/weights`,
    { permission: "catalog.manage" },
    async (ctx) => {
      const input = await ctx.body(weightsBody);
      const empty = input.items.filter(
        (item) =>
          item.shippingWeight === undefined &&
          item.shipsSeparately === undefined,
      );
      if (empty.length > 0) {
        throw fail(
          400,
          "VALIDATION_FAILED",
          "Every entry needs shippingWeight, shipsSeparately or both.",
          { variantIds: empty.map((item) => item.variantId) },
        );
      }
      const byId = new Map<string, VariantRecord>();
      for (const product of ctx.db.products) {
        for (const variant of product.variants) byId.set(variant.id, variant);
      }
      // All of them, or none: an id that does not exist stops the request.
      const unknown = input.items
        .map((item) => item.variantId)
        .filter((id) => !byId.has(id));
      if (unknown.length > 0) {
        throw fail(
          404,
          "PRODUCT_VARIANT_NOT_FOUND",
          "Some pack sizes do not exist. Nothing was changed.",
          { variantIds: unknown },
        );
      }
      for (const item of input.items) {
        const variant = byId.get(item.variantId)!;
        // The date of the last change of the product does not move.
        if (item.shippingWeight !== undefined) {
          variant.shippingWeight = item.shippingWeight;
        }
        if (item.shipsSeparately !== undefined) {
          variant.shipsSeparately = item.shipsSeparately;
        }
      }
      return json({ updated: input.items.length });
    },
  );

  router.post(
    `${base}/preview`,
    { permission: "settings.read" },
    async (ctx) => {
      const input = await ctx.body(previewBody);
      const current = ctx.db.settings.shipping;
      const rules = input.rules
        ? shippingSettingsFrom(input.rules, current)
        : current;
      return json({
        rules,
        shipping: shippingOf(
          {
            lines: input.packs.map((pack) => ({
              quantity: pack.quantity,
              unitWeight: pack.weight,
              separate: pack.separate ?? false,
            })),
            orderValue: input.orderValue,
            freeByCode: input.freeByCode ?? false,
          },
          rules,
        ),
      });
    },
  );
}

// --- Demo data -------------------------------------------------------------------

/** What the scales said for a few pack sizes of the demo, in grams, by product and pack. */
const DEMO_WEIGHTS: Record<string, Record<string, number>> = {
  "Basmati Rice": { "1 kg": 1040, "5 kg": 5100, "10 kg": 10150 },
  "Chakki Atta": { "5 kg": 5080, "10 kg": 10120 },
  "Pure Cow Ghee": { "500 ml": 780, "1 l": 1480 },
  "Kesar Mango Box": { "3 kg": 3400 },
};

/** A box of mangoes is shipped as it is: every one a parcel of its own. */
const DEMO_SEPARATE = "Kesar Mango Box";

/**
 * The demo of box-based shipping (34): a few pack sizes that were weighed,
 * so that the list shows both kinds, and one order that was placed while
 * delivery was priced by the box. The rules themselves stay off, as on a
 * shop that never saved them. Nothing here draws a random number: the
 * rest of the demo stays exactly as it was.
 */
export function seedShipping(db: Db): void {
  const variants = new Map<string, VariantRecord>();
  for (const product of db.products) {
    const weights = DEMO_WEIGHTS[product.name.en];
    for (const variant of product.variants) {
      variants.set(variant.id, variant);
      const grams = weights?.[variant.packSize.label];
      if (grams !== undefined) variant.shippingWeight = grams;
      if (product.name.en === DEMO_SEPARATE) variant.shipsSeparately = true;
    }
  }

  // The first order waiting to be packed that needs two boxes or more, and
  // whose bill fits: the fee it was charged is the fee of its boxes.
  const rules = { ...db.settings.shipping, enabled: true };
  for (const order of db.orders) {
    if (order.status !== "confirmed" && order.status !== "processing") continue;
    if (order.discount || order.rewards) continue;
    const lines = order.items.map((item) => {
      const variant = variants.get(item.variantId);
      const weight = packWeightOf(
        { shippingWeight: variant?.shippingWeight, packSize: item.packSize },
        rules.estimate,
      );
      return {
        item,
        quantity: item.quantity,
        unitWeight: weight.weight,
        estimated: weight.estimated,
        separate: variant?.shipsSeparately ?? false,
      };
    });
    const quote = shippingOf(
      {
        lines,
        orderValue:
          order.totals.subtotal - order.totals.discount - order.totals.rewards,
      },
      rules,
    );
    if (quote.requiredBoxes < 2 || quote.fee !== order.totals.deliveryFee) {
      continue;
    }
    order.shipping = orderShippingOf(quote, rules);
    for (const line of lines) {
      line.item.unitWeight = line.unitWeight;
      line.item.weightEstimated = line.estimated;
    }
    return;
  }
}
