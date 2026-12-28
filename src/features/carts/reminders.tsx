"use client";

import { Mail } from "lucide-react";
import { useState } from "react";
import { ActionButton } from "@/components/domain/permission";
import { AdminName, DateTime } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Tooltip } from "@/components/ui/menu";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import {
  FigureTile,
  formatCount,
  formatPercent,
} from "@/features/analytics/kpi";
import { hasErrorCode } from "@/lib/api/errors";
import {
  CART_REMINDER_KINDS,
  type CartReminderFigures,
  type ShoppingCart,
  type ShoppingCartDetail,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format/money";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import {
  REMINDER_KIND_LABEL,
  cartCustomerName,
  lastReminderText,
  reminderHint,
  reminderKindLabel,
  reminderOutcome,
  reminderStatus,
} from "./carts";
import { useSendCartReminder } from "./queries";

// The reminder emails of abandoned carts (47, since 2026-12-27). A reminder
// is marketing: the API decides who may get one and checks it again when
// the email leaves. Nothing here works out whether a reminder is allowed.

/**
 * The marks of a row: how many reminder emails the cart has, with the
 * kind, status and time of the last one as a hint, and "Recovered by
 * reminder" when its payment is credited to one. The mark counts the
 * reminders of the record: whether the last one left, its hint says.
 */
export function ReminderMarks({
  cart,
}: {
  cart: Pick<ShoppingCart, "reminders">;
}) {
  const { count, last, recovered } = cart.reminders;
  if (count <= 0 && !recovered) return null;
  const hint = last ? `Last reminder: ${lastReminderText(last)}` : null;
  return (
    <>
      {count > 0 ? (
        <Tooltip content={hint}>
          <Badge tone="moving" dot={false} tabIndex={0}>
            <Mail aria-hidden="true" className="size-3" />
            {plural(count, "reminder")}
            {hint ? <span className="sr-only">. {hint}</span> : null}
          </Badge>
        </Tooltip>
      ) : null}
      {recovered ? (
        <Badge tone="success" dot={false}>
          Recovered by reminder
        </Badge>
      ) : null}
    </>
  );
}

/**
 * "Send reminder" on an abandoned cart. Shown only with `carts.manage`,
 * and only for a cart the API counts as abandoned; enabled only when the
 * API says so (`reminder.allowed`), else disabled with its reason as a
 * hint. It asks once before sending.
 */
export function SendReminderButton({
  cart,
  compact = false,
  className,
}: {
  cart: Pick<
    ShoppingCart,
    "id" | "cartId" | "status" | "customer" | "reminder"
  >;
  /** In a row of the list: the icon alone. */
  compact?: boolean;
  className?: string;
}) {
  const can = useCan();
  const send = useSendCartReminder();
  const [asking, setAsking] = useState(false);
  if (!can("carts.manage") || cart.status !== "abandoned") return null;
  const blocked = cart.reminder.allowed
    ? null
    : reminderHint(cart.reminder.reason);

  async function confirm() {
    try {
      const outcome = reminderOutcome(await send.mutateAsync(cart.id));
      if (outcome.ok) notify.success(outcome.title, outcome.text);
      else notify.info(outcome.title, outcome.text);
    } catch (error) {
      // The API knew better than the page: say why, and let the dialog close.
      if (hasErrorCode(error, "CART_REMINDER_NOT_ALLOWED")) {
        notify.info(
          "The reminder was not sent",
          reminderHint(error.details?.reason),
        );
        return;
      }
      throw error;
    }
  }

  return (
    <>
      <ActionButton
        permission="carts.manage"
        blocked={blocked}
        size={compact ? "icon-sm" : "md"}
        variant={compact ? "ghost" : "secondary"}
        icon={<Mail />}
        aria-label={compact ? `Send reminder for ${cart.cartId}` : undefined}
        className={className}
        onClick={() => setAsking(true)}
      >
        {compact ? null : "Send reminder"}
      </ActionButton>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Send a reminder email to this customer?"
        description="The email shows the products of the cart at the prices of this moment, a button back to the cart and an unsubscribe link. The API checks the consent of the customer once more before the email leaves."
        facts={[
          { label: "Cart", value: cart.cartId },
          { label: "Customer", value: cartCustomerName(cart) },
          ...(cart.customer?.name
            ? [{ label: "Email", value: cart.customer.email }]
            : []),
        ]}
        confirmLabel="Send reminder"
        onConfirm={confirm}
      />
    </>
  );
}

/**
 * The box "Reminders" of a cart: every reminder email of it, the oldest
 * first, and the button with what the API says about the next one.
 */
