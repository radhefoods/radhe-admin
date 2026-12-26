// How an order was paid, and the card networks of the shop, in the words
// of the panel (11). The API passes on what Stripe names: a name the panel
// does not know is shown as Stripe has it.

const METHODS = new Map([
  ["card", "Card"],
  ["paypal", "PayPal"],
  ["klarna", "Klarna"],
]);

const WALLETS = new Map([
  ["apple_pay", "Apple Pay"],
  ["google_pay", "Google Pay"],
  // Stripe's own wallet (since 2026-12-26).
  ["link", "Link"],
]);

const CARD_BRANDS = new Map([
  ["visa", "Visa"],
  ["mastercard", "Mastercard"],
  ["amex", "American Express"],
]);

/**
 * The way an order was paid: the wallet when the card payment came from
 * Apple Pay, Google Pay or Link, else the way of paying. `null` while nothing was
 * paid.
 * @param method `payment.method`, as Stripe names it
 * @param wallet `payment.wallet`; an API from before 2026-12-25 answers none
 */
export function paymentMethodLabel(
  method: string | null | undefined,
  wallet?: string | null,
): string | null {
  const walletLabel = wallet ? WALLETS.get(wallet) : undefined;
  if (walletLabel) return walletLabel;
  if (!method) return null;
  return METHODS.get(method) ?? method;
}

/** A card network of `brands`: "Visa", "American Express". */
export function cardBrandLabel(brand: string): string {
  return CARD_BRANDS.get(brand) ?? brand;
}
