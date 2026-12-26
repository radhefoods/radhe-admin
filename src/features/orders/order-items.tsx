"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionButton, Can } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { AdminName, DateTime, Money, Thumb } from "@/components/domain/values";
import { ScrollX } from "@/components/ui/scroll-x";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import type { OrderDetail, OrderItem, Totals } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { formatVatRate } from "@/lib/format/money";
import { translated } from "@/lib/format/names";
import { formatWeight } from "@/lib/format/weight";
import { routes, withQuery } from "@/lib/routes";
import { ORDER_STATUS, humanize } from "@/lib/status";
import { ORDER_CHANGEABLE_IN } from "@/lib/status/transitions";
import { OrderItemDialog } from "./order-dialogs";
import { estimateNote } from "./order-shipping";
import type { OrderActions } from "./queries";

/**
 * The discount code as the invoice draws it beside a row: a green pill
 * with the code in bold capitals, and what it took off next to it.
 */
function CodePill({ code, cents }: { code: string; cents: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-success-bg px-2 py-0.5 text-xs whitespace-nowrap text-success-fg">
      <span className="font-bold tracking-wide uppercase">{code}</span>
      <Money cents={-cents} />
    </span>
  );
}

/**
 * The bill in the rows of the invoice (9.2): the goods at their regular
 * prices, what reduced products took off them, what the discount code
 * took off, the coins, the delivery, the total. Every amount is a field
 * of the API: `regularSubtotal - productDiscount = subtotal` already, so
 * nothing is subtracted here. An API from before 2026-12-26 sends neither
 * field: the bill then begins with `subtotal` and has no product discount.
 */
