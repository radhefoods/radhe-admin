import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import type { NotificationDelivery, NotificationStatus } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { DELIVERY_MEANING, NO_DELIVERY_REPORT } from "./labels";

/**
 * What became of an email after the provider took it (13.2), as a second
 * small badge next to the status. Nothing while there is no report: `null`
 * never means "not delivered", and a server without delivery reports
 * answers `null` for every message (18).
 */
export function DeliveryBadge({
  delivery,
  className,
}: {
  delivery: NotificationDelivery | null | undefined;
  className?: string;
}) {
  if (!delivery) return null;
  return (
    <span
      className={cn("inline-flex", className)}
      title={DELIVERY_MEANING[delivery.status]}
    >
      <StatusBadge kind="emailDelivery" value={delivery.status} />
    </span>
  );
}

/**
 * The delivery in full: the badge, when the provider reported it, and what
 * it said, in its own words. For a sent email without a report it says
 * that there is none; before the email is sent there is nothing to say.
 */
export function DeliveryLine({
  delivery,
  status,
}: {
  delivery: NotificationDelivery | null | undefined;
  /** The status of the message the delivery belongs to. */
  status: NotificationStatus;
}) {
  if (!delivery) {
    return status === "sent" ? (
      <span className="text-ink-muted">{NO_DELIVERY_REPORT}</span>
    ) : (
      <span className="text-ink-subtle">—</span>
    );
  }
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <DeliveryBadge delivery={delivery} />
        <DateTime value={delivery.at} />
      </span>
      <span className="text-13 text-ink-muted">
        {DELIVERY_MEANING[delivery.status]}
      </span>
      {delivery.detail ? (
        <span className="font-mono text-13 [overflow-wrap:anywhere] text-ink">
          {delivery.detail}
        </span>
      ) : null}
    </span>
  );
}
