# Shop settings

**Status:** Implemented
**API reference:** section 5 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) (and sections 31, 32 and 34 for three of the tabs) · backend rules: the specifications named with each tab below

The business rules of the shop that an admin sets without a developer: who the seller is, what delivery costs, how prices come about, what an order costs the shop, until when customers can cancel or return, and how long a payment page stays open. Each section is its own page with its own form and its own save button, because every `PUT` of the API replaces one group. A saved rule applies at once.

This document covers the frame, Company, Orders and returns, and Payments in full. Shipping rules, Delivery fee, Pricing & supplier and Order costs get one paragraph each and are documented in their own files.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/settings` | `src/app/(panel)/settings/page.tsx` | `SettingsIndex` | Nothing: it redirects to the first tab the admin may open |
| `/settings/company` | `src/app/(panel)/settings/(shop)/company/page.tsx` | `CompanySection` | The seller on invoices and in emails |
| `/settings/shipping` | `…/(shop)/shipping/page.tsx` | `ShippingSection` | The rules of delivery by the box, with a calculator |
| `/settings/delivery-fee` | `…/(shop)/delivery-fee/page.tsx` | `DeliveryFeeSection` | The flat delivery fee in tiers |
| `/settings/pricing` | `…/(shop)/pricing/page.tsx` | `PricingSection` | The price rule, the safety buffer, the brand list |
| `/settings/order-costs` | `…/(shop)/order-costs/page.tsx` | `OrderCostsSection` | What one order costs the shop |
| `/settings/orders` | `…/(shop)/orders/page.tsx` | `OrdersSection` | Cancellation rule, delivery method and estimate, return and report windows |
| `/settings/payments` | `…/(shop)/payments/page.tsx` | `PaymentsSection` | Connected services, minutes of the payment page |

All tabs share `src/app/(panel)/settings/(shop)/layout.tsx`, which renders `SettingsFrame`. Legal texts, Team and Roles sit in the same navigation group but are pages of their own: [`legal-texts.md`](legal-texts.md), [`team-and-roles.md`](team-and-roles.md).

## Permissions

The tabs and what opens each (`SETTINGS_SECTIONS` in `src/features/settings/settings-frame.tsx`), in the order they are shown:

| Tab | To see | To save |
| --- | ------ | ------- |
| Company | `settings.read` | `settings.manage` |
| Shipping rules | `settings.read` | `settings.manage` |
| Delivery fee | `settings.read` | `settings.manage` |
| Pricing & supplier | `catalog.read` | `catalog.manage` |
| Order costs | `finance.read` | `finance.manage` |
| Orders and returns | `settings.read` | `settings.manage` |
| Payments | `settings.read` | `settings.manage` |

- The navigation entry "Shop settings" is shown with `settings.read`, `catalog.read` or `finance.read` (`orWith` in `src/components/shell/nav.ts`).
- A tab is drawn only with its permission. An admin who may open none sees the permission notice for `settings.read`. An address whose tab the role does not include shows the notice for that tab's permission.
- `GET /v1/admin/settings` is asked only with `settings.read`. Pricing & supplier and Order costs load their own documents.
- Without the manage permission the fields are locked (`LockableFields`), the footer says "Your role can read the settings, not change them." and the save button stays visible and disabled with a hint.
- Two extras inside tabs: the weight warnings of Shipping rules need `catalog.read`; the pricing tab shows a link to the order costs with `finance.read`.

See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### The frame

One header ("Shop settings"), the tabs as links, and a warning that stays on every `settings.read` tab while `company.missingForInvoices` is not empty: "Invoices cannot be issued yet", naming what is missing, with a link to the company details. The Company tab carries a dot while it is incomplete. Every form follows the saved values when another admin saves and nothing was typed here (`useFollowSaved`), and keeps what was typed otherwise.

### Company

One form: company name, 1 to 5 address lines (add and remove), email, phone, website, VAT id, tax number, commercial register, logo address, footer of the invoice. Next to it "As customers read it" previews the seller as the form stands, including the logo loaded from the typed address. Saving sends the whole group. A changed form asks before the page is left.

### Orders and returns

Three cards, three endpoints, three save buttons:

1. **Cancellation by customers.** One of "While the order is confirmed", "Until the order is dispatched", "Never", each with its explanation (`CANCELLATION_RULES`).
2. **Delivery.** The method every new order gets (`radhe_delivery`, `dhl` or `hermes`; customers never choose) and the delivery estimate in words, in English and German. Orders that exist keep their method.
3. **Returns and problem reports.** The return window and the days to report a problem, both in days after delivery. 0 switches the function off, and the card warns about it.

### Payments

- **Connected services** (read only, from `settings.integrations`): Online payment (Stripe) and WhatsApp, each On or Off with what that means. They are set on the server, not in the panel.
- **Payments**: how many minutes a Stripe payment page stays open.

### The other tabs

**Shipping rules.** Delivery priced by the boxes an order needs: a switch "Box-based shipping", the goods value per free box (or no free delivery by order value), the maximum weight and the empty weight of a box, the fee per paid box in tiers, the estimate for pack sizes without a shipping weight, warnings about pack sizes without a weight or heavier than a box, and a calculator that asks the API for the delivery of a made-up order. The group belongs to `GET /settings` and is saved with `PUT /settings/shipping`. See [`shipping.md`](shipping.md).

**Delivery fee.** The flat fee by the value of the goods (VAT included), in 1 to 10 tiers, with a preview of what customers pay. While box-based shipping is on, a notice says these tiers are not charged; they stay saved and apply again when it is switched off. See [`shipping.md`](shipping.md).

**Pricing & supplier.** The price rule of the shop (fulfilment cost, other expenses in percent and per pack, markup) with a worked example, the safety buffer of the supplier's stock, the check before a product is activated, and the brand list that maps the supplier's prefixes to brands. Changing the rule is confirmed because prices are calculated again at once. It reads and writes `/v1/admin/supply/settings`. See [`pricing-and-supplier.md`](pricing-and-supplier.md).

**Order costs.** Delivery cost, packaging cost and other costs of one order, and the estimate of the payment fee (a percentage plus an amount per payment), all without VAT; the profit of an order is worked out with them. It reads and writes `/v1/admin/finance/settings`. See [`order-costs-and-profit.md`](order-costs-and-profit.md).

## Configurable business rules

| Business rule | Where it is set | Endpoint |
| ------------- | --------------- | -------- |
| Seller on invoices and in emails (name, address, contact, VAT id or tax number, register, logo, invoice footer) | Company | `PUT /v1/admin/settings/company` |
| Until when a customer can cancel a paid order | Orders and returns, "Cancellation by customers" | `PUT /v1/admin/settings/order-policy` |
| Delivery method of every new order | Orders and returns, "Delivery" | `PUT /v1/admin/settings/delivery` |
| Delivery estimate shown at checkout and in emails (English, German) | Orders and returns, "Delivery" | `PUT /v1/admin/settings/delivery` |
| Return window in days after delivery (0 = off) | Orders and returns, "Returns and problem reports" | `PUT /v1/admin/settings/return-policy` |
| Days to report a problem after delivery (0 = off) | Orders and returns, "Returns and problem reports" | `PUT /v1/admin/settings/return-policy` |
| Minutes a payment page stays open | Payments | `PUT /v1/admin/settings/payments` |
| Flat delivery fee by goods value | Delivery fee | `PUT /v1/admin/settings/delivery-fee` |
| Box-based shipping on or off, free box threshold, box weights, fee per paid box, weight estimates | Shipping rules | `PUT /v1/admin/settings/shipping` |
| Price rule (fulfilment cost, other expenses, markup), safety buffer, check before activation, brand list | Pricing & supplier | `PUT /v1/admin/supply/settings` |
| Delivery, packaging and other costs per order, payment fee estimate | Order costs | `PUT /v1/admin/finance/settings` |
| Stripe keys, WhatsApp credentials | Not in the panel: on the server; shown under Payments | none |

Rules set elsewhere in the panel (shipping weights, the price rule of a category or pack size, discount codes, reward rules, legal texts, roles) are in the documents of those features.

## Rules and calculations

Checked before sending:

| Field | Rule |
| ----- | ---- |
| Company name | Required, 120 characters |
| Address | 1 to 5 lines, each at most 120 characters; empty lines are dropped |
| Email | Required, an email address |
| Phone, tax number | 40 characters |
| Website | Optional, an `http` or `https` address |
| VAT id | Optional; spaces, dots and hyphens are removed and letters made upper-case, then two letters and 2 to 13 letters or digits |
| Commercial register | 160 characters |
| Logo | Optional, an `https` address (a link, not an upload) |
| Invoice footer | 1,000 characters |
| Delivery estimate | Both languages required, 1 to 120 characters each |
| Return window, problem report window | Whole days, 0 to 365 |
| Payment page | Whole minutes, 30 to 1440 |

Whether invoices can be issued (`missingForInvoices`: the name, the address, the email, a VAT id or a tax number) is decided by the API; the panel only names what is missing. Money in the other tabs is whole cents, weights whole grams: [`business-logic/money-vat-and-units.md`](../business-logic/money-vat-and-units.md).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/settings` | Every `settings.read` tab, the frame's warning | `api.settings.get` |
| `PUT /v1/admin/settings/company` | Company | `api.settings.putCompany` |
| `PUT /v1/admin/settings/order-policy` | Cancellation rule | `api.settings.putOrderPolicy` |
| `PUT /v1/admin/settings/delivery` | Method and estimate | `api.settings.putDelivery` |
| `PUT /v1/admin/settings/return-policy` | Both windows, in one body | `api.settings.putReturnPolicy` |
| `PUT /v1/admin/settings/payments` | Minutes of the payment page | `api.settings.putPayments` |
| `PUT /v1/admin/settings/delivery-fee` | Flat fee tiers | `api.settings.putDeliveryFee` |
| `PUT /v1/admin/settings/shipping` | Box rules | `api.settings.putShipping` |

