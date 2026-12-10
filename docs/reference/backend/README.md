# Backend specifications (copies)

These documents were written in `radhe-api` and copied here so that whoever works on the panel can read the rule behind a screen without the other repository. **They are not edited here.** They describe the backend, are written for several readers (the panel, the website, the owner), and are not a description of what the panel has built: for that, read [`../../features/`](../../features/).

Where a copy and the code of the panel disagree about the panel, the code is right. Where a copy and the backend disagree, the backend (and its current document) is right and the copy is refreshed.

| File here                                 | Subject                                                       | Now in `radhe-api` as                          |
| ----------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------- |
| `platform-architecture.md`                | Modules, data model, status models, key flows of the platform | `docs/architecture/*.md`                       |
| `analytics.md`                            | The figures of the start page                                 | `docs/features/dashboard.md`                   |
| `aws-ses-setup.md`                        | Amazon SES on the server, step by step; "Delivery reports": why `delivery` of an email is `null` where they are not set up | `docs/setup/aws-ses.md`                        |
| `banners.md`                              | Homepage banners                                              | `docs/features/banners.md`                     |
| `blog.md`                                 | The blog                                                      | `docs/features/blog.md`                        |
| `box-based-shipping.md`                   | Delivery priced by the box: the rules and the calculation     | `docs/features/shipping/README.md`             |
| `box-based-shipping-admin-integration.md` | The same, for the panel                                       | `docs/features/shipping/admin-panel.md`        |
| `csv-import-export.md`                    | The catalogue sheets                                          | `docs/features/catalogue-import-export.md`     |
| `customer-accounts.md`                    | Guests, sign-up, closed accounts, wishlists, referrals, problem reports. Its section 8 (product reviews) is replaced by `order-reviews.md` | `docs/features/customer-accounts.md`, `referrals.md`, `problem-reports.md`, `wishlist.md` |
| `discount-codes.md`                       | Discount codes                                                | `docs/features/discount-codes.md`              |
| `email-testing.md`                        | Email testing (temporary): the rules, the three calls, the section of the Shop Settings, how it is removed | `docs/features/email-testing.md`               |
| `faq.md`                                  | The FAQ                                                       | `docs/features/faq.md`                         |
| `fulfilment-returns.md`                   | The Fulfilment & Returns tracker                              | `docs/features/fulfilment-tracker.md`          |
| `invoices.md`                             | Invoices and credit notes; section 2: what the PDF shows      | `docs/features/invoices.md`                    |
| `legal-pages.md`                          | The six legal pages                                           | `docs/features/legal-pages.md`                 |
| `order-profit.md`                         | Order costs and profit                                        | `docs/features/order-profit.md`                |
| `notifications.md`                        | Messages to customers: the queue, what `sent` means, the delivery of an email (`delivery`), pictures in an email, how an email looks | `docs/features/notifications.md`               |
| `order-reviews.md`                        | Order reviews                                                 | `docs/features/order-reviews.md`               |
| `orders.md`                               | Orders: what an order holds, its statuses, and the packing list PDF with its total weight (section 3.1) | `docs/features/orders.md`                      |
| `product-display-order.md`                | Product order per category, listing views                     | `docs/features/product-display-order.md`       |
| `quotations.md`                           | Wholesale quotations                                          | `docs/features/quotations.md`                  |
| `rewards.md`                              | Points and rewards                                            | `docs/features/rewards.md`                     |
| `stock-alerts.md`                         | Back-in-stock emails: the rules, when a request counts as told, the statuses, the API, the screens | `docs/features/stock-alerts.md`                |
| `supplier-import.md`                      | The supplier file, buying prices, the price rule              | `docs/features/supplier-import-and-pricing.md` |
| `trustpilot.md`                           | Trustpilot: who is invited, sending, the figures, the API, the screens | `docs/features/trustpilot.md`                  |
| `trustpilot-setup.md`                     | Setting the Trustpilot account up on the server, step by step  | `docs/setup/trustpilot.md`                     |
| `variant-images.md`                       | Pictures per pack size, the check before activation           | `docs/features/product-images.md`              |
| `wholesale-catalog.md`                    | The wholesale catalogue                                       | `docs/features/wholesale-catalogue.md`         |

The API reference itself is [`../../api/admin-api-reference.md`](../../api/admin-api-reference.md) (`docs/api/admin-api.md` in `radhe-api`).

