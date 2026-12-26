# Routes

Every page of the panel. Addresses are defined once in `src/lib/routes.ts` and checked by the compiler (`typedRoutes`); a page file lives under `src/app` and renders one view from `src/features`. The "Permission" column is the gate around the whole view (`RequirePermission`); actions inside a page have their own, listed in each feature document and in [permissions](../security/permissions.md).

## Outside the shell: `src/app/(auth)`

| Address            | View (`src/features/…`)            | Notes                                              |
| ------------------ | ---------------------------------- | -------------------------------------------------- |
| `/sign-in`         | `auth/sign-in-view`                | Email and password, authenticator code, first-time setup. `?returnTo=` brings the admin back. |
| `/change-password` | `auth/change-password-view`        | The forced change after a first sign-in or a reset. |

Feature: [sign-in and profile](../features/sign-in-and-profile.md).

## Inside the shell: `src/app/(panel)`

| Address                               | View (`src/features/…`)                | Permission           | Feature document |
| ------------------------------------- | -------------------------------------- | -------------------- | ---------------- |
| `/`                                   | `today/today-view` (tabs Decisions, Analytics) | `orders.read`; the Analytics tab `analytics.read` | [dashboard](../features/dashboard.md) |
| `/orders`, `/orders/[id]`             | `orders/orders-view`, `orders/order-view` | `orders.read`     | [orders](../features/orders.md) |
| `/fulfilment`                         | `fulfilment/fulfilment-view`           | `orders.read`        | [fulfilment tracker](../features/fulfilment-tracker.md) |
| `/returns`, `/returns/[id]`           | `returns/returns-view`, `returns/return-view` | `orders.read` | [returns](../features/returns.md) |
| `/issues`, `/issues/[id]`             | `issues/issues-view`, `issues/issue-view` | `orders.read`     | [problem reports](../features/problem-reports.md) |
| `/withdrawals`                        | `withdrawals/withdrawals-view`         | `orders.read`        | [withdrawals](../features/withdrawals.md) |
| `/shopping-carts`, `/active`, `/inactive`, `/abandoned`, `/converted`, `/recovered` | `carts/carts-view` (one view, the status preset by the page) | `carts.read` | [shopping carts](../features/shopping-carts.md) |
| `/shopping-carts/analytics`, `/shopping-carts/[id]` | `carts/cart-analytics-view`, `carts/cart-view` | `carts.read` | same |
| `/quotations`, `/quotations/[id]`     | `quotations/quotations-view`, `quotations/quotation-view` | `quotations.read` | [quotations](../features/quotations.md) |
| `/wholesale/products`, `/new`, `/[id]` | `wholesale/products-view`, `product-new-view`, `product-view` | `wholesale.read` (`new`: `wholesale.manage`) | [wholesale catalogue](../features/wholesale-catalogue.md) |
| `/wholesale/categories`, `/new`, `/[id]` | `wholesale/categories-view`, `category-view` | `wholesale.read` (`new`: `wholesale.manage`) | same |
| `/payments`                           | `payments/payments-view`               | `payments.read`      | [payments, refunds, invoices](../features/payments-refunds-invoices.md) |
| `/payments/refunds`, `/[id]`          | `payments/refunds`                     | `payments.read`      | same |
| `/payments/invoices`, `/[id]`         | `payments/invoices`                    | `payments.read`      | same |
| `/customers`, `/customers/[id]`       | `customers/customers-view`, `customer-view` | `customers.read` | [customers](../features/customers.md) |
| `/referrals`                          | `referrals/referrals-view`             | `customers.read`     | [referrals](../features/referrals.md) |
| `/reviews`, `/reviews/[id]`           | `reviews/reviews-view`, `review-view`  | `reviews.read`       | [reviews](../features/reviews.md) |
| `/trustpilot`                         | `trustpilot/trustpilot-view`           | `reviews.read`       | [Trustpilot](../features/trustpilot.md) |
| `/rewards`, `/rewards/accounts/[customerId]` | `rewards/rewards-view`, `reward-account-view` | `rewards.read` | [rewards](../features/rewards.md) |
| `/catalogue/products`, `/new`, `/[id]` | `catalogue/products-view`, `product-new-view`, `product-view` | `catalog.read` (`new`: `catalog.manage`) | [products](../features/products.md) |
| `/catalogue/categories`               | `catalogue/categories-view`            | `catalog.read`       | [categories](../features/categories.md) |
| `/catalogue/categories/[id]/products` | `catalogue/category-products-view`     | `catalog.read`       | same |
| `/catalogue/categories/[id]/description` | `catalogue/category-description-view` | `catalog.read` (changing: `catalog.manage`) | same |
| `/catalogue/search-synonyms`          | `search-synonyms/synonyms-view`        | `catalog.read`       | [search synonyms](../features/search-synonyms.md) |
| `/catalogue/banners`                  | `banners/banners-view`                 | `catalog.read`       | [banners](../features/banners.md) |
| `/catalogue/homepage`                 | `homepage/homepage-view`               | `catalog.read`       | [homepage](../features/homepage.md) |
| `/catalogue/discounts`, `/new`, `/[id]` | `discounts/discounts-view`, `discount-view` | `discounts.read` (`new`: `discounts.manage`) | [discount codes](../features/discount-codes.md) |
| `/catalogue/automatic-discounts`, `/new`, `/[id]` | `automatic-discounts/rules-view`, `rule-view` | `discounts.read` (`new`: `discounts.manage`) | [automatic discounts](../features/automatic-discounts.md) |
| `/content/blog`, `/new`, `/[id]`, `/categories` | `blog/posts-view`, `post-new-view`, `post-view`, `categories-view` | `content.read` (`new`: `content.manage`) | [blog](../features/blog.md) |
| `/content/faq`                        | `faq/faq-view`                         | `content.read`       | [FAQ](../features/faq.md) |
| `/communication/notifications`, `/[id]` | `notifications/notifications-view`, `notification-view` | `notifications.read` | [notifications](../features/notifications.md) |
| `/communication/emails`, `/[id]`      | `emails/emails-view` (with `emails/email-settings` on its tab "Email Settings"), `email-view` | `notifications.read` (writing: `notifications.manage`; saving the email settings: `settings.manage`) | [email composer](../features/email-composer.md) |
| `/communication/announcements`, `/new`, `/[id]` | `announcements/announcements-view`, `announcement-compose-view`, `announcement-view` | `notifications.read` (`new`: `notifications.manage`) | [announcements](../features/announcements.md) |
| `/communication/back-in-stock`        | `stock-alerts/back-in-stock-view`      | `notifications.read` | [back in stock](../features/back-in-stock.md) |
| `/communication/newsletter`           | `newsletter/newsletter-view`           | `notifications.read` | [newsletter](../features/newsletter.md) |
| `/billing`, `/billing/documents`, `/new`, `/[id]`, `/[id]/edit`, `/billing/contacts`, `/new`, `/[id]`, `/billing/entries`, `/new`, `/[id]`, `/[id]/edit`, `/billing/webshop`, `/register`, `/vat-returns`, `/vat-returns/[period]`, `/reports`, `/settings`, `/audit` | the views under `src/features/billing/` (see the feature document) | `billing.read`, checked once by the frame of the area (`billing/frame.tsx`); the forms need `billing.manage` | [billing and accounting](../features/billing.md) |
| `/settings`                           | `settings/settings-index` (sends the admin to the first tab the role may open) | `settings.read` | [shop settings](../features/shop-settings.md) |
| `/settings/company`, `/shipping`, `/delivery-fee`, `/orders`, `/payments`, `/footer` | `settings/company-section`, `shipping-section`, `delivery-fee-section`, `orders-section`, `payments-section`, `footer-section` | gated by the settings frame (`settings.read`) | same, and [shipping](../features/shipping.md) |
| `/settings/pricing`                   | `settings/pricing-section`             | `catalog.read`       | [pricing and supplier](../features/pricing-and-supplier.md) |
| `/settings/order-costs`               | `settings/order-costs-section`         | `finance.read`       | [order costs and profit](../features/order-costs-and-profit.md) |
| `/settings/cookie-consent`            | `settings/cookie-consent-section`      | `settings.read`      | [cookie consent](../features/cookie-consent.md) |
| `/settings/shopping-carts`            | `settings/shopping-carts-section`      | `carts.read`         | [shopping carts](../features/shopping-carts.md) |
| `/settings/email-senders`             | (a redirect to `/communication/emails?tab=settings`, where the senders and the signature are since 25 December 2026) | none | [email composer](../features/email-composer.md) |
| `/settings/legal`, `/settings/legal/[id]` | `legal/legal-view`, `legal-document-view` | `legal.read`    | [legal texts](../features/legal-texts.md) |
| `/settings/team`                      | `team/team-view`                       | `admin_users.read`   | [team and roles](../features/team-and-roles.md) |
| `/settings/roles`                     | `roles/roles-view`                     | `roles.read`         | same |
| `/profile`                            | `profile/profile-view`                 | any signed-in admin  | [sign-in and profile](../features/sign-in-and-profile.md) |
| `/styleguide`                         | `styleguide/styleguide-view`           | any signed-in admin  | [design system](../design-system/README.md) |

