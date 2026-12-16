"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { AppliedAutomaticDiscount } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { routes } from "@/lib/routes";

/**
 * "Automatic discount −10 %" next to a price a rule gives (39). It leads
 * to the rule for an admin who may see the discounts. The price itself is
 * `pricing.price`; the sale-price field of the pack size stays what the
 * admin entered.
 */
export function AutomaticDiscountBadge({
  applied,
  className,
}: {
  applied: AppliedAutomaticDiscount;
  className?: string;
}) {
  const mayOpen = useCan()("discounts.read");
  const badge = (
    <Badge
      tone="neutral"
      dot={false}
      className={cn("h-[18px] px-1.5", className)}
    >
      Automatic discount −{applied.percent} %
    </Badge>
  );
  return mayOpen ? (
    <Link
      href={routes.automaticDiscount(applied.ruleId)}
      title="Open the automatic discount"
      className="inline-flex rounded-ctl hover:underline"
    >
      {badge}
    </Link>
  ) : (
    badge
  );
}
