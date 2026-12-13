# Archive

Documents that are done. They are kept so that the history of a feature can be read; **they are never the source of a fact**. What the panel does is in [`../features/`](../features/), why in [`DECISIONS.md`](../../DECISIONS.md).

## `prompts/`: implementation briefs

The briefs the panel was built from, each written for one piece of work. They say "build this", in the future tense, and some of what they ask was decided differently or is not built; the feature document says which.

| File                                         | Brief for                                                        | Outcome |
| -------------------------------------------- | ---------------------------------------------------------------- | ------- |
| `2026-10-migration-to-stock-and-checkout.md` | The move to a shop that sells from stock and is paid at checkout | Built |
| `2026-10-discount-codes.md`                  | Discount codes                                                   | Built: [discount codes](../features/discount-codes.md) |
| `2026-11-customer-accounts.md`               | Guests, closed accounts, referrals, reviews, problem reports     | Built; reviews later became order reviews: [customers](../features/customers.md), [reviews](../features/reviews.md), [problem reports](../features/problem-reports.md) |
| `2026-11-supply-pricing-images.md`           | Pictures per pack size, pricing settings, buying price and price rule, the supplier file (seven steps) | **Partly built**; see [pricing and supplier](../features/pricing-and-supplier.md) |
| `2026-11-sku-price-rule.md`                  | A price rule per pack size                                       | Built: [pricing and supplier](../features/pricing-and-supplier.md) |
| `2026-11-order-profit.md`                    | Order costs and the profit of an order                           | Built: [order costs and profit](../features/order-costs-and-profit.md) |
| `2026-11-legal-pages.md`                     | Six legal pages                                                  | Built: [legal texts](../features/legal-texts.md) |
| `2026-11-fulfilment-returns.md`              | The Fulfilment & Returns tracker                                 | Built: [fulfilment tracker](../features/fulfilment-tracker.md) |
| `2026-11-box-based-shipping.md`              | Box-based shipping                                               | Built: [shipping](../features/shipping.md) |
| `2026-11-stock-alerts-and-trustpilot.md`     | Back-in-stock emails and Trustpilot                              | Built: [back in stock](../features/back-in-stock.md), [Trustpilot](../features/trustpilot.md) |
| `2026-12-shipping-discounts-packing-list.md` | Simpler shipping (a pack weighs its pack size), the wording of discount code uses, the packing list | Built: [shipping](../features/shipping.md), [discount codes](../features/discount-codes.md), [orders](../features/orders.md) |
| `2026-12-email-testing-delivery-notify-me.md` | Email testing (temporary), the delivery of an email, the new answers of back in stock, the line of the packing list viewer | Built on 2026-12-09; the outcome is at the end of the file: [shop settings](../features/shop-settings.md), [notifications](../features/notifications.md), [back in stock](../features/back-in-stock.md), [orders](../features/orders.md) |
| `2026-12-supplier-vat-three-decimals.md` | Three decimals for the VAT of the supplier of an order line, rounded once for the order | Built on 2026-12-10; the outcome is at the end of the file: [order costs and profit](../features/order-costs-and-profit.md) |
| `2026-12-tax-accounting.md` | The menu Tax & Accounting with 18 sections, for the owner and tax advisers only | Built on 2026-12-13; the outcome is at the end of the file: [Tax & Accounting](../features/tax-accounting.md) |

The supply brief is the only one with work still open; it stays the reference for its remaining steps until they are built or dropped.
