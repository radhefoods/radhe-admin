"use client";

import { RefreshCw, ShoppingCart as CartIcon } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { RequirePermission } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { Timeline, type TimelineEntry } from "@/components/domain/timeline";
import { CopyButton, DateTime, Money, Thumb } from "@/components/domain/values";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Fact,
  FactRows,
  Skeleton,
} from "@/components/ui/surface";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import type { CartEvent, ShoppingCartDetail } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { plural, translated } from "@/lib/format/names";
import { pageFailed } from "@/lib/query/page-state";
import { routes } from "@/lib/routes";
import type { Tone } from "@/lib/status";
import {
  cartCustomerName,
  cartEventText,
  consentLabel,
  reminderText,
} from "./carts";
import { CartStatusCell, CustomerTypeBadge } from "./carts-view";
import { useCart } from "./queries";
import { VisitCard } from "./visit";

const back = { href: routes.carts, label: "Shopping Carts" };
const facts = "grid grid-cols-2 gap-x-4 gap-y-3";

const EVENT_TONE: Partial<Record<string, Tone>> = {
  created: "neutral",
  added: "moving",
  quantity_changed: "moving",
  removed: "attention",
  reactivated: "planned",
  linked: "planned",
  merged: "planned",
  checkout_started: "attention",
  converted: "success",
  checkout_viewed: "moving",
  discount_accepted: "success",
  discount_refused: "danger",
  discount_removed: "neutral",
  out_of_stock: "attention",
};

/** The history as the timeline wants it: newest first; the API gives the oldest first. */
function timelineOf(history: CartEvent[]): TimelineEntry[] {
  return history
    .map((event, index) => {
      const text = cartEventText(event);
      return {
        key: `${index}-${event.at}-${event.type}`,
        at: event.at,
        title: text.title,
        note: text.note,
        tone: EVENT_TONE[event.type] ?? "neutral",
      };
    })
    .reverse();
}

