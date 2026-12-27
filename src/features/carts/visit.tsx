"use client";

import {
  CircleHelp,
  Monitor,
  Smartphone,
  Tablet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { Route } from "next";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, Fact } from "@/components/ui/surface";
import type { ShoppingCart } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { routes } from "@/lib/routes";
import {
  BROWSER_LABEL,
  CART_LANGUAGE_LABEL,
  CUSTOMER_KIND_LABEL,
  DEVICE_LABEL,
  DISCOUNT_OUTCOME_LABEL,
  OS_LABEL,
  SOURCE_LABEL,
  discountReasonText,
  kindLabel,
} from "./carts";

// What a cart record knows of the visit it came from (47, since 2026-12-27):
// the kind of device, the language, where the visit came from, how far the
// cart came. Each can be missing: a cart from before that day, a source
// without a yes to analytics. A missing value is a dash, never a guess.

const DEVICE_ICON: Record<string, LucideIcon> = {
  mobile: Smartphone,
  tablet: Tablet,
  desktop: Monitor,
};

function Dash({ label }: { label?: string }) {
  return (
    <span className="text-ink-subtle">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label ?? "Not known"}</span>
    </span>
  );
}

/** The kind of device with its icon and its word; the word alone carries the meaning. */
export function DeviceLabel({
  device,
  className,
}: {
  device: string | null | undefined;
  className?: string;
}) {
  if (!device) return <Dash label="Device not known" />;
  const Icon = DEVICE_ICON[device] ?? CircleHelp;
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {kindLabel(DEVICE_LABEL, device)}
    </span>
  );
}

/** Where the visit came from, in a word. */
export function SourceLabel({ source }: { source: string | null | undefined }) {
  if (!source) return <Dash label="Source not known" />;
  return <>{kindLabel(SOURCE_LABEL, source)}</>;
}

/** Device and source in one quiet line, for a row of the list. */
export function VisitLine({
  cart,
  className,
}: {
  cart: Pick<ShoppingCart, "client" | "source">;
  className?: string;
}) {
  const device = cart.client?.device;
  if (!device && !cart.source) {
    return (
      <span className={className}>
        <Dash label="Device and source not known" />
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <DeviceLabel device={device} />
      <span aria-hidden="true">·</span>
      <SourceLabel source={cart.source} />
    </span>
  );
}

/** How far the cart came: Cart, Checkout, Payment or Paid. */
export function StepBadge({ step }: { step: string | null | undefined }) {
  return step ? (
    <StatusBadge kind="cartStep" value={step} />
  ) : (
    <Dash label="Step not known" />
  );
}

const facts = "grid grid-cols-2 gap-x-4 gap-y-3";

/**
 * The box "Visit" of a cart: what the record knows of the visit. Read only;
 * every value is the API's.
 */
export function VisitCard({ cart }: { cart: ShoppingCart }) {
  const can = useCan();
  const { client, campaign, discount } = cart;
  const campaignParts = campaign
    ? [campaign.source, campaign.medium].filter(Boolean).join(" / ")
    : "";
  const refused = discount?.outcome === "refused";
  return (
    <Card>
      <CardHeader
        title="Visit"
        description="What the record knows of the visit the cart came from."
      />
      <CardBody>
        <dl className={facts}>
          <Fact label="Device">
            <DeviceLabel device={client?.device} />
          </Fact>
          <Fact label="Operating system">
            {client?.os ? kindLabel(OS_LABEL, client.os) : <Dash />}
          </Fact>
          <Fact label="Browser">
            {client?.browser ? (
              kindLabel(BROWSER_LABEL, client.browser)
            ) : (
              <Dash />
            )}
          </Fact>
          <Fact label="Language">
            {cart.language ? (
              kindLabel(CART_LANGUAGE_LABEL, cart.language)
            ) : (
              <Dash />
            )}
          </Fact>
          <Fact label="Source">
            <SourceLabel source={cart.source} />
          </Fact>
          <Fact label="Customer">
            {cart.customerKind ? (
              kindLabel(CUSTOMER_KIND_LABEL, cart.customerKind)
            ) : (
              <Dash />
            )}
          </Fact>
          {campaign && (campaign.name || campaignParts) ? (
            <Fact label="Campaign" className="col-span-2">
              <span className="flex flex-col">
                <span className="break-words">
                  {campaign.name ?? <Dash label="No campaign name" />}
                </span>
                {campaignParts ? (
                  <span className="text-13 break-words text-ink-subtle">
                    {campaignParts}
                  </span>
                ) : null}
              </span>
            </Fact>
          ) : null}
          <Fact label="Step">
            <StepBadge step={cart.step} />
          </Fact>
          <Fact label="Checkout page opened">
            {cart.checkout.viewedAt ? (
              <DateTime value={cart.checkout.viewedAt} />
            ) : (
              <Dash label="Not recorded" />
            )}
          </Fact>
          <Fact label="Free delivery reached">
            {cart.freeDelivery === true ? (
              "Yes"
            ) : cart.freeDelivery === false ? (
              "No"
            ) : (
              <Dash />
            )}
          </Fact>
          <Fact label="Sold-out contact">
            {cart.stockIssueAt ? (
              <DateTime value={cart.stockIssueAt} />
            ) : (
              <span className="text-ink-subtle">None recorded</span>
            )}
          </Fact>
          <Fact label="Discount code" className="col-span-2">
            {discount ? (
              <span className="flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  {can("discounts.read") ? (
                    <Link
                      href={
                        `${routes.discounts}?q=${encodeURIComponent(discount.code)}` as Route
                      }
                      className="font-mono text-13 font-semibold text-link hover:underline"
                    >
                      {discount.code}
                    </Link>
                  ) : (
                    <span className="font-mono text-13 font-semibold">
                      {discount.code}
                    </span>
                  )}
                  <Badge
                    tone={
                      discount.outcome === "accepted"
                        ? "success"
                        : refused
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {kindLabel(DISCOUNT_OUTCOME_LABEL, discount.outcome)}
                  </Badge>
                </span>
                {discount.reason ? (
                  <span className="text-13 text-ink-muted">
                    Refused because {discountReasonText(discount.reason)}.
                  </span>
                ) : null}
              </span>
            ) : (
              <span className="text-ink-subtle">None</span>
            )}
          </Fact>
        </dl>
        <p className="mt-3 text-13 text-ink-subtle">
          The source and the campaign are recorded only when the visitor allowed
          analytics. A cart from before 27 December 2026 says nothing about its
          visit.
        </p>
      </CardBody>
    </Card>
  );
}
