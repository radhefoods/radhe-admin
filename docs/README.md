# Radhe Foods Admin: documentation

The documentation of the admin panel, the back office of the Radhe Foods shop (retail and wholesale). It describes what the code does today; the code is the source of truth. How to run the panel is in the root [`README.md`](../README.md).

## Start here

| If you want to…                              | Read                                                                 |
| -------------------------------------------- | -------------------------------------------------------------------- |
| Run the panel and the mock API               | [`../README.md`](../README.md)                                       |
| Deploy, release a change, or roll one back   | [Configuration and deployment](architecture/configuration-and-deployment.md) |
| Understand how the application is built      | [Architecture overview](architecture/overview.md)                    |
| Write code the way the project does          | [`../CONTRIBUTING.md`](../CONTRIBUTING.md)                           |
| Know why something is the way it is          | [`../DECISIONS.md`](../DECISIONS.md)                                 |
| Find the contract of an endpoint             | [API reference](api/admin-api-reference.md)                          |
| Know what is missing or broken               | [Known issues and gaps](development/known-issues.md)                 |
| Write or change a document                   | [Documentation standard](development/documentation-standard.md)      |
| Find a file that used to be in `doc/`        | [Where the old documents went](development/moved-files.md)           |

## Folder structure

```
docs/
├── README.md               this index
├── architecture/           how the application is put together
├── api/                    how the panel talks to the backend, and the backend's reference
├── security/               sign-in, sessions, permissions, headers, histories
├── design-system/          tokens, themes, components, navigation, patterns, accessibility
├── features/               one document per feature an admin uses
├── business-logic/         rules and calculations that span features
├── development/            testing, the mock API, the documentation standard, known issues
├── reference/backend/      the backend's feature specifications (copies from radhe-api)
└── archive/prompts/        implementation briefs that are done
```

## Status of every feature

**Implemented**: in the code, reachable, with tests. **Partial**: part of what the API or a brief describes is built. **Planned**: described, no screen yet. **Deprecated**: replaced. Definitions in the [documentation standard](development/documentation-standard.md).

### Start page and search

| Feature | Status | Document |
| ------- | ------ | -------- |
| Today: decisions that need a person | Implemented | [dashboard](features/dashboard.md) |
| Analytics: sales, orders, products, customers, discount codes, operations and where the orders go over a period | Implemented (the sections "Discount codes" and "Where the orders go" met only the mock API so far) | [dashboard](features/dashboard.md) |
| Search and command palette | Implemented | [global search](features/global-search.md) |

### Orders and after-sales

| Feature | Status | Document |
| ------- | ------ | -------- |
| Orders: list, bulk actions, status steps, dispatch and tracking, corrections, cancellation | Implemented | [orders](features/orders.md) |
| Returns: approve, decline, complete with restock | Implemented (no test of the decisions) | [returns](features/returns.md) |
| Problem reports after a delivery | Implemented | [problem reports](features/problem-reports.md) |
| Withdrawal declarations from the shop: the card on the order page, the list, linking a declaration to its order by hand, the decision of the shop (accept and settle, reject, complete) | Implemented (mock only) | [withdrawals](features/withdrawals.md) |
| Shopping Carts: every cart of the shop by status with its device, source and step, one cart with its visit and history, Cart Analytics with the analysis of the visit, the periods in the Shop Settings, the reminder emails of abandoned carts (settings, preview, test, "Send reminder", figures) | Implemented (met only the mock API so far; not seen in a browser) | [shopping carts](features/shopping-carts.md) |
| Fulfilment & Returns tracker, adjustments and their history, CSV export | Implemented | [fulfilment tracker](features/fulfilment-tracker.md) |
| Payments, Stripe and manual refunds, invoices and credit notes | Implemented | [payments, refunds, invoices](features/payments-refunds-invoices.md) |
| Billing & Accounting: invoices, quotations and delivery notes written by hand, contacts, expenses and income, the VAT return, the invoice register, reports and exports, in German and English | Implemented (met only the mock API so far; not seen in a browser) | [billing and accounting](features/billing.md) |
| Order costs and the profit of an order (Model B) | Implemented | [order costs and profit](features/order-costs-and-profit.md) |
| Profit across orders (report, list, dashboard) | Not built; the API offers none | [known issues](development/known-issues.md) |

### Retail catalogue

