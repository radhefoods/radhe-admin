// Section 34: box-based shipping. The calculator; the rules themselves are
// a group of the shop settings (`PUT /settings/shipping`, modules/shop.ts).
// The list and the bulk update of `/shipping/weights` are gone since
// 2026-12-08 (`404`, like any route the API does not have): one pack weighs
// what its pack size says.

import { z } from "zod";
import type { ShippingSettings } from "../../src/lib/api/types/index.ts";
import type { Db, OrderRecord, VariantRecord } from "../db.ts";
import { json, zCents } from "../http.ts";
import type { Router } from "../router.ts";
import {
  MAX_SHIPPING_WEIGHT,
  orderShippingOf,
  packWeightOf,
  shippingOf,
  shippingSettingsFrom,
  zShippingRules,
} from "../shipping.ts";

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

/** A box of mangoes is shipped as it is: every one a parcel of its own. */
const DEMO_SEPARATE = "Kesar Mango Box";

/**
 * The rules of a shop before 2026-12-08, for the one order of the demo that
 * was placed then: the box itself weighed 500 g, and a pack size without a
 * shipping weight on record counted with 5 % for its packaging.
 */
const RULES_BEFORE = { boxTareWeight: 500, packagingPercent: 5 } as const;

type SeedLine = {
  item: OrderRecord["items"][number];
  quantity: number;
  unitWeight: number;
  estimated: boolean;
  separate: boolean;
};

/** Writes the record of a delivery by the box onto an order, if its bill fits. */
function recordShipping(
  order: OrderRecord,
  lines: SeedLine[],
  rules: ShippingSettings,
  minBoxes: number,
): boolean {
  const quote = shippingOf(
    {
      lines,
      orderValue:
        order.totals.subtotal - order.totals.discount - order.totals.rewards,
    },
    rules,
  );
  if (
    quote.requiredBoxes < minBoxes ||
    quote.fee !== order.totals.deliveryFee
  ) {
    return false;
  }
  order.shipping = orderShippingOf(quote, rules);
  for (const line of lines) {
    line.item.unitWeight = line.unitWeight;
    line.item.weightEstimated = line.estimated;
  }
  return true;
}

/**
 * The demo of box-based shipping (34): one pack size that travels alone,
 * and two orders that were placed while delivery was priced by the box.
 * The first is of today: every pack weighs what its pack size says. The
 * second is from before 2026-12-08 and keeps what it was placed with: the
 * weight of the boxes themselves, and packs whose weight was estimated.
 * The rules themselves stay off, as on a shop that never saved them.
 * Nothing here draws a random number: the rest of the demo stays exactly
 * as it was.
 */
export function seedShipping(db: Db): void {
  const variants = new Map<string, VariantRecord>();
  for (const product of db.products) {
    for (const variant of product.variants) {
      variants.set(variant.id, variant);
      if (product.name.en === DEMO_SEPARATE) variant.shipsSeparately = true;
    }
  }

  const rules: ShippingSettings = { ...db.settings.shipping, enabled: true };
  const before: ShippingSettings = {
    ...rules,
    boxTareWeight: RULES_BEFORE.boxTareWeight,
    estimate: {
      packagingPercent: RULES_BEFORE.packagingPercent,
      defaultWeight: rules.estimate.defaultWeight,
    },
  };
  let today = false;
  let old = false;
  for (const order of db.orders) {
    if (today && old) return;
    if (order.status !== "confirmed" && order.status !== "processing") continue;
    if (order.discount || order.rewards) continue;
    const separate = (variantId: string) =>
      variants.get(variantId)?.shipsSeparately ?? false;

    // The first order waiting to be packed that needs two boxes or more,
    // and whose bill fits: the fee it was charged is the fee of its boxes.
    if (!today) {
      const lines = order.items.map((item) => {
        const weight = packWeightOf(item.packSize, rules.estimate);
        return {
          item,
          quantity: item.quantity,
          unitWeight: weight.weight,
          estimated: weight.estimated,
          separate: separate(item.variantId),
        };
      });
      if (recordShipping(order, lines, rules, 2)) {
        today = true;
        continue;
      }
    }
    // The next one whose bill fits the rules of before: no pack size had a
    // shipping weight on record then, so every weight was estimated from
    // the pack size with the allowance for its packaging.
    if (!old) {
      const lines = order.items.map((item) => {
        const stated = packWeightOf(item.packSize, rules.estimate);
        return {
          item,
          quantity: item.quantity,
          unitWeight: stated.estimated
            ? stated.weight
            : Math.ceil(
                (stated.weight * (100 + RULES_BEFORE.packagingPercent)) / 100,
              ),
          estimated: true,
          separate: separate(item.variantId),
        };
      });
      if (recordShipping(order, lines, before, 1)) old = true;
    }
  }
}