The ten settings pages (and the temporary email-testing page) under `src/app/(panel)/settings/(shop)/` share `layout.tsx`, which renders the settings frame with its tabs (`src/features/settings/settings-frame.tsx`).

## Special files

| File                              | Role                                                                    |
| --------------------------------- | ----------------------------------------------------------------------- |
| `src/app/layout.tsx`              | Root layout: font, theme script with the nonce, providers.              |
| `src/app/(auth)/layout.tsx`       | The frame of the sign-in pages.                                         |
| `src/app/(panel)/layout.tsx`      | `PanelGate`: splash, redirect to sign-in, the app shell.                |
| `src/app/(panel)/error.tsx`, `src/app/error.tsx`, `src/app/global-error.tsx` | Crash screens. |
| `src/app/not-found.tsx`           | Unknown address.                                                        |
| `src/app/robots.ts`               | Tells every crawler to stay out.                                        |
| `src/app/icon.png`, `apple-icon.png` | Icons.                                                               |
| `src/proxy.ts`                    | Content security policy per request. Not for access control.           |

There are no API routes, server actions or route handlers in the panel.

## Adding a page

1. Add the address to `src/lib/routes.ts`.
2. Add `src/app/(panel)/…/page.tsx` that sets `metadata.title` and renders the view.
3. Wrap the view in `RequirePermission`.
4. If it belongs in the sidebar, add it to `src/components/shell/nav.ts` with its permission ([navigation](../design-system/navigation.md)).
5. Document it: a feature document, a row here, and a row in the [index](../README.md).
