import { DateTime } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import type {
  DiscountCode,
  DiscountStripe,
  StripeCodeBlocker,
} from "@/lib/api/types";
import type { StatusMeta } from "@/lib/status";
import type { DiscountFormValues } from "./discount-schema";

// The code at Stripe (26, "The code at Stripe"): with the checkout on
// Stripe's page a customer can type a code there, where Stripe checks it by
// itself. Stripe knows a percentage or an amount, an end, a number of uses
// and a minimum; a code with any other rule works in the cart only. The
// panel reads `stripe` of a code and sends nothing for it.

/** Where a code can be entered, as the panel words what `stripe` says. */
export type StripeStanding = "not_synced" | "active" | "waiting" | "cart_only";

/** The four cases, asked in this order: an error first, then active, then eligible. */
export function stripeStanding(stripe: DiscountStripe): StripeStanding {
  if (stripe.error) return "not_synced";
  if (stripe.active) return "active";
  if (stripe.eligible) return "waiting";
  return "cart_only";
}

export const STRIPE_STANDING: Record<StripeStanding, StatusMeta> = {
  not_synced: { label: "Stripe: not synced", tone: "attention" },
  active: { label: "Cart and Stripe page", tone: "success" },
  waiting: { label: "Cart and Stripe page (not active now)", tone: "neutral" },
  cart_only: { label: "Cart only", tone: "neutral" },
};

/** What each rule that keeps a code to the cart means. */
const BLOCKER_LINE: Record<StripeCodeBlocker, string> = {
  free_delivery: "It makes the delivery free.",
  scope: "It is limited to categories or brands.",
  sale_items: "It does not apply to products on sale.",
  customers: "It is limited to registered customers or to email addresses.",
  once_per_customer: "It can be used once per customer.",
};

/** The line of a blocker; one the panel does not know is shown as the API names it. */
export function blockerLine(blocker: string): string {
  return BLOCKER_LINE[blocker as StripeCodeBlocker] ?? blocker;
}

export const STRIPE_HELP =
  "On Stripe's payment page a code field appears only when the cart has no code and no coins. A code typed there does not change the delivery fee.";

/** The hint of the form: what the rules chosen so far mean for Stripe's page. */
export const FORM_HINT = {
  cartOnly:
    "With these rules the code works in the cart only. Customers cannot type it on Stripe's payment page.",
  both: "Customers can also type this code on Stripe's payment page.",
} as const;

/**
 * The rules of the form that keep a code to the cart: the five rules of
 * the API, asked of what is chosen right now. A hint while the admin fills
 * the form in, never a check; what counts is `stripe` of the saved code.
 */
export function formBlockers(
  values: Pick<
    DiscountFormValues,
    | "type"
    | "scopeMode"
    | "categoryIds"
    | "brands"
    | "appliesToSaleItems"
    | "customerEligibility"
    | "oncePerCustomer"
  >,
): StripeCodeBlocker[] {
  const blockers: StripeCodeBlocker[] = [];
  const freeDelivery = values.type === "free_delivery";
  if (freeDelivery) blockers.push("free_delivery");
  // A free-delivery code has no products to choose and no sale switch.
  if (
    !freeDelivery &&
    values.scopeMode === "selected" &&
    values.categoryIds.length + values.brands.length > 0
  ) {
    blockers.push("scope");
  }
  if (!freeDelivery && !values.appliesToSaleItems) blockers.push("sale_items");
  if (values.customerEligibility !== "all") blockers.push("customers");
  if (values.oncePerCustomer) blockers.push("once_per_customer");
  return blockers;
}

/** The state of a code at Stripe, as a badge; nothing when the API answers none. */
export function StripeBadge({
  stripe,
}: {
  stripe: DiscountStripe | undefined;
}) {
  if (!stripe) return null;
  const meta = STRIPE_STANDING[stripeStanding(stripe)];
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

/** Stripe's reason inside a sentence: without the full stop it may end with. */
function reasonText(error: string): string {
  return error.trim().replace(/[.\s]+$/, "");
}

/** The box "Stripe checkout" on the page of a code. */
export function StripeCheckoutCard({ code }: { code: DiscountCode }) {
  const stripe = code.stripe;
  if (!stripe) return null;
  const standing = stripeStanding(stripe);
  return (
    <Card aria-label="Stripe checkout">
      <CardHeader title="Stripe checkout" description={STRIPE_HELP} />
      <CardBody className="flex flex-col items-start gap-2 text-13 text-ink-muted">
        <StripeBadge stripe={stripe} />
        {standing === "not_synced" ? (
          <p>
            Stripe could not be updated: {reasonText(stripe.error ?? "")}. The
            shop tries again automatically; the code works in the cart
            meanwhile.
          </p>
        ) : standing === "active" ? (
          <p>
            Customers can enter this code in the cart or on Stripe&apos;s
            payment page.
          </p>
        ) : standing === "waiting" ? (
          <p>
            Customers can enter this code on Stripe&apos;s payment page once it
            is active, has begun and has uses left.
          </p>
        ) : (
          <>
            <p>
              Customers enter this code in the cart. It cannot be typed on
              Stripe&apos;s payment page because:
            </p>
            <ul
              aria-label={`Why ${code.code} works in the cart only`}
              className="list-disc pl-5"
            >
              {stripe.blockers.map((blocker) => (
                <li key={blocker}>{blockerLine(blocker)}</li>
              ))}
            </ul>
          </>
        )}
        {stripe.syncedAt ? (
          <p className="text-xs text-ink-subtle">
            Last updated at Stripe: <DateTime value={stripe.syncedAt} />
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}