export function RemindersCard({ cart }: { cart: ShoppingCartDetail }) {
  const can = useCan();
  const { items, recovered } = cart.reminders;
  const abandoned = cart.status === "abandoned";
  return (
    <Card>
      <CardHeader
        title="Reminders"
        description="The reminder emails of this cart, the oldest first."
        actions={
          recovered ? (
            <Badge tone="success" dot={false}>
              Recovered by reminder
            </Badge>
          ) : null
        }
      />
      {items.length === 0 ? (
        <CardBody>
          <p className="text-13 text-ink-muted">
            No reminder email was sent for this cart.
          </p>
        </CardBody>
      ) : (
        <ol aria-label="Reminder emails" className="divide-y divide-line">
          {items.map((reminder) => {
            const status = reminderStatus(reminder.status);
            return (
              <li
                key={reminder.id}
                className="flex flex-col gap-1 px-4 py-2.5 sm:px-5"
              >
                <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="text-sm font-medium text-ink">
                    {reminderKindLabel(reminder.kind)}
                    {reminder.adminId ? (
                      <span className="font-normal text-ink-muted">
                        {" "}
                        by <AdminName id={reminder.adminId} />
                      </span>
                    ) : null}
                  </span>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </span>
                <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-13 text-ink-muted">
                  <span>
                    Queued <DateTime value={reminder.at} />
                  </span>
                  {reminder.sentAt ? (
                    <span>
                      Sent <DateTime value={reminder.sentAt} />
                    </span>
                  ) : null}
                  <span>
                    {LOCALE_LABEL[reminder.language as "en" | "de"] ??
                      reminder.language}
                  </span>
                </span>
                {/* A sentence of the API; a bare key gets the words of its hint. */}
                {reminder.reason ? (
                  <span className="text-13 break-words text-ink-muted">
                    {reminderHint(reminder.reason)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
      {abandoned ? (
        <CardBody
          className={cn(
            "flex flex-col items-start gap-2",
            items.length > 0 && "border-t border-line",
          )}
        >
          <p className="text-13 text-ink-muted">
            {cart.reminder.allowed
              ? "A reminder email may go to this cart."
              : `No reminder email may go: ${reminderHint(cart.reminder.reason)}.`}
          </p>
          <SendReminderButton cart={cart} />
          {can("carts.manage") ? null : (
            <p className="text-13 text-ink-subtle">
              Sending a reminder needs the permission “Shopping carts: manage”.
            </p>
          )}
        </CardBody>
      ) : null}
    </Card>
  );
}

const cell = "px-3 py-2 text-right whitespace-nowrap tabular";
const head = "px-3 py-2 text-right font-semibold";

/**
 * The figures of the reminder emails that were queued in the period
 * (`reminders` of `GET /shopping-carts/analytics`). "Recovered by
 * reminders" is not the tile "Recovered revenue" of the carts, which
 * counts every converted cart that had been abandoned, reminded or not.
 */
export function ReminderFigures({ figures }: { figures: CartReminderFigures }) {
  const others = [
    figures.queued > 0 ? `${formatCount(figures.queued)} waiting` : null,
    figures.failed > 0 ? `${formatCount(figures.failed)} failed` : null,
    figures.skipped > 0 ? `${formatCount(figures.skipped)} not sent` : null,
  ].filter(Boolean);
  return (
    <Card aria-label="Reminder emails">
      <CardHeader
        title="Reminder emails"
        description="The reminder emails of abandoned carts that were queued in this period, whenever their carts were created."
      />
      <CardBody className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <FigureTile
            label="Reminders sent"
            value={formatCount(figures.sent)}
            detail="Taken by the mail provider"
          />
          <FigureTile
            label="Carts reminded"
            value={formatCount(figures.cartsReminded)}
          />
          <FigureTile
            label="Recovered carts"
            value={formatCount(figures.recoveredCarts)}
            detail="Paid for after a reminder"
          />
          <FigureTile
            label="Recovered by reminders"
            value={formatMoney(figures.recoveredRevenue)}
            detail="Paid for those carts"
          />
          <FigureTile
            label="Recovery rate"
            value={formatPercent(figures.recoveryRate)}
            detail="Recovered carts of the carts reminded"
          />
        </div>
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Automatic reminders against reminders sent by hand
            </caption>
            <thead>
              <tr className="border-b border-line text-13 text-ink-muted">
                <th scope="col" className="px-4 py-2 text-left font-semibold">
                  Reminder
                </th>
                <th scope="col" className={head}>
                  Sent
                </th>
                <th scope="col" className={head}>
                  Recovered carts
                </th>
                <th scope="col" className={cn(head, "pr-4")}>
                  Recovered by reminders
                </th>
              </tr>
            </thead>
            <tbody>
              {CART_REMINDER_KINDS.map((kind) => {
                const row = figures.byKind[kind];
                return (
                  <tr
                    key={kind}
                    className="border-b border-line last:border-b-0"
                  >
                    <th
                      scope="row"
                      className="px-4 py-2 text-left font-medium text-ink"
                    >
                      {REMINDER_KIND_LABEL[kind]}
                    </th>
                    <td className={cell}>{formatCount(row.sent)}</td>
                    <td className={cell}>{formatCount(row.recoveredCarts)}</td>
                    <td className={cn(cell, "pr-4")}>
                      {formatMoney(row.recoveredRevenue)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {others.length > 0 ? (
          <p className="text-13 text-ink-subtle">
            Also queued in this period: {others.join(", ")}.
          </p>
        ) : null}
        <p className="text-13 text-ink-muted">
          A paid order counts for the last reminder sent within{" "}
          {plural(figures.attributionDays, "day")} before the payment, and only
          once.
        </p>
      </CardBody>
    </Card>
  );
}