| Feature | Status | Document |
| ------- | ------ | -------- |
| Products, pack sizes (variants, SKUs), stock and its ledger, price history, pictures per pack size | Partial (the check before activation is not handled) | [products](features/products.md) |
| Categories, their order, the product order per category, listing views, the long description in English and German | Implemented (the long description met only the mock API so far) | [categories](features/categories.md) |
| Import and export of categories and products (CSV, Excel) | Implemented | [catalogue import and export](features/catalogue-import-export.md) |
| Buying prices, price rules per shop, category, product and pack size (Model A), pricing settings | Partial | [pricing and supplier](features/pricing-and-supplier.md) |
| Supplier CSV Import (stepper, history with "Take back", review list) and Supplier Price Changes | Implemented (met only the mock API so far) | [supplier import](features/supplier-import.md) |
| Merging two products, the readiness checklist before activation | **Planned** (the backend has the endpoints) | [pricing and supplier](features/pricing-and-supplier.md) |
| Check before activation on the product page | **Planned** (step 4) | [products](features/products.md) |
| Box-based shipping rules with calculator, the flat delivery fee | Implemented (met only the mock API so far) | [shipping](features/shipping.md) |
| Search synonyms: the groups of names the search of the shop treats as one | Implemented (met only the mock API so far) | [search synonyms](features/search-synonyms.md) |
| Homepage banners | Implemented | [banners](features/banners.md) |
| Homepage sections: products, categories or brands in an order, picked by hand or following the catalogue, each as one row or a full grid, with a switch for the page and a preview | Implemented (met only the mock API so far) | [homepage](features/homepage.md) |
| Discount codes, including free delivery, codes for some categories and brands, customer eligibility, and where a code can be entered (cart, or cart and Stripe's payment page) | Implemented (the scope, the customer eligibility and the code at Stripe met only the mock API so far) | [discount codes](features/discount-codes.md) |
| Automatic discounts: rules that reduce the prices of brands and categories without a code, with a preview | Implemented (met only the mock API so far) | [automatic discounts](features/automatic-discounts.md) |
| Brand management | Not built; `brand` is a text field of a product | [products](features/products.md) |
| Copy a product | Not used by decision | [`DECISIONS.md`](../DECISIONS.md) |

### Wholesale

| Feature | Status | Document |
| ------- | ------ | -------- |
| Wholesale categories, products, SKUs with cartons, stock ledger, pictures, copy from retail, sheets | Implemented | [wholesale catalogue](features/wholesale-catalogue.md) |
| Quotations: prices per carton, send, accept, decline, PDF, emails | Implemented | [quotations](features/quotations.md) |

### Customers and loyalty

| Feature | Status | Document |
| ------- | ------ | -------- |
| Customers, guests, closed accounts, block and unblock | Implemented | [customers](features/customers.md) |
| Referrals | Implemented (a read-only list, as the API offers) | [referrals](features/referrals.md) |
| Order reviews: publish, reject, answer, delete | Implemented | [reviews](features/reviews.md) |
| Product reviews | **Deprecated**: replaced by order reviews on 2 November 2026; no code left | [reviews](features/reviews.md) |
| Points & Rewards: rules, accounts, adjustments, ledger | Implemented | [rewards](features/rewards.md) |

### Content and communication

| Feature | Status | Document |
| ------- | ------ | -------- |
| Blog: posts, categories, tags, publishing and scheduling | Implemented | [blog](features/blog.md) |
| FAQ | Implemented | [FAQ](features/faq.md) |
| Message log (email, WhatsApp), retry and cancel | Implemented | [notifications](features/notifications.md) |
| Email composer: an email to customers with drafts, preview, test email, attachments and pictures, the history with the status of every message, senders and signature on the tab "Email Settings" of the Emails page, the card on the customer page | Implemented (mock only) | [email composer](features/email-composer.md) |
| Announcements with preview and recipient counts | Implemented | [announcements](features/announcements.md) |
| Back-in-stock emails ("Notify me"): demand per pack size, requests, rules, "Notify now" | Implemented (met only the mock API so far) | [back in stock](features/back-in-stock.md) |
| Newsletter: everybody who said yes (addresses without an account and customers) with the subscription source, the consent records (read only), the switch of the sign-up, "Unsubscribe", "Delete" | Implemented (met only the mock API so far) | [newsletter](features/newsletter.md) |
| AI Chatbot: the settings of the AI assistant of the shop with its state and main switch, the fixed rules and everything the model is told, a test chat, the conversations of customers with one conversation and "Delete", the figures of a period with the budget | Implemented (met only the mock API so far) | [AI chatbot](features/ai-chatbot.md) |

### Settings and access

| Feature | Status | Document |
| ------- | ------ | -------- |
| Shop settings: company, orders and returns, payments, the footer of the shop (social media links, contact, opening times) | Implemented | [shop settings](features/shop-settings.md) |
| Cookie consent: what the banner of the shop asks, asking every visitor again, how visitors decided, the records of a consent ID | Implemented (met only the mock API so far; not seen in a browser) | [cookie consent](features/cookie-consent.md) |
| Legal texts: seven pages (with the statutory liability for defects, the accessibility statement and the cookie policy), versions and their history (draft, active, archived), comparing and downloading a version, publishing, and publishing the prepared legal texts with one button | Implemented (the history met only the mock API so far) | [legal texts](features/legal-texts.md) |
| Team, roles and the permission matrix | Implemented | [team and roles](features/team-and-roles.md) |
| Sign-in with authenticator, first-time setup, profile | Implemented | [sign-in and profile](features/sign-in-and-profile.md) |
| A general audit log of admin actions | Not built; histories of single records only | [audit and history](security/audit-and-history.md) |

## Business logic

| Document | Content |
| -------- | ------- |
| [Money, VAT and units](business-logic/money-vat-and-units.md) | Whole cents, VAT rates, whole grams, German time; where the panel calculates a preview and why the API's figure counts |
| [Order lifecycle](business-logic/order-lifecycle.md) | Order and payment statuses, who moves them, cancellation, corrections, returns, problem reports, refunds and credit notes |
| [Pricing and profit](business-logic/pricing-and-profit.md) | From buying price to selling price (Model A), the levels of a price rule, the profit of an order (Model B) |
| [Delivery and shipping](business-logic/delivery-and-shipping.md) | The flat delivery fee and box-based shipping, weights, parcels, free-delivery codes |
| [Discounts and rewards](business-logic/discounts-and-rewards.md) | How a code is applied, its uses, coins: earning, redeeming, expiry; referrals |

## Architecture

| Document | Content |
| -------- | ------- |
| [Overview](architecture/overview.md) | Stack, folder structure, rendering, state, the principles of the code |
| [Routes](architecture/routes.md) | Every page with its view, permission and feature document; layouts and special files |
| [State and data](architecture/state-and-data.md) | The query client, reads, writes and invalidation, filters in the address, forms |
| [Configuration and deployment](architecture/configuration-and-deployment.md) | Environment variables, build configuration, scripts, performance; **deployment on Hostinger (primary), Vercel and Oracle Cloud**: branches, settings per platform, the server setup, CI/CD, DNS, rolling back, troubleshooting |

## API integration

| Document | Content |
| -------- | ------- |
| [API integration guide](api/README.md) | Transport, session, errors, caching, uploads and files, pagination |
| [Endpoints the panel calls](api/endpoints.md) | All 260 calls: function, method, path |
| [API reference](api/admin-api-reference.md) | The backend's reference (copy). The authority for the contract |

## Security and permissions

| Document | Content |
| -------- | ------- |
| [Authentication and sessions](security/authentication.md) | Cookies, sign-in steps, session states, renewal, how a session ends |
| [Roles, permissions and protected pages](security/permissions.md) | The 18 resources and 35 permissions, how the interface is gated, protected routes |
| [Headers and content security policy](security/headers-and-csp.md) | Every header and directive, other measures in the code |
| [Audit and history](security/audit-and-history.md) | Which histories exist, and that there is no general audit log |

## Design system

| Document | Content |
| -------- | ------- |
| [Overview](design-system/README.md) | Principles, and `/styleguide` in the panel |
| [Tokens and themes](design-system/tokens-and-themes.md) | Colours, light and dark, typography, radii, shadows, glass, animations |
| [Components](design-system/components.md) | The reusable parts with their props: buttons, fields, tables, filters, dialogs, badges, icons |
| [Navigation](design-system/navigation.md) | Sidebar, top bar, command palette, page header, shortcuts, the full navigation table |
| [Patterns](design-system/patterns.md) | List pages, record pages, forms, confirmations, loading, empty and error states |
| [Accessibility](design-system/accessibility.md) | What the code follows, what axe checks, what needs a person |

## Development

| Document | Content |
| -------- | ------- |
| [Testing](development/testing.md) | The three kinds of tests, helpers, commands |
| [Mock API](development/mock-api.md) | Structure, switches, demo admins, control endpoints |
| [Documentation standard](development/documentation-standard.md) | How documents are written and kept current |
| [Feature template](development/feature-template.md) | The sections of a feature document |
| [Known issues and gaps](development/known-issues.md) | Not built, defects, unused code, stale comments, what was not verified |
| [Where the old documents went](development/moved-files.md) | Old `doc/` paths and their new places |

## Reference and archive

| Folder | Content |
| ------ | ------- |
| [`reference/backend/`](reference/backend/README.md) | 31 documents of the backend, copied from `radhe-api` (four of them new on 2026-12-09: `email-testing.md`, `notifications.md`, `invoices.md`, `aws-ses-setup.md`; three since: `search.md`, `automatic-discounts.md`, `billing.md`). They describe the backend, not what the panel has built |
| [`archive/prompts/`](archive/README.md) | The thirteen implementation briefs, with the outcome of each |
