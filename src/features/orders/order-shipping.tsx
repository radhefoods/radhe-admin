import { Badge } from "@/components/ui/badge";
import { boxName, boxSummary, orderRulesText } from "@/features/shipping/words";
import type { OrderItem, OrderShipping } from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { plural } from "@/lib/format/names";
import { formatWeight } from "@/lib/format/weight";

type WeighedLine = Pick<OrderItem, "packSize" | "weightEstimated">;

/** A pack size in pieces states no weight: the weight of the rules was counted. */
function soldByThePiece(item: WeighedLine): boolean {
  return item.packSize.unit === "pcs";
}

/**
 * What stands behind the weight of a line that was "estimated" (34).
 * Since 2026-12-08 that is true only for a pack sold by the piece. On an
 * order from before, it meant that the pack size had no shipping weight on
 * record: such a line is not sold by the piece, and keeps its word.
 */
export function estimateNote(item: WeighedLine): string {
  if (!item.weightEstimated) return "";
  return soldByThePiece(item) ? " (sold by the piece)" : " (estimated)";
}

/**
 * The boxes of an order and how its delivery fee came about (documentation,
 * 34), as part of the "Delivery" card. A record of the moment the order
 * was placed: every figure is the API's, nothing is calculated again, and
 * the rules shown are the order's own, not today's. An order that paid the
 * flat delivery fee has none of this and shows nothing here.
 *
 * An order from before 2026-12-08 is shown as it was stored: the weight of
 * its packaging where it has one, and "estimated" in the meaning of then.
 */
export function OrderBoxes({
  shipping,
  items,
}: {
  shipping: OrderShipping;
  items: readonly WeighedLine[];
}) {
  const hidden = shipping.requiredBoxes - shipping.boxes.length;
  const estimated = items.filter((item) => item.weightEstimated);
  /** Only an order from before 2026-12-08 has such a line. */
  const withoutRecord = estimated.some((item) => !soldByThePiece(item));
  const byThePiece = estimated.some(soldByThePiece) || !withoutRecord;
  return (
    <div
      role="region"
      aria-label="Boxes"
      className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:px-5"
    >
      <div className="flex flex-col gap-1">
        <h3 className="text-xs font-semibold text-ink-muted">Boxes</h3>
        <p className="text-sm font-semibold text-ink">{boxSummary(shipping)}</p>
        <p className="text-13 text-ink-muted">
          Delivery fee{" "}
          <span className="font-medium text-ink tabular">
            {formatMoney(shipping.fee)}
          </span>
          , for goods worth{" "}
          <span className="tabular">{formatMoney(shipping.orderValue)}</span>{" "}
          after discount code and coins.
        </p>
        {/* Only an order from before 2026-12-08 has a weight of its packaging. */}
        {shipping.weight.packaging > 0 ? (
          <p className="text-13 text-ink-muted">
            Of the weight,{" "}
            <span className="tabular">
              {formatWeight(shipping.weight.goods)}
            </span>{" "}
            are goods and{" "}
            <span className="tabular">
              {formatWeight(shipping.weight.packaging)}
            </span>{" "}
            packaging.
          </p>
        ) : null}
      </div>
      {shipping.freeByCode || shipping.weight.estimated ? (
        <ul className="flex flex-col gap-1.5 text-13 text-ink-muted">
          {shipping.freeByCode ? (
            <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Badge tone="success">Free delivery by code</Badge>
              <span>
                Without the code the delivery would have cost{" "}
                <span className="tabular">
                  {formatMoney(shipping.regularFee)}
                </span>
                .
              </span>
            </li>
          ) : null}
          {shipping.weight.estimated ? (
            <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Badge tone="attention">Weight partly estimated</Badge>
              <span>
                {byThePiece
                  ? `Includes packs sold by the piece, counted with ${formatWeight(shipping.rules.estimate.defaultWeight)} each.`
                  : ""}
                {byThePiece && withoutRecord ? " " : ""}
                {withoutRecord
                  ? "A pack size had no shipping weight on record when the order was placed."
                  : ""}
              </span>
            </li>
          ) : null}
        </ul>
      ) : null}
      {shipping.boxes.length > 0 ? (
        <ul
          aria-label="Boxes of this order"
          className="glass-inset divide-y divide-line overflow-hidden rounded-lg text-13"
        >
          {shipping.boxes.map((box) => (
            <li
              key={box.number}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5"
            >
              <span className="font-medium text-ink">{boxName(box)}</span>
              <span className="text-ink-muted tabular">
                {formatWeight(box.weight)}
              </span>
              {box.separate ? (
                <span className="text-ink-subtle">travels alone</span>
              ) : null}
              {box.overweight ? (
                <Badge tone="attention">Heavier than a box</Badge>
              ) : null}
              <span className="ml-auto font-medium text-ink tabular">
                {box.free ? "Free" : formatMoney(box.fee)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {hidden > 0 ? (
        <p className="text-13 text-ink-subtle">
          And {plural(hidden, "more box", "more boxes")}: the first{" "}
          {shipping.boxes.length} are listed, the counts and the fee cover all
          of them.
        </p>
      ) : null}
      <p className="text-13 text-ink-subtle">
        The rules when the order was placed: {orderRulesText(shipping.rules)}{" "}
        These are the calculated boxes; the fee stays whatever number of parcels
        the order leaves in.
      </p>
    </div>
  );
}