## How current the copies are

- `order-profit.md` and `admin-api-reference.md` were copied again on 10 December 2026 from the working tree of `radhe-api` on top of commit `1ba2888` (the changes were not committed there yet). What changed for the panel: the VAT of the supplier of an order is rounded once, for the order; `supplierVat`, `supplierPayment` and `netVat` of a line carry a tenth of a cent (`16.4` is 0.164 €), and `vat.supplier` can differ from the sum of the lines by less than a cent (`order-profit.md`, rule 1 and the two tables of figures; section 32 of the reference). No field was added or renamed, and no section number changed. The brief for the panel is `docs/integration/prompts/admin-panel-supplier-vat-three-decimals.md` in `radhe-api`.
- `email-testing.md`, `notifications.md`, `invoices.md` and `aws-ses-setup.md` are new copies, and `orders.md`, `stock-alerts.md` and `admin-api-reference.md` were copied again, all on 9 December 2026 from the working tree of `radhe-api` on top of commit `614d9ff` (the changes were not committed there yet). What changed for the panel: a temporary section "Email testing" in the Shop Settings (`email-testing.md`, section 37 of the reference); `delivery` on every notification and on the email of a back-in-stock request (`notifications.md`, section 13.2); a back-in-stock request counts as told only when the email provider has taken its email, "Notify now" answers `{ waiting, queued, retried, pending }` and "Check now" may answer `skipped` (`stock-alerts.md`, section 35); the packing list shows no email address or phone number and ends with the total weight, and the invoice PDF shows the VAT in a summary (`orders.md` section 3.1, `invoices.md` section 2; nothing to build for either). The sections 0 to 36 of the reference kept their numbers; 37 is new. The brief for the panel is `docs/integration/prompts/admin-panel-pdfs-notify-me-email-testing.md` in `radhe-api`.
- The backend reorganised its documents on 20 November 2026 (`doc/` became `docs/`, files were renamed and partly rewritten). The copies here keep the text from before that reorganisation.
- `box-based-shipping.md`, `box-based-shipping-admin-integration.md`, `discount-codes.md`, `csv-import-export.md`, `admin-api-reference.md` and the new `orders.md` were copied on 8 December 2026 from the working tree of `radhe-api` on top of commit `e056957` (the changes were not committed there yet). Three things changed in the backend: the weight of a pack is its pack size, so the list of shipping weights, the weight of a pack size, the weight of the empty box and the packaging percent are gone (`box-based-shipping-admin-integration.md`, section 0); a discount code is used only by a paid order (`discount-codes.md`, section 1.1); and an order has a packing list PDF (`orders.md`, section 3.1). **The panel does not follow these yet:** its page "Shipping weights" and its notice on the shipping rules call routes that no longer exist. These five copies now have the text of after the reorganisation, with links by the backend's paths.
- `admin-api-reference.md`, `supplier-import.md` and `stock-alerts.md` were copied again from `radhe-api` commit `01e0828` on 7 December 2026: a product is saved and activated whatever it lacks, what is missing is `readiness` on every product, and the sale of incomplete products is the switch `purchaseCheck` (`supplier-import.md`, section "Before a product is sold"). `variant-images.md` still speaks of a check before activation; that section replaces it.
- `admin-api-reference.md`, `stock-alerts.md`, `trustpilot.md` and `trustpilot-setup.md` were copied from `radhe-api` commit `4049ff0` (25 November 2026) on 29 November 2026. The backend confirmed that the section numbers 0 to 34 of the reference did not change (the titles of 18 and 19 did; 35 and 36 are new).
- `csv-import-export.md`, `discount-codes.md` and `order-profit.md` were last copied from `radhe-api` commit `84d27b9` (20 November 2026). The dates of the other copies were not recorded.
- The three newest copies and the API reference link to their neighbours by the backend's paths (`../features/…`, `../architecture/…`, `../setup/…`). Those links do not resolve here: the files are in `radhe-api`.
- Links inside the copies to `doc/…` files and to `doc/examples/*.csv` point at the old names. The example sheets the panel offers are in `public/templates/`.
- The copies contradict each other in a few places where the backend moved on (product reviews, the quotation number, referral rewards). These are listed in [known issues](../../development/known-issues.md).

## Refreshing a copy

Copy the file from `radhe-api` over the one here, keep the file name used here, and note the commit and date in this file. Then check the feature document that links to it.
