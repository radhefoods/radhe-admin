# Tax & Accounting: the admin panel

What the panel shows and calls for the menu **Tax & Accounting**. The rules behind every figure are in [README.md](README.md); this document is about the screens. Every route is under `/v1/admin/accounting` and is listed with its permission in the README and in [routes.md](../../api/routes.md).

| | |
| --- | --- |
| **Status** | Backend complete; the panel is not started ([prompt](../../integration/prompts/admin-panel-tax-accounting.md)) |
| **Since** | 2026-12-12; sections marked **(2026-12-13)** were added after the owner's review |

## 1. Conventions

| Topic | Rule |
| --- | --- |
| Money | Whole cents. Format on the screen (`1.234,56 €`). **Never calculate** a total, a VAT amount, a margin or a tax in the panel: show what the API answers |
| Rates | Hundredths of a percent: `700` is 7 %. Fields named `margin`, `roi`, `utilization`, `change`, `completion` are plain percent |
| Days | `YYYY-MM-DD`; moments are ISO strings in UTC |
| Empty | `null` means "not known" (a margin without revenue): show a dash, not 0 |
| Date filter | One control on every screen: Today, Yesterday, Week, 2 Weeks, Month, Quarter, Custom → `range=today|yesterday|week|two_weeks|month|quarter|custom` (+ `from`, `to`). The tax screens (VAT, Profit & Loss, reports) also offer calendar periods → `period=2026`, `2026-Q4`, `2026-11`, which wins over `range` |
| What an answer covers | `range`, `period`, `from`, `to`, `days`, `timeZone`, `previous: { from, to }`: print "01.11.2026 – 30.11.2026" from these, do not work it out |
| Comparisons | `{ value, previous, change }`: `change` is percent against the span before, `null` when there is nothing to compare |
| Lists | `?limit=` (1 to 100) and `?cursor=`; the answer has `items` and `nextCursor` |
| Files | A route that answers a file sends it with `Content-Disposition`; fetch it as a blob and save it under the name of the header. `POST reports/export` is a POST that answers a file |
| Errors | Branch on `error.code` ([README, Errors](README.md#errors)). `ADMIN_PERMISSION_DENIED` on a button the person should not have seen: hide it next time (section 2) |

## 2. Who sees what

Call `GET access/me` once after sign-in:

```json
{
  "role": "steuerberater",
  "permissions": ["accounting.read", "accounting.export"],
  "grants": [],
  "grantable": ["accounting.upload", "accounting.records", "…"]
}
```

- `403 ACCOUNTING_ACCESS_DENIED`: the person is neither the owner nor a tax adviser. **Do not show the menu at all.**
- `role: "owner"`: everything. `role: "steuerberater"`: the menu Tax & Accounting is the whole panel for this person; hide every other menu.
- Show a button only when its permission is in `permissions` (the README lists the permission of every route). A tax adviser without a permission sees "Request permission" instead, which opens `POST access/requests` with `{ permissions: [...], reason }`.
- `grants` are the extra permissions of a tax adviser with `expiresAt` and `note`.

## 3. The menu

| # | Section | Reads | Changes |
| --- | --- | --- | --- |
| 1 | Accounting Dashboard | `GET dashboard`, `GET notifications` | – |
| 2 | Sales Invoices | `GET sales-invoices`, `GET sales-invoices/summary`, `GET sales-invoices/{number}/pdf`, `GET sync` | `POST sync` ("Sync now"), `POST sales-invoices/download`; sales outside the shop are documents with `direction=outgoing` |
| 3 | Invoices & Documents | `GET documents`, `GET documents/counts`, `GET documents/{id}`, `GET documents/{id}/file` | Section 5 |
| 4 | Purchase Invoices | `GET documents?section=purchases`, `GET purchases/summary` | As 3 |
| 5 | Business Expenses | `GET documents?section=expenses`, `GET expenses/summary` | As 3 |
| 6 | Delivery and Supplier Costs | `GET costs/delivery`, `GET costs/supplier`, `GET costs/packaging`, `GET documents?section=delivery|supplier|packaging` | As 3 |
| 7 | Marketing | `GET marketing/overview`, `GET marketing/campaigns`, `GET marketing/campaigns/{id}`, `GET documents?section=marketing` | `POST`, `PATCH`, `DELETE marketing/campaigns` |
| 8 | Payments & Transactions | `GET accounts`, `GET transactions`, `GET transactions/summary`, `GET transactions/{id}`, `GET transactions/{id}/suggestions` | Section 7 |
| 9 | Refunds & Credit Notes | `GET refunds` | – (refunds are made in Orders) |
| 10 | VAT / Umsatzsteuer | `GET vat`, `GET vat/history` | – |
| 11 | Profit & Loss | `GET profit-loss`, `GET profitability`, `GET entries` | – |
| 12 | Inventory Valuation | `GET inventory`, `GET inventory/ownership`, `GET inventory/snapshots`, `GET inventory/snapshots/{id}` | `PUT inventory/ownership`, `POST inventory/snapshots` |
| 13 | Cash Flow | `GET cash-flow` | – |
| 14 | Tax Calendar & Payments | `GET tax-calendar`, `GET tax-calendar/{id}`, `GET trade-tax`, `GET trade-tax/history` | `POST`, `PATCH`, `DELETE tax-calendar`, `PUT trade-tax/{year}/adjustments` |
| 15 | Monthly Accounting Closing | `GET periods`, `GET periods/{month}` | `POST periods/{month}/confirmations`, `/close`, `/reopen` |
| 16 | Reports & CA Export | `GET reports`, `GET reports/{id}` | `POST reports/export` |
| 17 | Steuerberater Access | `GET access`, `GET access/requests`, `GET audit` | `PUT access/advisers/{adminId}/grants`, `DELETE …/grants/{permission}`, `POST access/requests/{id}/decide` |
| 18 | Accounting Settings | `GET settings`, `GET settings/history`, `GET categories`, `GET options/{list}`, `GET security` | `PATCH settings`, `PUT settings/books`, the category and option routes, `POST security/verify`, `/reencrypt`, `/backup`, `/restore` |

A tax adviser is created like any admin (Admin users), with the role **Steuerberater** (`GET access` gives its `role.id`).

## 4. Accounting Dashboard

`GET dashboard?range=month` answers five blocks. Show each as a card group; every amount is ready.

| Block | Fields |
| --- | --- |
| `performance` | `grossSales`, `netSales`, `grossProfit`, `operatingExpenses`, `operatingProfit` (each `{ value, previous, change }`), `deliveryRevenue`, `discounts`, `refunds`, `productPurchases`, `costOfGoods { method, amount, certainty, confirmed, estimated, notInvoiced }`, `deliveryCosts`, `supplierServiceCosts`, `packagingCosts`, `marketingExpenses`, `paymentFees`, `labourCosts`, `otherExpenses`, `expenseCategories[] { categoryId, name, classification, amount }`, `margin`, `profitAfterTradeTax` |
| `vat` | `method`, `outputVat`, `outputVatReduced`, `outputVatStandard`, `inputVat`, `inputVatReduced`, `inputVatStandard`, `payable`, `refundExpected`, `paid`, `refundsReceived`, `currentPeriod { key, payable, paid, outstanding }` |
| `tradeTax` | The estimate of the **year** (not of the filter): `year`, `profit`, `tradeIncome`, `allowance`, `usedAllowance`, `remainingAllowance`, `utilization`, `alert` (75, 90, 100 or null), `alertThresholds[] { level, amount }`, `tax`, `yearEndTax` (the forecast for the whole year), `paid`, `outstanding`, `profitAfterTax` |
| `position` | `asOf`, `availableFunds`, `bank`, `cash`, `otherFunds`, `pendingPayouts`, `accounts[]`, `supplierPayables`, `expensePayables`, `payables`, `overduePayables`, `receivables` (each `{ count, amount }`), `upcomingTaxes { amount, items[] }`, `commitments` (bills and taxes to pay), `afterCommitments` (funds less commitments) |
| `notifications` | As `GET notifications` |
| `analysis` | `bucket` (`day`, `week`, `month`) and `series[] { key, revenue, costOfGoods, operatingExpenses, profit, marketing, deliveryCosts, supplierCosts, outputVat, inputVat, cashIn, cashOut }` for the charts |

- `expenseCategories` is the list to draw the expense cards from: a category the owner creates appears there by itself. The named fields (`labourCosts` …) are sums by classification.
- `alert` on `tradeTax`: show a banner "75 % / 90 % / 100 % of the Gewerbesteuer-Freibetrag is used". The notices follow the exact amounts in `alertThresholds` (18,375.00 €, 22,050.00 €, 24,500.00 € with the default Freibetrag); the tax itself is calculated from the Gewerbeertrag rounded down to full 100 € (`roundedIncome`). Show both as the API answers them, do not round in the panel.
- A notification is `{ key, severity: "info" | "warning" | "danger", count, message, link: { section, … } }`. `link.section` names the menu section to open; the other fields of `link` are the filter of its list.
- **(2026-12-13)** New notification keys: `sync_failed` (the shop could not be read into the books; opens Sales Invoices), `files_key_missing` (documents whose key is not on the server), `files_no_dedicated_key` (production without `ACCOUNTING_FILES_KEY`: uploads are refused), `files_reencrypt_pending` (files still under an earlier key); the three `files_*` open Accounting Settings > Document security.
- **(2026-12-13) Sync status.** Show one line on the dashboard and on Sales Invoices from `GET sync`: "Last synchronised: 13.12.2026 14:05" (`lastSyncAt`), a state chip from `status` (`ok` → "Up to date", `failed` → "Failed", `never` → "Not yet run"; `running: true` → "Running…"), and a button "Sync now" (`POST sync`, `accounting.records`). When `status` is `failed`: show `lastError.message` and "Next automatic try in N s" (`automatic.retryInSeconds`). The books are read in the background every `automatic.everySeconds`; the panel does not need a timer of its own beyond refreshing this line.

## 5. Invoices & Documents

**List**: `GET documents` with the filters `status`, `direction`, `kind`, `section`, `categoryId`, `subcategoryId`, `campaignId`, `paymentStatus`, `party`, `search`, `from`, `to`, `dueBefore`, `recurring`, `paidPrivately`, `hasFile`, `openRequests`. `GET documents/counts` gives the badges: `uploaded`, `processing`, `pendingReview`, `needsCorrection`, `approved`, `openRequests`, `withoutFile`, `duplicates`.

A row:

```json
{
  "id": "6b1d…", "reference": "DOC-2026-000001", "direction": "incoming", "kind": "invoice",
  "status": "pending_review",
  "category": { "id": "…", "name": "Product Purchases", "classification": "product_purchase" },
  "subcategory": null, "campaignId": null,
  "party": "Asia Import GmbH", "invoiceNumber": "RE-77", "invoiceDate": "2026-12-12", "dueDate": "2026-12-12",
  "totals": { "net": 10000, "vat": 700, "gross": 10700 }, "signedGross": 10700,
  "file": { "name": "rechnung.xml", "mimeType": "application/xml", "size": 3630 },
  "extraction": { "status": "done", "method": "xrechnung" },
  "issues": { "errors": 0, "warnings": 0 }, "duplicate": false,
  "paidPrivately": false, "recurring": false, "orderNumbers": [],
  "payment": { "status": "not_applicable", "paidAmount": 0, "outstanding": 0, "lastPaidAt": null },
  "openRequests": 0, "approvedAt": null, "uploadedAt": "2026-12-12T22:28:44.434Z"
}
```

`signedGross` is negative for a credit note. `GET documents/{id}` adds `data` (the fields as they stand), `extraction.values` (what was read, for a side-by-side view), `extraction.uncertain` and `missing` (field names to highlight), `issues[]` (`code`, `severity`, `message`, `field`), `comments[]`, `history[]`, `duplicateOf`, `revision`, `readerAvailable`.

**Upload** (`accounting.upload`): `POST documents`, multipart: `files` (1 to 20, each up to 15 MB; PDF, JPEG, PNG, XML), `categoryId` (required: the person chooses it first), optional `subcategoryId`, `campaignId`, `kind`. Answers `{ items: [document…] }`, one per file, each already read. Show the result per file: read from an e-invoice, read from text with fields to check, or "not readable: type the fields in" (`extraction.method: "none"`, `readerAvailable: false`).

**Enter by hand** (`accounting.records`): `POST documents/manual` with `{ categoryId, direction?, kind?, channel?, paidPrivately?, recurring?, orderNumbers?, data }`.

**The review screen**: the file on one side (`GET documents/{id}/file`, shown inline; `?download=true` saves it), the form on the other.

| Step | Call | Needs |
| --- | --- | --- |
| Change fields | `PATCH documents/{id}` `{ data?, kind?, paidPrivately?, recurring?, orderNumbers?, note? }` | `accounting.correct` |
| Change category, subcategory, campaign (document or single lines) | `PUT documents/{id}/classification` | `accounting.classify` |
| Replace or add the file | `POST documents/{id}/file` (multipart `file`) | `accounting.upload` |
| Read the file again | `POST documents/{id}/extract` | `accounting.correct` |
| Send back | `POST documents/{id}/needs-correction` `{ note }` | `accounting.correct` |
| Approve | `POST documents/{id}/approve` `{ acceptDuplicate?, note? }` | `accounting.approve` |
| Reopen an approved one | `POST documents/{id}/reopen` `{ note }` | `accounting.edit` |
| Comment, or ask for something | `POST documents/{id}/comments` `{ text, kind: "comment" | "request" }`; `POST …/comments/{commentId}/resolve` | `accounting.comment` |
| Delete (never an approved one) | `DELETE documents/{id}` | `accounting.edit` |
| Download several | `POST documents/download` `{ ids }` → ZIP | `accounting.export` |

`data`:

```json
{
  "party": { "name": "Asia Import GmbH", "addressLines": ["Hafenstraße 1", "20095 Hamburg"], "vatId": "DE123456789", "taxNumber": null, "iban": null, "bic": null, "bankName": null },
  "invoiceNumber": "RE-77", "invoiceDate": "2026-12-12", "receivedDate": "2026-12-14", "deliveryDate": null, "serviceFrom": null, "serviceTo": null,
  "taxDate": null,
  "taxRecognition": { "date": "2026-12-14", "rule": "invoice_received", "receivedDate": "2026-12-14", "receivedAssumed": false, "performedDate": null, "onPayment": false },
  "dueDate": "2026-12-12", "paymentReference": "RE-77", "currency": "EUR",
  "lines": [
    { "id": "…", "description": "Pfeffer", "quantity": 1, "unit": "C62", "unitPrice": 10000, "net": 10000, "vatRate": 700,
      "treatment": null, "deductiblePercent": null, "businessPercent": null,
      "categoryId": null, "subcategoryId": null, "campaignId": null }
  ],
  "totals": { "net": 10000, "vat": 700, "gross": 10700 }
}
```

- Send `net` and `vatRate` per line; `vat` and `gross` are worked out when left away. `totals` can be left away (the sum of the lines) or sent as printed on the invoice, and then they are checked against the lines.
- `treatment`: `taxable`, `zero_rated`, `exempt`, `reverse_charge`, `non_deductible`, `partially_deductible` (with `deductiblePercent`), `no_vat`; `null` takes the category's. The answer gives `effectiveTreatment`.
- After every change show `issues`. **Approve is only offered when there is no issue of severity `error`**; `400 ACCOUNTING_DOCUMENT_INVALID` lists them otherwise. `409 ACCOUNTING_DOCUMENT_DUPLICATE`: show the other document (`duplicateOf`) and offer "Approve anyway" (`acceptDuplicate: true`).
- Never fill a field the reader left empty with a guess: leave it for the person.
- **(2026-12-13) The days of a bill.** The form has five day fields: Invoice date (`invoiceDate`), Received on (`receivedDate`), Delivery date (`deliveryDate`) or Service from/to (`serviceFrom`, `serviceTo`), Due date (`dueDate`), and "VAT counts on" (`taxDate`, optional: empty means "worked out"). Payment dates are not typed here: they come from the movements (`payment.lastPaidAt`). Under the fields show the read-only line from `taxRecognition`: "VAT counts on 14.12.2026" plus the reason by `rule`: `invoice_received` "invoice received", `advance_invoice` "advance invoice: what is paid before the delivery counts when paid, the rest on delivery", `reverse_charge` "reverse charge", `delivery` "delivery date", `invoice` "invoice date", `manual` "set by hand". When `receivedAssumed` is true add "no receipt date entered: the invoice date is used". `taxRecognition` is never sent back. A line under reverse charge can have a day of its own (`lines[].taxDate`, read only).
- **(2026-12-13)** Two new warnings to show like the others: `RECEIVED_BEFORE_INVOICE` and `PAYMENT_FEES_ALREADY_BOOKED` (a statement of Stripe, PayPal or Klarna while the fees are already booked from the orders: warn clearly before "Approve").
- **(2026-12-13)** Opening or downloading a file is written to the audit history by the API; the panel does nothing for it. `503 ACCOUNTING_FILE_UNREADABLE` on a file: show "This file cannot be opened at the moment (encryption key `details.keyId` is missing on the server). The file is not lost." `503 ACCOUNTING_FILES_KEY_MISSING` on an upload: "Documents cannot be stored until the encryption key is set on the server."

Sections 4, 5, 6 and 7 of the menu are the same list with `section=` set, plus their summary on top. `purchases/summary`, `expenses/summary`, `costs/delivery`, `costs/supplier` and `costs/packaging` share one shape: `totals` and `previousTotals` (`net`, `vat`, `gross`, `amount`, `deductibleVat`, `nonDeductibleVat`, `count`), `paid`, `categories[]` (with `subcategories[]`), `suppliers[]` (`partyKey`, `name`, the same sums), `outstanding` and `overdue` (`{ count, amount }`), `byPaymentStatus[]`, `paidPrivately`, `recurring`. `costs/delivery` adds `revenue` (what customers paid for delivery: `net`, `vat`, `gross`), `previousRevenue`, `freeDeliveryOrders`, `profit` (revenue less carrier costs) and `vatBalance`. `costs/supplier` and `purchases/summary` add `purchases` (goods on supplier invoices), `fulfilledPurchases` (the buying price of the goods of paid orders), `serviceCharges` and `notInvoiced` (fulfilled, not yet on an invoice). A supplier row opens `GET entries?party=<partyKey>`.

## 6. Sales Invoices

- `GET sales-invoices?channel=webshop` lists invoices and credit notes of the shop: `number`, `type`, `issuedAt`, `paidAt`, `orderNumber`, `invoiceNumber` (the invoice a credit note corrects), `customer`, `totals { net, vat, gross }`, `vat[] { vatRate, net, vat, gross }`, `deliveryFee`, `hasPdf`. Filters: `type`, `from`, `to`, `search`. `channel=offline` or `wholesale` lists the documents with `direction: outgoing` in the same shape.
- `GET sales-invoices/summary`: `net`, `vat`, `gross` (with comparison), `invoices`, `creditNotes`, `byChannel[]`, `byKind[]` (`product_sales`, `delivery_revenue`), `byVatRate[]`.
- `GET sales-invoices/{number}/pdf` shows the PDF the customer has; `POST sales-invoices/download` `{ numbers }` or `{ from, to }` answers a ZIP (at most 200).
- **(2026-12-13)** `GET sync` → `{ status: "ok" | "failed" | "never", running, lastSyncAt, lastAttemptAt, failures, lastError: { message, at } | null, lastResult, automatic: { everySeconds, nextRunAt, retryInSeconds } }`. `POST sync` `{ full?: true }` ("Sync now", `accounting.records`) answers the result with `sync` (the same status), or `503 ACCOUNTING_SYNC_FAILED`. The shop is read in the background, when a screen opens and before an export; see the sync status line in section 4.

## 7. Payments & Transactions

- `GET accounts`: `id`, `name`, `type`, `iban`, `openingBalance`, `openingDate`, `accountCode`, `active`, `system`, `balance`, `transactions`, `unreconciled`, and for Stripe `collected { payments, refunds, fees, balance }`. The two `system` accounts cannot be deleted.
- `GET transactions` (filters `accountId`, `type`, `reconciled`, `documentId`, `obligationId`, `from`, `to`, `search`): `id`, `account { id, name }`, `date`, `amount`, `type`, `counterparty`, `reference`, `method`, `allocations[] { id, kind, documentId, obligationId, amount }`, `unassigned`, `reconciled`, `automatic`, `imported`, `note`. `GET transactions/{id}` adds the `document` or `obligation` of each allocation.
- `GET transactions/summary`: `moneyIn`, `moneyOut`, `byType[]`, `unreconciled`, `payables`, `overduePayables`, `receivables` (each `{ count, amount }`).

| Action | Call | Needs |
| --- | --- | --- |
| Add a movement | `POST transactions` `{ accountId, date, amount, type?, counterparty?, reference?, methodId?, note?, allocations? }` | `accounting.payments` |
| Pay one or several bills with one movement | the same, with `allocations: [{ documentId, amount }]` | `accounting.payments` |
| Pay a tax | `type: "tax"`, `allocations: [{ obligationId, amount }]` | `accounting.payments` |
| Owner puts money in / takes money out | `type: "owner_contribution"` (positive) / `"owner_withdrawal"` (negative) | `accounting.payments` |
| Stripe payout, or money between accounts | `POST transactions/transfer` `{ fromAccountId, toAccountId, amount, date, reference? }` | `accounting.payments` |
| Change what a movement pays | `PUT transactions/{id}/allocations` `{ allocations }` (an empty list frees it) | `accounting.reconcile` |
| Import a statement | `POST transactions/import`, multipart `file` (CSV or CAMT.053 XML, 5 MB) + `accountId` → `{ importId, lines, imported, duplicates, inClosedMonths, matched }` | `accounting.reconcile` |
| Match by itself | `POST transactions/auto-match` | `accounting.reconcile` |
| Candidates for one movement | `GET transactions/{id}/suggestions` → `items[] { document, score, reasons[], amount }`, best first; `reasons` are `amount`, `invoice_number`, `payment_reference`, `party` | `accounting.read` |

- `amount` of an allocation has the sign of what is open on the document: positive for a bill or a sale, negative for a credit note. Money out is a negative movement amount.
- A movement is `reconciled` when nothing of it is `unassigned` or its type needs no document.
- `409 ACCOUNTING_PERIOD_CLOSED`: the day lies in a closed month; say so and offer the first open day.

## 8. Marketing

- `GET marketing/overview`: `expenditure`, `previousExpenditure`, `withoutCampaign`, `plannedBudget`, `remainingBudget`, `campaigns { total, planned, active, paused, completed }`, `performance`, `attribution { utm: { available: false }, discountCode, manual }`, `byChannel[]`, `byCampaign[]`, `byMonth[]`, `byDay[]`.
- A performance block (on the overview, a channel, a campaign): `spend`, `orders`, `newCustomers`, `revenue`, `productCosts`, `deliveryCosts`, `otherCosts`, `contribution`, `roas`, `costPerOrder`, `customerAcquisitionCost`, `roi`, `attribution { discountCode, manual }`. `null` where nothing can be divided.
- A campaign: `POST marketing/campaigns` `{ name, channelId, objective?, startDate, endDate?, budget?, status?, discountCodes?, orderNumbers?, notes? }`. `channelId` comes from `GET options/marketing_channel`. `409 ACCOUNTING_CAMPAIGN_IN_USE` names the code or order another campaign already has.
- Spending is assigned on the document: choose the campaign when uploading or in the classification.
- Say on the screen that UTM attribution is not available (`attribution.utm.available`).

## 9. Refunds & Credit Notes

`GET refunds`: `customerCreditNotes { count, net, vat, gross }`, `refundsPaid { count, amount, byMethod[], byReason[] }`, `refundsOpen { count, amount }`, `cancelledOrders`, `returnsRestocked`, `supplierCreditNotes { count, gross }`, `chargebacks` (`null`: not recorded by the shop), `items[] { type, number, date, orderNumber, invoiceNumber, amount, method, reason }`, `open[]` (refunds not yet paid) and `supplierCreditNoteItems[]`. Read only: a refund is made on the order.

## 10. VAT / Umsatzsteuer

`GET vat?period=2026-Q4` (left out: the period that runs):

```json
{
  "period": { "key": "2026-11", "kind": "month", "from": "2026-11-01", "to": "2026-11-30" },
  "method": "ist",
  "output": { "byRate": [], "delivery": { "net": 0, "vat": 0, "gross": 0 }, "corrections": { "net": 0, "vat": 0, "gross": 0 }, "reverseCharge": 0, "net": 0, "total": 0 },
  "input": {
    "byRate": [{ "vatRate": 700, "net": 10000, "vat": 700, "deductibleVat": 700 }, { "vatRate": 1900, "net": 5000, "vat": 950, "deductibleVat": 950 }],
    "byCategory": [{ "categoryId": "…", "name": "Marketing", "classification": "marketing_expense", "net": 5000, "vat": 950, "deductibleVat": 950, "nonDeductibleVat": 0 }],
    "purchases": 700, "delivery": 0, "supplierServices": 0, "packaging": 0, "marketing": 950,
    "reverseCharge": 0, "nonDeductible": 0, "partiallyDeductible": { "vat": 0, "deductibleVat": 0 }, "corrections": 0, "total": 1650
  },
  "payable": -1650, "refundExpected": 1650,
  "settlement": { "payable": -1650, "paid": 0, "refunded": 0, "outstanding": -1650 },
  "obligations": []
}
```

Show Umsatzsteuer, Vorsteuer and the Zahllast (or "Erstattung" when `payable` is negative), the method (Ist/Soll), and `settlement`. `GET vat/history?year=2026` gives one row per period of the year for a table or chart. The layout of the advance return is the report `vat_return`.

## 11. Profit & Loss

- `GET profit-loss?view=management`: `revenue { productSales, deliveryRevenue, otherRevenue, total, corrections, byChannel[] }` (each `{ net, vat, gross }`), `netRevenue`, `costOfGoods { method, amount, certainty, confirmed, estimated, notInvoiced, opening, closing, fallback }`, `grossProfit`, `grossMargin`, `operatingExpenses { total, categories[] }` (a category has `subcategories[]`), `operatingProfit`, `margin`, `productPurchases`, `investments`, `previous`, `series`.
- `GET profit-loss?view=tax`: `method` (`euer` or `guv`), `income { sales, vatCollected, vatRefunds, total }`, `expenses { goods, operating { total, categories[] }, inputVatPaid, vatPaid, total }`, `assetPurchases`, `profit`, `tradeTax`.
- **(2026-12-13) Confirmed and estimated costs.** `costOfGoods.method` is `supplier_invoices` (default), `inventory_change` or `order_costs`. Show the amount with a label by `certainty`: "confirmed (supplier invoices)" or "estimated (order costs)". Show `confirmed` and `estimated` side by side in a small detail, and when `notInvoiced` is above 0 the hint "Goods for … were sold that no supplier invoice covers yet". Never add the two. `GET profitability` answers `costBasis: "order_costs"` and `certainty: "estimated"`: put "based on order costs (estimate)" under the table. In `GET entries` every entry has `certainty`; mark estimated ones, and the filter `certainty=confirmed|estimated` narrows the list.
- A switch "Management / Tax (EÜR)" changes `view`. Explain under it: management counts by invoice date, tax by payment date.
- `GET profitability?by=product|category|brand`: `orders`, `totals { units, revenue, cost, profit }`, `items[] { key, name, detail, units, revenue, cost, profit, margin, unitsWithoutCost }`.
- **Drill-down**: a click on any amount opens `GET entries` with the same span and what the amount is (`basis`, `side`, `kind`, `categoryId`, `subcategoryId`, `campaignId`, `party`, `channel`, `vatRate`, `sourceType`, `sourceId`). An entry has `date`, `originalDate`, `description`, `net`, `vat`, `gross`, `amount`, `vatRate`, `party`, `category`, and `source { type, id, number }`: link `document` to its review screen, `invoice` and `credit_note` to the PDF, `order` to the order.

## 12. Inventory Valuation

**(2026-12-13: changed.)** `GET inventory`: `current { asOf, valuation, defaultOwnership, skus, units, value, ownUnits, ownValue, supplierUnits, supplierValue, withoutCost, items[] }`, `movement { received, sold, adjustments, damaged, expired, byReason[] }` and `costOfGoods { method, opening, purchases, closing, byInventoryChange, byOrderCosts }`. The field `current.ownership` no longer exists; use `defaultOwnership`.

- An item: `variantId`, `productId`, `sku`, `name`, `pack`, `brand`, `quantity`, `unitCost`, `value`, `ownership` (`supplier`, `own`, `mixed`), `ownershipSet` (a decision exists for this pack size), `ownQuantity`, `supplierQuantity`, `ownValue`, `supplierValue`.
- Two totals on top: **"Inventory of Radhe Foods"** (`ownUnits`, `ownValue`: the business inventory valuation) and **"Supplier-owned stock (for information)"** (`supplierUnits`, `supplierValue`). Do not show `value` as an asset.
- A column "Owner" per row with a select: Supplier, Radhe Foods, Default (follows the setting, shown as "Supplier (default)" or "Radhe Foods (default)" from `defaultOwnership`). With "Radhe Foods" an optional number "own units" (empty: all). Multi-select of rows plus "Set owner" sends several at once.
- Save: `PUT inventory/ownership` `{ items: [{ variantId, ownership: "own" | "supplier" | "default", ownQuantity? }], note? }` (`accounting.records`) → the new `current`. `400 ACCOUNTING_SETTINGS_INVALID`: a pack size is not in the catalogue. `GET inventory/ownership` lists the decisions (`variantId`, `sku`, `ownership`, `ownQuantity`, `note`, `updatedAt`).
- Nothing here changes a product, its stock or its price.
- An inventory (`POST inventory/snapshots` `{ label?, note? }`) answers and lists `units`, `value`, `ownUnits`, `ownValue`, `supplierValue`; its items carry `ownQuantity` and `ownValue` as they were that day.

## 13. Cash Flow

`GET cash-flow`: `opening`, `inflows { customerPayments, taxRefunds, ownerContributions, other, unassigned, total }`, `outflows { byCategory[], refunds, taxPayments, ownerWithdrawals, other, unassigned, total }`, `net`, `closing`, `unexplained`, `accounts[]`, `byDay[] { date, in, out, net }`, `position`, `forecast { asOf, forecast: true, start, horizons[] }` with a horizon for 30, 60 and 90 days: `days`, `until`, `expectedIn { receivables, payouts, total }`, `expectedOut { bills, taxes, total }`, `projected`. Mark the forecast as an estimate. `unexplained` other than 0: show a hint that movements are missing.

## 14. Tax Calendar & Payments

- `GET tax-calendar?year=2026`: `items[] { id, type, tax, period, title, dueDate, daysLeft, amount, paid, outstanding, lastPaidAt, status, state, filedAt, source, note }`. Colour by `state`: `upcoming`, `due_soon`, `overdue`, `filed`, `done`.
- `PATCH tax-calendar/{id}` `{ amount?, status?: "open" | "filed" | "done", dueDate?, note?, title? }` (`accounting.tax`): the amount of the return, "filed", an extended deadline. `POST tax-calendar` adds one by hand (`type`: `trade_tax_prepayment`, `income_tax_prepayment`, `income_tax_annual`, `other`, …); only those can be deleted.
- "Record payment" opens the movement form of section 7 with `type: "tax"` and the obligation allocated. Never mark something paid without a movement.
- `GET trade-tax?year=2026`: every step of the calculation (`profit`, `adjustments`, `tradeIncome`, `roundedIncome`, `allowance`, `usedAllowance`, `remainingAllowance`, `utilization`, `alert`, `alertThresholds[]`, `taxableAmount`, `baseRate`, `baseAmount`, `multiplier`, `effectiveRate`, `tax`, `profitAfterTax`), `adjustmentItems[] { label, amount }`, `yearEnd` (the forecast), `paid`, `outstanding`, `overpaid`, `preliminary`. Show the steps as a ladder and the note "an estimate; the assessment is the tax office's".
- **(2026-12-13)** The calendar holds deadlines only from the day the tax obligations begin (`books.effectiveTaxObligationsFrom`, section 18); an empty calendar for an earlier year is correct, not an error.
- `PUT trade-tax/{year}/adjustments` `{ adjustments: [{ label, amount }], note? }` replaces the list (Hinzurechnungen and Kürzungen the tax adviser names).

## 15. Monthly Accounting Closing

- `GET periods?year=2026`: 12 rows `{ month, status: "open" | "closed", ended, closedAt, closedBy, confirmations }`.
- `GET periods/2026-11`: `status`, `ended`, `completion` (percent), `completed`, `outstanding`, `items[16] { key, label, mode: "automatic" | "manual", done, open, confirmedBy, confirmedAt, note }`, `missing { unreviewedDocuments, recordsWithoutDocument }`, `events[] { action, at, by, note }`, `snapshot` (once closed).
- A manual point is a checkbox: `POST periods/{month}/confirmations` `{ key, done, note? }` (`accounting.close`). An automatic point shows `open` (how many records stand in the way) and links to their list.
- "Close month": `POST periods/{month}/close` `{ acceptOpenPoints?, note? }`. `409 ACCOUNTING_PERIOD_NOT_READY` with open points: list them and ask "Close anyway?", then send `acceptOpenPoints: true`. Not offered while `ended` is false.
- "Reopen": `POST periods/{month}/reopen` `{ note }` (`accounting.reopen`), the reason is required.
- **(2026-12-13)** Warnings about months that are still open begin with the month of the Accounting Start Date; earlier months can hold historical records and need no closing.
- Show a lock on every screen for a closed month; a late invoice is booked into the open month and shows its `originalDate`.

## 16. Reports & CA Export

- `GET reports`: `formats` and `items[] { id, title, description, folder }`. A checkbox per report, "Select all" and "Deselect all", the date filter with calendar periods, the format, a button "Export".
- Preview: `GET reports/{id}?period=…` → `preliminary` and `tables[] { title, columns[] { key, label, type }, rows[], totals, note, truncated }`. Render every table generically by `columns`: `type` is `text` (default), `money` (cents), `number`, `percent`, `rate` (hundredths of a percent), `date`. A row of a two-column summary may carry `valueType`, which then counts for its `value` cell. `totals` is a last row in bold.
- Export: `POST reports/export` `{ format: "pdf" | "xlsx" | "csv" | "datev" | "zip", reports?: [ids], documents?, range | period | from/to }` → the file. `reports` left out means all.
- **"Steuerberater package"** is one button: `format: "zip"` with every report. It can take a while with many documents: show progress and do not send it twice.
- **(2026-12-13)** `503 ACCOUNTING_SYNC_FAILED` on an export: the shop could not be read, so the report would be incomplete. Show "The sales could not be synchronised. Try 'Sync now', then export again." and do not retry by itself.
- Show "Preliminary" while `preliminary` is true (a month of the span is not closed), "Final" otherwise.

## 17. Steuerberater Access

- `GET access`: `role { id, key, name }`, `always[]`, `grantable[]`, `advisers[] { id, name, email, status, mfaEnabled, lastLoginAt, grants[] { permission, expiresAt, note, grantedAt } }`, `pendingRequests`.
- `PUT access/advisers/{adminId}/grants` `{ grants: [{ permission, expiresAt?, note? }] }` replaces the grants of one person; `DELETE access/advisers/{adminId}/grants/{permission}` takes one away.
- `GET access/requests?status=pending` and `POST access/requests/{id}/decide` `{ decision: "approve" | "decline", permissions?, expiresAt?, note? }`: the owner can approve a part of what was asked.
- `GET audit` (filters `entityType`, `entityId`, `actorId`, `actorRole`, `from`, `to`): `items[] { at, actor { id, name, role }, action, entityType, entityId, label, before, after, authorization, note }`. Read only.

## 18. Accounting Settings

- `GET settings` → `{ at, settings, choices }`; `choices` lists the values of every select. `PATCH settings` takes any part of `settings`, with `validFrom` (the day from which it counts; left out: today) and `note`. `GET settings/history` lists the versions.
- Show next to the method fields: "Ask your tax adviser before changing this."
- `costOfGoods` now has three values: `supplier_invoices` (default), `inventory_change`, `order_costs`; take the list from `choices`.
- **(2026-12-13) Accounting Start Date.** `GET settings` also answers `books { startDate, configured, taxObligationsFrom, effectiveTaxObligationsFrom, setAt }`. A card "Accounting Start Date" with a day field, an optional second day "Tax obligations from" (empty: the start date) and a note; save with `PUT settings/books` `{ startDate?, taxObligationsFrom?: "YYYY-MM-DD" | null, note? }` (`accounting.settings`). While `configured` is false show "Not set yet: the books begin with their first record" and ask the owner to set it. A day in the future answers `400 ACCOUNTING_SETTINGS_INVALID`. Explain under the card: "Older invoices can always be recorded; they never change this date or a tax deadline." Opening balances of bank and cash are the fields `openingBalance` and `openingDate` of an account (section 7); bills and customer invoices that were still open on the start date are recorded as documents with their real dates.

### Document security **(2026-12-13)**

A card in Accounting Settings, owner only (`accounting.settings`).

- `GET security` → `{ algorithm, dedicated, currentKeyId, previousKeyIds[], derivedKeyId, canStore, files, byKey[] { keyId, files, readable, current }, unreadable, toReencrypt, removableKeyIds[], warnings[] { code, message } }`. Show: "Encryption: AES-256-GCM", the id of the current key (eight characters; it is not the key), the number of files, and the table `byKey`. Show each `warnings[].message` as a banner (`NO_DEDICATED_KEY`, `KEY_MISSING`, `REENCRYPT_PENDING`). `removableKeyIds`: "These earlier keys are no longer needed and can be removed on the server."
- **Check files**: `POST security/verify` `{ limit?, cursor? }` → `{ checked, ok, failed[] { id, reference, reason }, nextCursor }`; call again with `nextCursor` until it is `null`, with a progress bar.
- **Encrypt again** (shown while `toReencrypt` is above 0): `POST security/reencrypt` `{ limit? }` → `{ keyId, migrated, failed[], remaining }`; repeat until `remaining` is 0.
- **Download backup**: `POST security/backup` `{ limit?, cursor? }` answers a ZIP (save it under the name of the header). The headers `X-Backup-Complete` (`true`/`false`) and `X-Backup-Next-Cursor` say whether another archive follows: fetch them one after the other. Say next to the button: "The files in the backup are encrypted. Keep the encryption key in a different place."
- **Restore**: `POST security/restore`, multipart `file` (a backup archive, up to 200 MB) → `{ files, restored, intact, failed[] { reference, reason } }`. Only lost or unreadable files are put back. `400 ACCOUNTING_BACKUP_INVALID`: not a backup archive.
- The key itself is never shown and never entered in the panel: it is set on the server.
- Categories: `GET categories` (`?activeOnly=true` for selects), `POST`, `PATCH`, `PUT categories/order` `{ ids }`, `POST …/activate`, `…/deactivate`, `DELETE`; the same for subcategories under `categories/{id}/subcategories`. A category has `id`, `name`, `description`, `classification`, `sections[]`, `defaultTreatment`, `defaultVatRate`, `accountCode`, `active`, `sortOrder`, `system`, `custom`, `subcategories[]`. `409 ACCOUNTING_CATEGORY_IN_USE` on delete: offer "Deactivate" instead.
- Marketing channels and payment methods: `GET`, `POST`, `PATCH`, `DELETE options/marketing_channel` and `options/payment_method`.

## 19. Checklist for the panel

1. The menu appears only for the owner and a tax adviser; a tax adviser sees nothing else.
2. Buttons follow `permissions`; a tax adviser can ask for more.
3. No amount is calculated in the panel.
4. A category created in the settings appears in the upload form, the filters, the dashboard, the Profit & Loss and the reports without a change of code.
5. Uploading asks for the category first; fields the reader did not find stay empty; approval is blocked by errors.
6. The date filter works on every screen; the tax screens offer calendar periods.
7. Every amount on Profit & Loss, VAT and the dashboard opens its entries.
8. Closed months show a lock; "Preliminary" and "Final" are shown on reports.
9. Exports are saved under the file name the API sends.
10. **(2026-12-13)** The sync status line shows the last successful synchronisation, the state and "Sync now"; a failed sync is visible on the dashboard.
11. **(2026-12-13)** The Accounting Start Date can be set; recording an old invoice does not change it.
12. **(2026-12-13)** Inventory shows own and supplier-owned stock apart, and the owner of a pack size can be changed.
13. **(2026-12-13)** Confirmed and estimated costs are labelled and never added together.
14. **(2026-12-13)** A bill has its five days; the day the VAT counts is shown with its reason.
15. **(2026-12-13)** Document security shows the key ids, checks, re-encrypts, backs up and restores; no key is ever displayed.
16. German and English labels: the API sends English labels in reports; German tax terms (Umsatzsteuer, Vorsteuer, Zahllast, EÜR, Gewerbesteuer) stay as they are.