function TotalsBlock({
  title,
  totals,
  code,
  quiet,
}: {
  title: string;
  totals: Totals;
  /** The discount code of the order, for the name of its row. */
  code?: string;
  quiet?: boolean;
}) {
  const productDiscount = totals.productDiscount ?? 0;
  return (
    <dl
      aria-label={title}
      className={cn("flex flex-col gap-1 text-sm", quiet && "text-ink-muted")}
    >
      <div className="flex justify-between gap-6">
        <dt>Subtotal</dt>
        <dd>
          <Money cents={totals.regularSubtotal ?? totals.subtotal} />
        </dd>
      </div>
      {productDiscount > 0 ? (
        <div className="flex justify-between gap-6">
          <dt>Product discount</dt>
          <dd>
            <Money cents={-productDiscount} />
          </dd>
        </div>
      ) : null}
      {totals.discount > 0 ? (
        <div className="flex justify-between gap-6">
          <dt>
            Discount
            {code ? (
              <span className="ml-1.5 font-semibold uppercase">{code}</span>
            ) : null}
          </dt>
          <dd>
            <Money cents={-totals.discount} />
          </dd>
        </div>
      ) : null}
      {totals.rewards > 0 ? (
        <div className="flex justify-between gap-6">
          <dt>Coins redeemed</dt>
          <dd>
            <Money cents={-totals.rewards} />
          </dd>
        </div>
      ) : null}
      <div className="flex justify-between gap-6">
        <dt>Delivery</dt>
        <dd>
          <Money cents={totals.deliveryFee} />
        </dd>
      </div>
      <div
        className={cn(
          "flex justify-between gap-6 border-t border-line pt-1.5 font-semibold",
          !quiet && "text-ink",
        )}
      >
        <dt>{title}</dt>
        <dd>
          <Money cents={totals.total} className={quiet ? "" : "text-base"} />
        </dd>
      </div>
      {totals.vat.map((entry) => (
        <div
          key={entry.vatRate}
          className="flex justify-between gap-6 text-13 text-ink-subtle"
        >
          <dt>Includes {formatVatRate(entry.vatRate)} VAT</dt>
          <dd>
            <Money cents={entry.vat} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The discount code the order was made with (26): what it is and whether its use counts. */
function DiscountBlock({ order }: { order: OrderDetail }) {
  const discount = order.discount;
  if (!discount) return null;
  // A free-delivery code takes nothing off the goods (34). What it saved
  // is on the record of an order priced by the box, and nowhere otherwise.
  const freeDelivery = discount.type === "free_delivery";
  const saved =
    freeDelivery && order.shipping?.freeByCode
      ? order.shipping.regularFee
      : null;
  const value =
    discount.type === "percent" ? (
      `${discount.value} %`
    ) : (
      <Money cents={discount.value} />
    );
  return (
    <CardBody
      role="region"
      aria-label="Discount code"
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line text-13"
    >
      <span className="text-ink-muted">Discount code</span>
      <Can
        permission="discounts.read"
        fallback={
          <span className="font-mono font-semibold text-ink">
            {discount.code}
          </span>
        }
      >
        <Link
          href={withQuery(routes.discounts, { q: discount.code })}
          className="font-mono font-semibold text-link hover:underline"
        >
          {discount.code}
        </Link>
      </Can>
      <span className="tabular">
        {freeDelivery ? (
          <>
            Free delivery
            {saved !== null ? (
              <>
                {" "}
                · <Money cents={saved} /> of delivery saved
              </>
            ) : null}
          </>
        ) : (
          <>
            {value} off the goods · <Money cents={discount.amount} /> taken off
          </>
        )}
      </span>
      <StatusBadge kind="discountUse" value={discount.state} />
      <span className="text-ink-subtle">
        {discount.state === "reserved"
          ? "The use counts once the order is paid."
          : discount.state === "used"
            ? "The use is counted; a cancellation or refund does not give it back."
            : "The order was given up unpaid; the use went back to the code."}
      </span>
    </CardBody>
  );
}

/** The coins redeemed on the order (30): how many, what they took off, and whether they are spent. */
function RewardsBlock({ order }: { order: OrderDetail }) {
  const rewards = order.rewards;
  if (!rewards) return null;
  return (
    <CardBody
      role="region"
      aria-label="Coins redeemed"
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line text-13"
    >
      <span className="text-ink-muted">Coins redeemed</span>
      <span className="font-semibold text-ink tabular">
        {rewards.coins.toLocaleString("en")}
      </span>
      <span className="tabular">
        (<Money cents={-rewards.amount} />) · {rewards.percentPerCoin} % per
        coin
      </span>
      <StatusBadge kind="rewardUse" value={rewards.state} />
      <span className="text-ink-subtle">
        {rewards.state === "reserved"
          ? "The coins are held until the order is paid."
          : rewards.state === "used"
            ? "The coins are spent; goods credited later give their share back."
            : "The order was given up unpaid; the coins went back to the customer."}
      </span>
    </CardBody>
  );
}

/**
 * What was ordered, what was delivered and what the customer pays. The
 * agreed bill never changes; the final bill follows the units that were
 * delivered and kept.
 */
export function OrderItemsCard({
  order,
  actions,
}: {
  order: OrderDetail;
  actions: OrderActions;
}) {
  const [correcting, setCorrecting] = useState<OrderItem | null>(null);
  const changeable = ORDER_CHANGEABLE_IN.includes(order.status);
  const differs = order.finalTotals.total !== order.totals.total;

  return (
    <Card>
      <CardHeader
        title="Items"
        description={
          changeable
            ? "If less arrived than was ordered, correct the delivered units: the customer pays only for what arrived, the rest goes back to the stock."
            : `The items can no longer be corrected: the order is ${ORDER_STATUS[order.status].label.toLowerCase()}.`
        }
      />
      <ScrollX label={`Items of ${order.orderNumber}`}>
        <table className="w-full text-sm">
          <caption className="sr-only">Items of {order.orderNumber}</caption>
          <thead>
            <tr className="border-b border-line text-xs text-ink-muted">
              {/* The product takes the room that is left: the figures
                  stand together, close enough to be read across. */}
              <th
                scope="col"
                className="w-full px-4 py-2 text-left font-semibold sm:px-5"
              >
                Product
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Price
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Ordered
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Delivered
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Total
              </th>
              <th scope="col" className="py-2 pr-4 pl-1 sm:pr-5">
                <span className="sr-only">Correct</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => {
              const changed =
                item.deliveredQuantity !== item.quantity ||
                item.returnedQuantity > 0;
              return (
                <tr
                  key={item.variantId}
                  className="border-b border-line last:border-b-0"
                >
                  <th
                    scope="row"
                    className="min-w-52 px-4 py-2 text-left font-normal sm:px-5"
                  >
                    <span className="flex items-center gap-3">
                      <Thumb src={item.imageUrl} size={36} />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-ink">
                          {translated(item.name)}{" "}
                          <span className="text-ink-muted">
                            {item.packSize.label}
                          </span>
                        </span>
                        <span className="text-13 text-ink-subtle">
                          {item.sku}
                          {/* What one pack weighed when the order was priced by the box (34). */}
                          {typeof item.unitWeight === "number" ? (
                            <span className="tabular">
                              {" "}
                              · {formatWeight(item.unitWeight)} each
                              {estimateNote(item)}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </span>
                  </th>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular">
                    <Money cents={item.unitPrice} />
                    {item.regularUnitPrice !== null &&
                    item.regularUnitPrice !== item.unitPrice ? (
                      <span className="block text-13 text-ink-subtle line-through">
                        <Money cents={item.regularUnitPrice} />
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right tabular">
                    {item.quantity}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular">
                    <span className={cn(changed && "font-semibold text-gold")}>
                      {item.deliveredQuantity}
                    </span>
                    {item.returnedQuantity > 0 ? (
                      <span className="block text-13 text-ink-subtle">
                        {item.returnedQuantity} returned
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular">
                    <Money
                      cents={item.finalLineTotal}
                      className="font-medium"
                    />
                    {item.finalLineTotal !== item.lineTotal ? (
                      <span className="block text-13 text-ink-subtle line-through">
                        <Money cents={item.lineTotal} />
                      </span>
                    ) : null}
                    {item.discountAmount > 0 ? (
                      <span className="mt-0.5 flex justify-end">
                        {order.discount ? (
                          <CodePill
                            code={order.discount.code}
                            cents={item.discountAmount}
                          />
                        ) : (
                          <span className="text-13 text-ink-subtle">
                            <Money cents={-item.discountAmount} /> discount
                          </span>
                        )}
                      </span>
                    ) : null}
                    {(item.rewardAmount ?? 0) > 0 ? (
                      <span className="block text-13 text-ink-subtle">
                        <Money cents={-(item.rewardAmount ?? 0)} /> coins
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 pr-4 pl-1 text-right sm:pr-5">
                    {changeable ? (
                      <ActionButton
                        permission="orders.manage"
                        size="sm"
                        variant="ghost"
                        aria-label={`Correct the delivered units of ${item.displayName}`}
                        onClick={() => setCorrecting(item)}
                      >
                        Correct
                      </ActionButton>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollX>
      {order.discount ? <DiscountBlock order={order} /> : null}
      <RewardsBlock order={order} />
      <CardBody className="flex flex-col gap-4 border-t border-line py-3.5 sm:flex-row sm:justify-end sm:gap-10">
        {differs ? (
          <div className="sm:w-64">
            <TotalsBlock
              title="Agreed at checkout"
              totals={order.totals}
              code={order.discount?.code}
              quiet
            />
          </div>
        ) : null}
        <div className="sm:w-64">
          <TotalsBlock
            title={differs ? "Final bill" : "Total"}
            totals={order.finalTotals}
            code={order.discount?.code}
          />
        </div>
      </CardBody>
      {order.adjustments.length > 0 ? (
        <CardBody className="border-t border-line">
          <h3 className="mb-2 text-xs font-semibold text-ink-muted">
            Corrections
          </h3>
          <ul className="flex flex-col gap-1.5 text-13 text-ink-muted">
            {order.adjustments.map((entry, index) => (
              <li key={`${entry.at}-${index}`}>
                <span className="font-medium text-ink">{entry.sku}</span>:{" "}
                {entry.from} to {entry.to} delivered,{" "}
                {humanize(entry.reason).toLowerCase()}
                {entry.note ? `, “${entry.note}”` : ""} ·{" "}
                <AdminName id={entry.adminId} admin={entry.admin} />,{" "}
                <DateTime value={entry.at} short />
              </li>
            ))}
          </ul>
        </CardBody>
      ) : null}
      <OrderItemDialog
        order={order}
        item={correcting}
        actions={actions}
        onOpenChange={(open) => {
          if (!open) setCorrecting(null);
        }}
      />
    </Card>
  );
}