function Products({ cart }: { cart: ShoppingCartDetail }) {
  return (
    <Card>
      <CardHeader
        title="Products"
        description={
          cart.items.length === 0
            ? "The cart is empty."
            : `${plural(cart.units, "pack")} of ${plural(cart.lines, "pack size")}, at the prices of the last change of the cart.`
        }
      />
      {cart.items.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">The products of the cart</caption>
            <thead>
              <tr className="border-b border-line text-13 text-ink-muted">
                <th
                  scope="col"
                  className="px-4 py-2 text-left font-semibold sm:px-5"
                >
                  Product
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Quantity
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Unit price
                </th>
                <th
                  scope="col"
                  className="py-2 pr-4 pl-3 text-right font-semibold sm:pr-5"
                >
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {cart.items.map((item) => (
                <tr
                  key={item.variantId}
                  className="border-b border-line last:border-b-0"
                >
                  <th
                    scope="row"
                    className="min-w-52 px-4 py-2 text-left font-normal sm:px-5"
                  >
                    <span className="flex items-center gap-3">
                      <Thumb src={item.image?.sizes.small.url} size={36} />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-ink">
                          {translated(item.name) || "Deleted product"}
                        </span>
                        <span className="text-13 text-ink-subtle">
                          {[
                            item.packSize
                              ? `${item.packSize.value.toLocaleString("en")} ${item.packSize.unit}`
                              : null,
                            item.brand,
                            item.sku,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "No longer in the catalogue"}
                        </span>
                      </span>
                    </span>
                  </th>
                  <td className="px-3 py-2 text-right tabular">
                    {item.quantity}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <Money cents={item.unitPrice} />
                  </td>
                  <td className="py-2 pr-4 pl-3 text-right font-medium whitespace-nowrap sm:pr-5">
                    <Money cents={item.lineTotal} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <CardBody className="flex justify-end">
        {/* Every figure of the bill is the API's; nothing is added up here. */}
        <FactRows
          className="w-full max-w-sm"
          rows={[
            {
              label: "Subtotal",
              value: <Money cents={cart.totals.subtotal} />,
            },
            ...(cart.totals.discount > 0
              ? [
                  {
                    label: "Discount",
                    value: <Money cents={-cart.totals.discount} />,
                  },
                ]
              : []),
            {
              label: "Shipping",
              value: <Money cents={cart.totals.deliveryFee} />,
            },
            {
              label: "Total",
              value: <Money cents={cart.totals.total} />,
              strong: true,
            },
          ]}
        />
      </CardBody>
    </Card>
  );
}

function CustomerCard({ cart }: { cart: ShoppingCartDetail }) {
  const can = useCan();
  const customer = cart.customer;
  return (
    <Card>
      <CardHeader title="Customer" />
      <CardBody>
        <dl className={facts}>
          <Fact label="Name" className="col-span-2">
            {customer?.id && can("customers.read") ? (
              <Link
                href={routes.customer(customer.id)}
                className="font-medium text-link hover:underline"
              >
                {cartCustomerName(cart)}
              </Link>
            ) : (
              cartCustomerName(cart)
            )}
          </Fact>
          <Fact label="Email" className="col-span-2">
            {customer?.email ?? (
              <span className="text-ink-subtle">Not known</span>
            )}
          </Fact>
          <Fact label="Customer type">
            <CustomerTypeBadge type={cart.customerType} />
          </Fact>
          <Fact label="Marketing consent">
            <span
              className={
                cart.marketingConsent === null ? "text-ink-subtle" : undefined
              }
            >
              {consentLabel(cart.marketingConsent)}
            </span>
          </Fact>
        </dl>
        {customer ? null : (
          <p className="mt-3 text-13 text-ink-muted">
            A visitor who has not reached the checkout: no name and no address
            is known.
          </p>
        )}
      </CardBody>
    </Card>
  );
}

function CheckoutCard({ cart }: { cart: ShoppingCartDetail }) {
  const can = useCan();
  const checkout = cart.checkout;
  return (
    <Card>
      <CardHeader title="Checkout and payment" />
      <CardBody>
        <dl className={facts}>
          <Fact label="Checkout">
            <StatusBadge kind="cartCheckout" value={checkout.status} />
          </Fact>
          <Fact label="Started">
            <DateTime value={checkout.startedAt} />
          </Fact>
          <Fact label="Order">
            {checkout.orderNumber ? (
              checkout.orderId && can("orders.read") ? (
                <Link
                  href={routes.order(checkout.orderId)}
                  className="font-medium text-link tabular hover:underline"
                >
                  {checkout.orderNumber}
                </Link>
              ) : (
                <span className="tabular">{checkout.orderNumber}</span>
              )
            ) : (
              <span className="text-ink-subtle">No order</span>
            )}
          </Fact>
          <Fact label="Order status">
            {checkout.orderStatus ? (
              <StatusBadge kind="order" value={checkout.orderStatus} />
            ) : (
              <span className="text-ink-subtle">—</span>
            )}
          </Fact>
          <Fact label="Payment">
            {checkout.paymentStatus ? (
              <StatusBadge kind="payment" value={checkout.paymentStatus} />
            ) : (
              <span className="text-ink-subtle">—</span>
            )}
          </Fact>
          {cart.convertedTotal !== null ? (
            <Fact label="Paid for the order">
              <Money cents={cart.convertedTotal} />
            </Fact>
          ) : null}
        </dl>
      </CardBody>
    </Card>
  );
}

function TimesCard({ cart }: { cart: ShoppingCartDetail }) {
  return (
    <Card>
      <CardHeader title="Times" />
      <CardBody>
        <dl className={facts}>
          <Fact label="Created">
            <DateTime value={cart.createdAt} />
          </Fact>
          <Fact label="Last activity">
            <DateTime value={cart.lastActivityAt} />
          </Fact>
          {cart.abandonedAt ? (
            <Fact label="Found abandoned">
              <DateTime value={cart.abandonedAt} />
            </Fact>
          ) : null}
          {cart.convertedAt ? (
            <Fact label="Converted">
              <DateTime value={cart.convertedAt} />
            </Fact>
          ) : null}
        </dl>
      </CardBody>
    </Card>
  );
}

/**
 * One recorded cart (`GET /shopping-carts/{id}`): who it belongs to, what
 * is in it, its bill, how far it got at the checkout, what is known of the
 * visit it came from, and its history.
 * Nothing here can be changed, and nothing is sent: the note about the
 * reminder email only says what would be allowed.
 */
export function CartView() {
  const { id } = useParams<{ id: string }>();
  const cart = useCart(id);
  const data = cart.data;

  if (pageFailed(cart)) {
    const notice = describeError(cart.error);
    return (
      <RequirePermission permission="carts.read">
        <PageHeader title="Cart" back={back} />
        <div className={gutter}>
          {hasErrorCode(cart.error, "SHOPPING_CART_NOT_FOUND") ? (
            <EmptyState icon={<CartIcon />} title="This cart is not recorded">
              The record of a cart is deleted when its time is up. The list has
              every cart that is on record.
            </EmptyState>
          ) : (
            <Alert
              tone="danger"
              title="The cart could not be loaded"
              actions={
                <Button onClick={() => void cart.refetch()}>Try again</Button>
              }
            >
              {notice.message}
              {notice.requestId ? (
                <span className="mt-1 block font-mono text-2xs break-all">
                  {notice.technical} · Request {notice.requestId}
                </span>
              ) : null}
            </Alert>
          )}
        </div>
      </RequirePermission>
    );
  }

  const reminder = data ? reminderText(data.reminder) : null;

  return (
    <RequirePermission permission="carts.read">
      <PageHeader
        title={
          data ? (
            <span className="flex items-center gap-1.5">
              <span className="tabular">{data.cartId}</span>
              <CopyButton value={data.cartId} label="Copy the Cart ID" />
            </span>
          ) : (
            "Cart"
          )
        }
        badges={data ? <CartStatusCell cart={data} /> : null}
        back={back}
        actions={
          <Button
            icon={<RefreshCw />}
            loading={cart.isRefetching}
            onClick={() => void cart.refetch()}
          >
            Refresh
          </Button>
        }
      />
      <PageBody className="gap-4">
        {!data ? (
          <div
            className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]"
            aria-busy="true"
          >
            <span className="sr-only" role="status">
              Loading the cart
            </span>
            <Skeleton className="h-80 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
        ) : (
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-4">
              <Products cart={data} />
              <Card>
                <CardHeader
                  title="History"
                  description="What happened to the cart, the newest first."
                />
                <CardBody>
                  <Timeline entries={timelineOf(data.history)} />
                </CardBody>
              </Card>
            </div>
            <div className="grid min-w-0 grid-cols-1 items-start gap-4 sm:max-xl:grid-cols-2">
              <CustomerCard cart={data} />
              <CheckoutCard cart={data} />
              <VisitCard cart={data} />
              <TimesCard cart={data} />
              {reminder ? (
                <Alert
                  tone={reminder.allowed ? "success" : "info"}
                  title={reminder.title}
                >
                  {reminder.text}
                </Alert>
              ) : null}
            </div>
          </div>
        )}
      </PageBody>
    </RequirePermission>
  );
}
