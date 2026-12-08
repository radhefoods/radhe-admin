# Where the old documents went

On 25 November 2026 the folder `doc/` became `docs/` and its files were renamed and sorted. Nothing was rewritten in the moved files; git records every move as a rename, so `git log --follow` shows the history.

**Comments in the code still name the old paths.** The reorganisation was a documentation task and did not touch application code. 60 comments in 57 files under `src/`, `mocks/` and `e2e/` cite a `doc/…` path; use this table to find the file. Updating those comments is listed in [known issues](known-issues.md) as a follow-up.

| Old path | New path | Citations in code comments |
| -------- | -------- | -------------------------- |
| `doc/ADMIN_API_DOCUMENTATION.md` | `docs/api/admin-api-reference.md` | 3 |
| `doc/ARCHITECTURE.md` | `docs/reference/backend/platform-architecture.md` | 0 |
| `doc/ANALYTICS.md` | `docs/reference/backend/analytics.md` | 3 |
| `doc/BANNERS.md` | `docs/reference/backend/banners.md` | 4 |
| `doc/BLOG.md` | `docs/reference/backend/blog.md` | 2 |
| `doc/BOX_BASED_SHIPPING_ADMIN_INTEGRATION.md` | `docs/reference/backend/box-based-shipping-admin-integration.md` | 1 |
| `doc/BOX_BASED_SHIPPING.md` | `docs/reference/backend/box-based-shipping.md` | 4 |
| `doc/CSV_IMPORT_EXPORT.md` | `docs/reference/backend/csv-import-export.md` | 0 |
| `doc/CUSTOMER_ACCOUNTS.md` | `docs/reference/backend/customer-accounts.md` | 3 |
| `doc/DISCOUNT_CODES.md` | `docs/reference/backend/discount-codes.md` | 2 |
| `doc/FAQ.md` | `docs/reference/backend/faq.md` | 2 |
| `doc/FULFILMENT_RETURNS.md` | `docs/reference/backend/fulfilment-returns.md` | 4 |
| `doc/LEGAL_PAGES.md` | `docs/reference/backend/legal-pages.md` | 1 |
| `doc/ORDER_PROFIT.md` | `docs/reference/backend/order-profit.md` | 4 |
| `doc/ORDER_REVIEWS.md` | `docs/reference/backend/order-reviews.md` | 2 |
| `doc/PRODUCT_DISPLAY_ORDER.md` | `docs/reference/backend/product-display-order.md` | 2 |
| `doc/QUOTATIONS.md` | `docs/reference/backend/quotations.md` | 3 |
| `doc/REWARDS.md` | `docs/reference/backend/rewards.md` | 2 |
| `doc/SUPPLIER_IMPORT.md` | `docs/reference/backend/supplier-import.md` | 6 |
| `doc/VARIANT_IMAGES.md` | `docs/reference/backend/variant-images.md` | 8 |
| `doc/WHOLESALE_CATALOG.md` | `docs/reference/backend/wholesale-catalog.md` | 4 |
| `doc/PROMPT_ADMIN_PANEL.md` | `docs/archive/prompts/2026-10-migration-to-stock-and-checkout.md` | 0 |
| `doc/ADMIN_PANEL_DISCOUNTS_AGENT_PROMPT.md` | `docs/archive/prompts/2026-10-discount-codes.md` | 0 |
| `doc/ADMIN_PANEL_CUSTOMERS_AGENT_PROMPT.md` | `docs/archive/prompts/2026-11-customer-accounts.md` | 0 |
| `doc/ADMIN_PANEL_SUPPLY_PRICING_IMAGES_AGENT_PROMPT.md` | `docs/archive/prompts/2026-11-supply-pricing-images.md` | 0 |
| `doc/ADMIN_PANEL_SKU_PRICE_RULE_AGENT_PROMPT.md` | `docs/archive/prompts/2026-11-sku-price-rule.md` | 0 |
| `doc/ADMIN_PANEL_ORDER_PROFIT_AGENT_PROMPT.md` | `docs/archive/prompts/2026-11-order-profit.md` | 0 |
| `doc/ADMIN_PANEL_LEGAL_PAGES_AGENT_PROMPT.md` | `docs/archive/prompts/2026-11-legal-pages.md` | 0 |
| `doc/ADMIN_PANEL_FULFILMENT_RETURNS_AGENT_PROMPT.md` | `docs/archive/prompts/2026-11-fulfilment-returns.md` | 0 |
| `doc/ADMIN_PANEL_BOX_SHIPPING_AGENT_PROMPT.md` | `docs/archive/prompts/2026-11-box-based-shipping.md` | 0 |
| `doc/examples/*.csv` (four files) | removed; the example sheets are `public/templates/*.csv` | 0 |

## The example sheets

`doc/examples/` held four CSV files. Three were byte for byte the same as the files in `public/templates/`, which the import dialogs offer for download. The fourth, `products-example.csv`, was an older version: the one in `public/templates/` had the two newer columns `shipping_weight_kg` and `ships_separately` (the first was removed on 8 December 2026). Nothing in the code read `doc/examples/`, so the folder was removed and `public/templates/` is the one place.

## Section numbers

Comments such as "(33)" or "section 8" in the code refer to sections of the API reference, now `docs/api/admin-api-reference.md`. The numbers did not change.
