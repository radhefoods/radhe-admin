"use client";

import Link from "next/link";
import { StatusBadge } from "@/components/domain/status-badge";
import { Card, CardBody } from "@/components/ui/surface";
import { routes, withQuery } from "@/lib/routes";
import { useOrderTrustpilotInvitation } from "./queries";
import { reasonText } from "./rules";

/**
 * The Trustpilot invitation of an order (36), as one line on the order
 * page: how it stands, with a link to it. Nothing is shown without an
 * invitation, or to a role that may not read reviews.
 */
export function OrderTrustpilotLine({ orderNumber }: { orderNumber: string }) {
  const invitation = useOrderTrustpilotInvitation(orderNumber).data;
  if (!invitation) return null;
  const reason = reasonText(invitation.reason);
  return (
    <Card>
      <CardBody className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
          Trustpilot invitation:
          <StatusBadge kind="trustpilotInvitation" value={invitation.status} />
          {reason ? (
            <span className="text-13 text-ink-muted">{reason}</span>
          ) : null}
        </span>
        <Link
          href={withQuery(routes.trustpilot, {
            tab: "invitations",
            orderNumber,
            invitation: invitation.id,
          })}
          className="text-13 font-medium text-accent-text hover:underline"
        >
          Open the invitation
        </Link>
      </CardBody>
    </Card>
  );
}