Query key: `queryKeys.settings`. Every save puts the answered group into the cached settings and invalidates the key (`useSaveGroup` in `queries.ts`); the shipping rules also invalidate `queryKeys.shipping.weightsAll`. Errors: a field the API names is shown at that field (address lines are mapped from `addressLines.1` to the form's rows); anything else in the card's `FormError`. A load failure shows "The settings could not be loaded" with the request id and "Try again".

## Source files

| File | Role |
| ---- | ---- |
| `src/features/settings/settings-frame.tsx` | `SettingsFrame`, `SETTINGS_SECTIONS`, `firstSettingsSection`, `missingForInvoicesText`, `useCurrentSettings` |
| `src/features/settings/settings-index.tsx` | The redirect of `/settings` |
| `src/features/settings/settings-card.tsx` | `SettingsFormCard`, `SettingRow`, `LockableFields` |
| `src/features/settings/company-section.tsx` | Company form and preview |
| `src/features/settings/orders-section.tsx` | The three cards of Orders and returns |
| `src/features/settings/payments-section.tsx` | Connected services, payment page |
| `src/features/settings/shipping-section.tsx`, `delivery-fee-section.tsx`, `delivery-fee.ts`, `pricing-section.tsx`, `order-costs-section.tsx` | The other tabs (documented elsewhere) |
| `src/features/settings/queries.ts` | `useSettings`, the save mutations, `useFollowSaved` |
| `src/lib/api/endpoints/shop.ts` (`settingsApi`), `src/lib/api/types/settings.ts` | Endpoint functions and types |
| `src/features/settings/settings-flows.test.tsx`, `shipping-flows.test.tsx`, `delivery-fee.test.ts` | Component and unit tests |
| `e2e/shipping.spec.ts`, `e2e/accessibility.spec.ts`, `e2e/phone.spec.ts` | Browser tests that open the settings |
| `mocks/modules/shop.ts`, `mocks/modules/supply.ts`, `mocks/modules/finance.ts`, `mocks/modules/shipping.ts` | The mock API |

## Not built, limits and known gaps

- The logo is a typed address; the panel has no upload for it.
- Stripe and WhatsApp cannot be connected, tested or switched in the panel; the tab only reports the server's state. When `integrations` is missing from the answer, the card is not drawn.
- No history of who changed a setting and when; the API keeps none.
- The delivery methods are the fixed list of the API; none can be added.
- No currency, language, VAT rate, tax or opening-hours setting exists in the panel or in section 5 of the API.
- The save button of the third card of Orders and returns reads "Save the return window" although it saves both windows.
