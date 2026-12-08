import type { DiscountCode, DiscountType } from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { plural } from "@/lib/format/names";

// What the panel says about a discount code (26): its kind and size, its
// uses, its period. The state itself comes from the API.

export const DISCOUNT_TYPE_LABEL: Record<DiscountType, string> = {
  percent: "Percentage",
  fixed: "Fixed amount",
  free_delivery: "Free delivery",
};

/**
 * What stands under the size of a code in a list: its kind. A free-delivery
 * code (34) has no size, so the line says what it leaves alone.
 */
export const DISCOUNT_KIND_NOTE: Record<DiscountType, string> = {
  percent: "Percentage",
  fixed: "Fixed amount",
  free_delivery: "Nothing off the goods",
};

/** "10 %", "€5.00" or "Free delivery". */
export function valueText(code: Pick<DiscountCode, "type" | "value">): string {
  if (code.type === "free_delivery") return DISCOUNT_TYPE_LABEL.free_delivery;
  return code.type === "percent" ? `${code.value} %` : formatMoney(code.value);
}

/**
 * "12 of 100 · 1 at checkout", "12 · unlimited". The first number is the
 * orders paid with the code; "at checkout" are the uses held right now by
 * orders at the payment page, which are no redemption and are released by
 * themselves when the payment does not come.
 */
export function usesText(
  code: Pick<DiscountCode, "usedCount" | "maxUses" | "reservedCount">,
): string {
  const used =
    code.maxUses === null
      ? `${code.usedCount} · unlimited`
      : `${code.usedCount} of ${code.maxUses}`;
  return code.reservedCount > 0
    ? `${used} · ${code.reservedCount} at checkout`
    : used;
}

/** "Until 15 Nov 2026, 00:00", "From 18 Nov 2026, 00:00 until …", "Always". */
export function periodText(
  code: Pick<DiscountCode, "startsAt" | "expiresAt">,
  format: (value: string) => string,
): string {
  const { startsAt, expiresAt } = code;
  if (startsAt && expiresAt) {
    return `From ${format(startsAt)} until ${format(expiresAt)}`;
  }
  if (startsAt) return `From ${format(startsAt)}`;
  if (expiresAt) return `Until ${format(expiresAt)}`;
  return "Always";
}

/**
 * An order paid with the code, or one holds a use at the payment page: its
 * text stays, and it cannot be deleted (`usedCount + reservedCount` is 0
 * for a code that can).
 */
export function inUse(
  code: Pick<DiscountCode, "usedCount" | "reservedCount">,
): boolean {
  return code.usedCount + code.reservedCount > 0;
}

/** "3 orders and 1 pending" for the sentence that explains why a code stays. */
export function inUseText(
  code: Pick<DiscountCode, "usedCount" | "reservedCount">,
): string {
  const parts: string[] = [];
  if (code.usedCount > 0) parts.push(plural(code.usedCount, "paid order"));
  if (code.reservedCount > 0) {
    parts.push(`${plural(code.reservedCount, "order")} waiting for payment`);
  }
  return parts.join(" and ");
}
