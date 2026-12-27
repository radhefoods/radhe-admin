# Billing and accounting

The books of Radhe Foods in the admin panel: quotations, delivery notes and invoices written by hand for consumers, the payments and reminders that follow them, the expenses with their receipts, and the reports the tax office asks for (the advance VAT return, the profit on the cash basis, the One-Stop-Shop). It works **beside** the webshop and on the same data: the customers, products, orders and invoices of the shop are read where they are and never copied, and both sides take their invoice numbers from one sequence.

**Consumers only.** Radhe Foods sells to consumers (B2C) and has no sales to businesses. Billing therefore knows no kind of customer: every document is priced with VAT, as the shop is. What a sale to a business needs was taken out on 2026-12-17 and is listed at the end of section 1.

Everything here is internal. No customer endpoint answers any of it, and an admin needs `billing.read` to see it.

| | |
| --- | --- |
| **Status** | Implemented in the backend and in the panel. Since 2026-12-17 for sales to consumers only: the panel still has to take out the parts for business customers, and the points of section 16 wait for the tax adviser |
| **Since** | 2026-12-17 |
| **Code** | `src/modules/billing`; the shop's side in `src/modules/invoices` and `src/modules/payments` |
| **Collections** | `billingSettings`, `billingContacts`, `billingDocuments`, `billingPayments`, `billingEntries`, `billingFiles`, `billingPeriods`, `billingAudit`; reads `orders`, `invoices`, `refunds`, `customers`, `products` |
| **Permissions** | `billing.read`, `billing.manage` |
| **Configuration** | `BILLING_FILES_KEY` (the archive), the company details of the [settings](settings.md) |
| **Admin panel** | Built (the Billing area of `radhe-admin`). To do: take out what served business customers ([prompt](../integration/prompts/admin-panel-billing-consumers-only.md)) |
| **Retail website** | Built: the cancellation invoice is named in the list of documents |
| **Tests** | `test/billing-documents.e2e-spec.ts`, `test/billing-accounting.e2e-spec.ts`, `test/billing-shop.e2e-spec.ts`, `src/modules/billing/documents/document-totals.spec.ts`, `src/modules/billing/ledger/recognition.spec.ts`, `src/modules/billing/entries/entry-tax.spec.ts`, `src/modules/billing/reports/vat-return.spec.ts`, `src/modules/billing/settings/billing-settings.spec.ts` |

It rests on [invoices and credit notes](invoices.md), [payments and refunds](payments-and-refunds.md), [orders](orders.md) and [money and VAT](../business-logic/money-and-vat.md). This module replaces nothing of the "Tax & Accounting" feature that was removed on 2026-12-15: it is written new and is smaller.

## 1. Rules

Amounts are whole cents (`1890` is 18.90 €), VAT rates hundredths of a percent (`700` is 7 %), days `YYYY-MM-DD` in the time zone of the business. **Every figure is worked out by the API.** The panel sends what the admin typed and shows what comes back.

1. **Nothing of the shop is copied.** A sale of the webshop is its order, its invoice, its credit notes and its refunds; a sale of billing is its document and its payments. The reports read both in the same way. An order is never entered a second time: an invoice whose `reference` is the number of a shop order that has its invoice already is refused (`409 BILLING_DOCUMENT_STATE`).
2. **One numbering for invoices.** An invoice written in billing takes the next `INV-<year>-<6 digits>` of the sequence the webshop uses; a cancellation invoice or an invoice correction the next `CN-<year>-<6 digits>`. The number is taken in the transaction that issues the document, so there are no gaps and no duplicates, whichever side issued. Quotations (`ANG-<year>-<4 digits>`) and delivery notes (`LS-<year>-<4 digits>`) have series of their own. `GET /v1/admin/billing/register/numbering` proves it for a year.
3. **An issued document is locked.** Only a draft can be changed or deleted. After the issue every printed field is fixed, a fingerprint of them is kept (`intact` says whether they are still what was issued), and the PDF that was issued is archived. An invoice is corrected only by a document of its own that names its number and date: a **Stornorechnung** (`cancel`, everything that is left) or a **Rechnungskorrektur** (`correct`, named quantities of named lines).
4. **An invoice is issued only when it is complete** (§ 14 Abs. 4 UStG): seller with address and VAT id or tax number, buyer with address, date, number, what was delivered and how much, the day of the delivery, net amount, rate and tax per rate, and the note of a tax exemption. What is missing is `missingDetails` on the document and `details.missing` of `409 BILLING_DOCUMENT_INCOMPLETE`. An invoice of up to 250 € with VAT (`smallInvoiceLimit`, § 33 UStDV) needs neither the buyer nor the tax number of the seller. The seller is the company of the [settings](settings.md); nothing about it is in the code.
5. **Prices include VAT, and the VAT is taken out per rate, once.** A line carries one rate of `vatRates` (7 %, 19 %, 0 %). Every price of a document (`unitPrice`, `shipping`) includes VAT, as in the shop. The VAT is taken out once per rate from the sum of that rate, never per line, as the shop does it; the net amount is what is left.
6. **Shipping costs are split across the rates** in proportion to the goods of each rate, VAT included like the shipping costs, as the shop does it ([money and VAT](../business-logic/money-and-vat.md)); the last rate takes what rounding leaves, so the shares add up. Example (tested): goods of 53.50 € at 7 % and 59.50 € at 19 %, shipping 11.30 € → 5.35 € at 7 % and 5.95 € at 19 %; 58.85 € at 7 % holds 3.85 € of VAT and 65.45 € at 19 % holds 10.45 €: gross 124.30 €, VAT 14.30 €, net 110.00 €.
7. **Tax treatment** of a document: `domestic`; `export` (buyer outside the EU: no VAT, the note is printed); `oss` (a consumer in another EU country at the VAT of that country, section 12). A treatment that does not fit the country of the buyer is refused with `400 VALIDATION_FAILED` and the field.
8. **Output VAT counts when the customer pays** (Ist-Versteuerung, § 20 UStG) from `cashAccounting.since` (2026-10-01), part payments included: each payment counts its share of the VAT of every rate, on its day. Before that day, and when the setting is emptied, VAT counts with the invoice. Example (tested): of an invoice of 124.30 € with 14.30 € of VAT (58.85 € at 7 % and 65.45 € at 19 %), a first payment of 62.15 € counts 7.15 € of VAT on its day and the second payment the other 7.15 €; together they count exactly what the invoice states, per rate.
9. **A correction counts when the money goes back.** A cancellation or a correction lowers what is owed at once; VAT that was already paid stays counted until the amount is paid back to the customer (a payment with a negative amount, or the refund of the shop). An invoice that is cancelled and paid back counts exactly zero.
10. **Input VAT counts once the goods and a valid invoice are there**, on the later of the two days. From `inputVatOnPaymentFrom` (2028-01-01), an invoice of a supplier who is taxed on payments counts only in the measure it is paid. Goods from another EU country and services under § 13b count the VAT owed and deducted on the day of the invoice; import VAT on the day of the entry.
11. **The whole sale and the fee apart.** A sale of the shop counts with what the customer paid; what the payment provider kept is an expense of its own (`payment.feeAmount` of the order, on the day it was reported), never taken off the income. `paymentFees.treatment` says how the fee is treated for VAT. **`reverse_charge` is the default since 2026-12-26**: the provider (Stripe) sits in another EU country and charges no VAT, so the business owes the VAT on the fee itself (§ 13b UStG) and deducts the same amount as input VAT in the same return. The VAT is worked out on the fee at `paymentFees.vatRate` (19 %), shows in Kennzahl 46 (base and tax) and Kennzahl 67 (input VAT), and changes neither what is to be paid nor the profit, because both sides are equal. `no_vat` leaves the fee out of the VAT return. **This is told in billing only**: the order, its cost and profit, the fee Stripe reports and the VAT of the order are not touched.
12. **The profit is on the cash basis** (EÜR, § 4 Abs. 3 EStG): income and expenses count on the day the money moved.
13. **A filed return closes its period.** Marking a VAT return as filed keeps its figures and closes every day up to its last one: nothing dated there can be entered, changed or voided (`409 BILLING_PERIOD_LOCKED`). Only the newest filed period can be opened again, with a reason.
14. **Nothing is deleted.** A payment or an entry that was wrong is voided with a reason and stays on record. Contacts are archived. Every change is written to the audit log (section 14), which the API can only add to.
15. **Files are kept as the law asks.** Receipts and issued documents are stored encrypted, with a fingerprint, and cannot be deleted before `retainUntil`: the end of the year plus 8 years for invoices and receipts, 10 years for the other records (`retention`).
16. **Rates, dates and texts are settings**, not code: the VAT rates, the first day of taxation on payments, the day the words "Versteuerung nach vereinnahmten Entgelten" appear on invoices (2028-01-01), the notes of an export and of the One-Stop-Shop, the reminder texts, the thresholds.

### Not part of it: sales to businesses

Taken out on 2026-12-17, because the business has none. The API refuses each of these as an unknown field (`400 VALIDATION_FAILED`) or an unknown route (`404`):

| Gone | What it was |
| --- | --- |
| `customerType` (`b2b`, `b2c`) | On contacts and documents, as a filter of the lists and of the product lookup, in the rows of the register and in the CSV export; the dashboard filter `segment` |
| Net prices | `pricesIncludeVat` of a document and of the preview: a document priced without VAT, with the VAT added |
| The VAT id of a buyer and its check | `buyer.vatId`, `vatIdCheck`, `vatIdConfirmation`, the route `vat-id-check` of a contact (the service of the EU, VIES), the error `BILLING_VAT_ID_CHECK_UNAVAILABLE`, the details `seller_vat_id` and `buyer_vat_id` |
| Tax-free deliveries within the EU | `taxTreatment: "intra_community"`, its note (`texts.intraCommunity`), its DATEV account (`datev.intraCommunity`) and Kennzahl 41 of the VAT return |
| Electronic invoices that billing wrote | The XML inside the PDF (ZUGFeRD / Factur-X), the route `xml` of a document (XRechnung), `eInvoice` of a document, the Leitweg-ID (`buyerReference`) |
| Documents from the wholesale site | The route `from-quotation` of the documents, `quotationId` of a document, the articles of the wholesale catalogue in the product lookup |
| Terms of a business partner | `paymentTermDays` and `customerId` of a contact |

What stays, because it is not a sale to a business: quotations and delivery notes for a consumer, the due date and the reminders of an invoice, exports, the One-Stop-Shop, and the whole side of the **purchases**: suppliers with their VAT id, goods bought in another EU country, services under § 13b, imports, and reading the electronic invoice a supplier sends (section 5). The [wholesale catalogue and its quotation requests](quotations.md) are a module of their own and were not touched.

Selling to businesses later means building these again on purpose, with the tax adviser: none of it is switched off behind a setting.

## 2. Settings

<!-- docs:routes /v1/admin/billing/settings -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/billing/settings` | Admin: `billing.read` | The settings of billing and accounting |
| PUT | `/v1/admin/billing/settings` | Admin: `billing.manage` | Replace the settings of billing and accounting |

<!-- docs:end -->

`GET` answers `{ settings, archiveEnabled, companyMissing }`. `PUT` takes the whole `settings` object and answers the same. A wrong field is refused with `400 VALIDATION_FAILED` and its path. The rule of the object is `billingSettingsSchema` in `src/modules/billing/settings/billing-settings.ts`; a setting a later release adds has its default without a migration.

| Field | Default | Meaning |
| --- | --- | --- |
| `vatRates`, `defaultVatRate` | `[700, 1900, 0]`, `700` | The rates a line may carry |
| `cashAccounting { since, until }` | `2026-10-01`, `null` | Taxation on payments from `since` to `until`. `since: null`: VAT counts with the invoice |
| `cashAccountingNote { from, text { de, en } }` | `2028-01-01`, "Versteuerung nach vereinnahmten Entgelten" | From this day the words are printed on every invoice of billing and under the bill of every invoice of the webshop, while taxation on payments is on |
| `inputVatOnPaymentFrom` | `2028-01-01` | Rule 10 |
| `smallInvoiceLimit` | `25000` | Rule 4 |
| `paymentTermDays` | `14` | Days to pay, unless the document says otherwise |
| `bank { accountHolder, iban, bic, bankName }` | empty | Printed on invoices |
| `texts` | German and English | `invoiceIntro`, `invoiceClosing`, `quoteIntro`, `quoteClosing`, `deliveryNoteClosing`, `paymentTerms`, `export`, `oss`, `cancellation`, `correction`. `{dueDate}`, `{number}`, `{date}`, `{country}`, `{validUntil}` are filled in |
| `reminders[]` | three levels after 7, 21 and 35 days, no fee | `afterDays` (after the due date), `fee`, `payWithinDays`, `title`, `text` |
| `vatReturn { interval, dueDay, extensionMonths, remindDaysBefore, reminderEmail, state }` | `quarter`, `10`, `0`, `[10, 3]`, `null`, `RP` | Section 10. `reminderEmail: null` is the email address of the company |
| `thresholds { turnover, turnoverWarnPercent, oss, ossWarnPercent }` | `80000000`, `90`, `1000000`, `80` | 800,000 € of yearly turnover and 10,000 € of sales to consumers in other EU countries, with the share from which a warning shows |
| `oss { active, since, rates[] }` | off, no rates | Section 12. `rates[]`: `{ country, standard, reduced }`; no rate of another country is built in |
| `paymentFees { treatment, vatRate }` | `reverse_charge`, `1900` | Rule 11. Settings that were saved before 2026-12-26 keep the value they were saved with |
| `datev` | accounts of the frame SKR 03 as a proposal | `consultantNumber`, `clientNumber`, `accountLength`, `revenue` per rate, `export`, `oss`, `bank`, `cash`, `shopClearing`, `paymentFees`, `inputTaxKeys`, `acquisitionTaxKeys`, `reverseChargeTaxKey` |
| `retention { documentsYears, recordsYears }` | `8`, `10` | Rule 15 |
| `categories[]` | 23 categories | `key`, `type` (`income`, `expense`), `name { de, en }`, `account`, `deductiblePercent` (70 for `meals`), `active`. A category is never removed, only set inactive; `payment_fees`, `vat_payment` and `vat_refund` stay active |

`archiveEnabled` is `false` while `BILLING_FILES_KEY` is not set: no receipt can be uploaded and no issued PDF is archived. `companyMissing` names the company details an invoice cannot be issued without (`name`, `address`, `email`, `vatId or taxNumber`); they are entered in the company settings, not here.

## 3. Contacts

<!-- docs:routes /v1/admin/billing/contacts -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/billing/contacts` | Admin: `billing.read` | The contacts of billing: customers and suppliers |
| GET | `/v1/admin/billing/contacts/lookup` | Admin: `billing.read` | Find who a document is written to |
| POST | `/v1/admin/billing/contacts` | Admin: `billing.manage` | Create a contact |
| GET | `/v1/admin/billing/contacts/{id}` | Admin: `billing.read` | One contact |
| PUT | `/v1/admin/billing/contacts/{id}` | Admin: `billing.manage` | Change a contact |
| POST | `/v1/admin/billing/contacts/{id}/archive` | Admin: `billing.manage` | Archive a contact |
| POST | `/v1/admin/billing/contacts/{id}/restore` | Admin: `billing.manage` | Bring an archived contact back |

<!-- docs:end -->

A contact is a customer, a supplier or both (`roles`). The body of `POST` and `PUT`: `roles[]`, `name`, `contactPerson?`, `address { street?, additionalLine?, postalCode?, city?, countryCode }`, `email?`, `phone?`, `vatId?` and `taxNumber?` (those of a supplier), `language?`, `cashAccounting?` (a supplier taxed on payments, rule 10), `notes?`. The answer is the contact itself, with `id`, `archivedAt` and the dates; the list is a page (`items`, `page`, `limit`, `total`, `totalPages`) with the filters `q`, `role` and `archived`.

- **The customers of the webshop are not copied into the contacts.** `GET /v1/admin/billing/contacts/lookup?q=` finds both: rows with `source: "contact"` or `"customer"`, `id`, `name`, `contactPerson`, `email`, `addressLines[]`, `countryCode`, `language`. The chosen one is sent as `contactId` or `customerId` when the document is created. A contact that is only a supplier is not found here.
- **The VAT id of a supplier** is brought into one form (`nl 1234.56789-B01` becomes `NL123456789B01`) and refused when it has not the form of its country (`400 BILLING_VAT_ID_INVALID`). Whether the number exists is not checked: no service is asked.
- A contact with documents or entries is archived, never deleted; documents that were issued keep the name and address they were issued with.

## 4. Documents

<!-- docs:routes /v1/admin/billing/documents -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/billing/documents` | Admin: `billing.read` | Quotations, delivery notes, invoices and their corrections |
| GET | `/v1/admin/billing/documents/products` | Admin: `billing.read` | Find products for the lines of a document |
| POST | `/v1/admin/billing/documents/preview` | Admin: `billing.read` | Work out the bill of lines that are not stored yet |
| POST | `/v1/admin/billing/documents` | Admin: `billing.manage` | Create a document |
| POST | `/v1/admin/billing/documents/payments/{paymentId}/void` | Admin: `billing.manage` | Cancel a recorded payment |
| GET | `/v1/admin/billing/documents/{id}` | Admin: `billing.read` | One document with everything that belongs to it |
| PUT | `/v1/admin/billing/documents/{id}` | Admin: `billing.manage` | Change a draft |
| DELETE | `/v1/admin/billing/documents/{id}` | Admin: `billing.manage` | Delete a draft |
| POST | `/v1/admin/billing/documents/{id}/issue` | Admin: `billing.manage` | Issue a draft |
| POST | `/v1/admin/billing/documents/{id}/convert` | Admin: `billing.manage` | Make a delivery note or an invoice from a document |
| POST | `/v1/admin/billing/documents/{id}/status` | Admin: `billing.manage` | Mark a quotation as accepted or declined |
| POST | `/v1/admin/billing/documents/{id}/cancel` | Admin: `billing.manage` | Cancel an invoice in full (Stornorechnung) |
| POST | `/v1/admin/billing/documents/{id}/correct` | Admin: `billing.manage` | Correct an invoice in part (Rechnungskorrektur) |
| POST | `/v1/admin/billing/documents/{id}/payments` | Admin: `billing.manage` | Record a payment of an invoice |
| POST | `/v1/admin/billing/documents/{id}/reminders` | Admin: `billing.manage` | Write the next reminder of an unpaid invoice |
| GET | `/v1/admin/billing/documents/{id}/reminders/{level}/pdf` | Admin: `billing.read` | A reminder as a PDF |
| POST | `/v1/admin/billing/documents/{id}/send` | Admin: `billing.manage` | Email a document to the customer |
| GET | `/v1/admin/billing/documents/{id}/pdf` | Admin: `billing.read` | The document as a PDF |

<!-- docs:end -->

### Kinds and statuses

| `kind` | Number | Statuses | What follows |
| --- | --- | --- | --- |
| `quote` | `ANG-…` | `draft` → `issued` → `accepted` or `declined` | `convert` to a delivery note or an invoice (the quotation then counts as accepted) |
| `delivery_note` | `LS-…` | `draft` → `issued` | `convert` to an invoice. Shows no prices |
| `invoice` | `INV-…`, shared with the webshop | `draft` → `issued` | payments, reminders, `cancel`, `correct` |
| `cancellation` | `CN-…`, shared | `issued` | created by `cancel` only |
| `correction` | `CN-…`, shared | `issued` | created by `correct` only |

`payment` of an issued invoice is worked out, never stored: `open`, `partial`, `paid`, `refund_due` (more was paid than is owed after a correction) or `cancelled`. `overdue` is true while something is owed after `dueDate`.

### Creating and changing a draft

`POST /v1/admin/billing/documents` and `PUT /v1/admin/billing/documents/{id}` take the whole document:

| Field | Rules |
| --- | --- |
| `kind` | `quote`, `delivery_note`, `invoice` |
| `taxTreatment` | left out: `domestic` (rule 7) |
| `contactId`, `customerId`, `buyer` | one of them names the buyer. With an id the details are copied unless `buyer` is sent too. `buyer`: `name`, `contactPerson?`, `street?`, `additionalLine?`, `postalCode?`, `city?`, `countryCode`, `email?` |
| `lines[]` | `description`, `quantity` (up to three decimals), `unitPrice` (cents of one unit, VAT included; negative for a line that takes off), `vatRate`, `unit?`, `discountPercent?`, `sku?`, `productId?`, `variantId?` |
| `shipping` | cents, VAT included |
| `language` | `de` (default) or `en` |
| `serviceDate`, `serviceTo` | the day of the delivery, or its first and last day. Left out on an invoice: the day it is issued |
| `paymentTermDays`, `validUntil`, `reference`, `intro`, `closing`, `notes` | `paymentTermDays` only on an invoice; left out: the days of the settings. `notes` is internal and never printed |
| `issue` | `true` issues in the same request, or creates nothing when it cannot be issued: a finished invoice in one call |
| `idempotencyKey` | a value the form makes up once (a UUID). The same request sent twice creates one document; the second answer is the first document |

- `POST /v1/admin/billing/documents/preview` takes `taxTreatment?`, `lines[]` and `shipping?` and answers `{ lines: [{ line, vatRate, lineTotal }], totals }` without storing anything. The form calls it while the admin types.
- `totals`: `goods` and `shipping` (both with VAT), `net`, `vat`, `gross`, and `byRate[]` with `vatRate`, `goods`, `shipping`, `net`, `vat`, `gross`: the subtotals per rate that are printed on the document.
- `GET /v1/admin/billing/documents/products?q=&language=` finds lines to pick: the pack sizes of the webshop, by name or SKU. Each row: `productId`, `variantId`, `sku`, `description`, `unit`, `vatRate`, `unitPrice` (the selling price of the shop, VAT included). Buying costs and margins are never part of the answer.

### One document

Every call that reads or changes one document answers the same object:

```json
{
  "document": { "id": "…", "kind": "invoice", "status": "issued", "number": "INV-2026-000184", "…": "…" },
  "payments": [],
  "corrections": [],
  "followUps": [],
  "correctable": { "lines": [], "shipping": 0, "gross": 0 },
  "files": []
}
```

- `document`: the fields of the draft, and `number`, `issueDate`, `dueDate`, `seller` and `buyer` as printed, `lines[]` with `line` (its index) and `lineTotal`, `totals`, `net`, `vat`, `gross`, `paidAmount`, `creditedAmount`, `outstanding`, `payment`, `overdue`, `legalNotes[]`, `paymentTermsText`, `bank`, `original { id, number, issueDate }` and `correctionReason` on a correcting document, `sourceId`, `sourceNumber`, `reminders[]`, `sentAt`, `sentTo`, `cancelledAt`, `settledAt`, `issuedAt`.
- `locked`: issued, no longer editable. `intact`: the content is still what was issued (`null` for a draft).
- `missingDetails[]`: what § 14 UStG still asks for; empty when complete. A draft is checked as it would be issued today. The values: `seller_name`, `seller_address`, `seller_tax_id`, `buyer_name`, `buyer_address`, `issue_date`, `number`, `line_description`, `line_quantity`, `service_date`, `net_and_tax_by_rate`, `gross_and_rate`, `exemption_note`, `original_invoice`, `cash_accounting_note`.
- `payments[]`: `id`, `amount`, `date`, `method`, `reference`, `note`, `voidedAt`, `voidReason`. `corrections[]` and `followUps[]` are rows of the list. `correctable`: what a correction can still take back, per line of the invoice (`line`, `description`, `unit`, `quantity`, `vatRate`, `lineTotal`), with `shipping` and `gross`; `null` when nothing can be corrected.
- `files[]`: the archived PDF of the issue and of every reminder (`id`, `name`, `contentType`, `size`, `sha256`, `purpose`, `retainUntil`).

The list (`GET /v1/admin/billing/documents`) is a page of rows with `id`, `kind`, `status`, `number`, `taxTreatment`, `buyerName`, `contactId`, `customerId`, `issueDate`, `dueDate`, `validUntil`, `net`, `vat`, `gross`, `paidAmount`, `creditedAmount`, `outstanding`, `payment`, `overdue`, `originalNumber`, `sentAt`. Filters: `kind`, `status`, `payment` (`open`, `overdue`, `paid`), `contactId`, `customerId`, `from`, `to`, `q`. The invoices of the webshop are not in this list; the register (section 9) shows both.

### Issuing

`POST /v1/admin/billing/documents/{id}/issue` (no body) gives the draft its number and fixes it: the seller from the company settings, the day, the due date, the texts of the settings where the draft has none, and the notes the law asks for (`legalNotes`: the tax exemption of an export, the note of the One-Stop-Shop, and from 2028 the words on taxation on payments). The document is a PDF.

Refusals: `409 BILLING_DOCUMENT_INCOMPLETE` (`details.missing`), `409 BILLING_OSS_RATE_MISSING` (the rate of the country of destination is not in the settings), `409 BILLING_DOCUMENT_STATE` (not a draft, or `reference` is a shop order that has its invoice).

### Cancelling and correcting

- `POST /v1/admin/billing/documents/{id}/cancel` with `{ reason }` issues a **Stornorechnung** over everything that is left of the invoice after its corrections. One per invoice.
- `POST /v1/admin/billing/documents/{id}/correct` with `{ reason, lines: [{ line, quantity }], shipping? }` issues a **Rechnungskorrektur** over the named quantities, each at the price, discount and VAT rate of its line, and over part of the shipping costs in the shares the invoice gave each rate. It lists only the rates it touches. Refused with `400 BILLING_CORRECTION_INVALID` and `details.problem`: `unknown_line`, `quantity_exceeds`, `shipping_exceeds`, `empty`, `takes_everything` (use the cancellation).
- Both name the number and date of the invoice (`original`), print the reason, carry negative amounts in the register and raise `creditedAmount` of the invoice. The invoice is not changed. Money that was paid is then owed back (`payment: "refund_due"`) until it is recorded as a payment with a negative amount.

### Payments and reminders

- `POST /v1/admin/billing/documents/{id}/payments` with `{ amount, date, method, reference?, note? }`. `method`: `bank_transfer`, `cash`, `card`, `paypal`, `other`. A positive amount may not be more than what is owed, a negative one not more than what was received, and the day not in the future (`400 BILLING_PAYMENT_INVALID`); a day in a filed period is refused (`409 BILLING_PERIOD_LOCKED`). A payment carries its day, not an hour: one entered for the day its invoice was written, or a repayment for the day of its correction, counts after that document, so the exports show it as the payment it is.
- `POST /v1/admin/billing/documents/payments/{paymentId}/void` with `{ reason }` takes a wrongly entered payment out of the books; it stays on record.
- `POST /v1/admin/billing/documents/{id}/reminders` with `{ send? }` writes the next level of the settings once its day has come, and with `send: true` emails it with the reminder and the invoice as PDFs. A reminder that cannot be emailed is not written. `409 BILLING_DOCUMENT_STATE`: nothing is open, the level is not due yet, or every level was written.

### Files and email

- `GET /v1/admin/billing/documents/{id}/pdf`: a draft is a preview; an issued document is the archived copy. A German invoice reads "Rechnung", "Stornorechnung", "Rechnungskorrektur", "Angebot", "Lieferschein".
- Billing writes no electronic invoice (XRechnung, ZUGFeRD): the PDF carries no XML. The electronic invoices of suppliers are read (section 5).
- `POST /v1/admin/billing/documents/{id}/send` with `{ to?, message? }` emails an issued document with its PDF (`Rechnung-<number>.pdf` for an invoice). `503 BILLING_EMAIL_FAILED`: the provider refused and nothing was sent.

## 5. Expenses and other income

<!-- docs:routes /v1/admin/billing/entries -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/billing/entries` | Admin: `billing.read` | Expenses and other income |
| POST | `/v1/admin/billing/entries` | Admin: `billing.manage` | Enter an expense or an income |
| POST | `/v1/admin/billing/entries/e-invoice` | Admin: `billing.manage` | Read the electronic invoice of a supplier |
| GET | `/v1/admin/billing/entries/{id}` | Admin: `billing.read` | One entry with its payments and receipts |
| PUT | `/v1/admin/billing/entries/{id}` | Admin: `billing.manage` | Change an entry |
| POST | `/v1/admin/billing/entries/{id}/void` | Admin: `billing.manage` | Void an entry |
| POST | `/v1/admin/billing/entries/{id}/payments` | Admin: `billing.manage` | Record a payment of an entry |
| POST | `/v1/admin/billing/entries/{id}/payments/{paymentId}/void` | Admin: `billing.manage` | Cancel a payment of an entry |

<!-- docs:end -->

An entry is an expense or an income that is not a sale of the business's own invoices: a supplier's invoice, the rent, a bank fee, interest. Sales of the webshop and invoices of billing are never entered here.

The body of `POST` and `PUT`:

| Field | Rules |
| --- | --- |
| `type` | `expense`, `income` |
| `date` | the date on the receipt |
| `contactId` or `partyName` | the supplier or payer; `partyCountry?`, `partyVatId?` |
| `number` | the number of the supplier's invoice. A second entry with the same supplier and number is refused: `409 BILLING_ENTRY_INVALID`, `details.duplicate` |
| `description`, `category` | `category` is a key of the settings |
| `taxTreatment` | `domestic` (an invoice with German VAT), `eu_acquisition` (goods from another EU country), `reverse_charge` (a service from abroad, § 13b), `import` (with `importVat`), `none`. Left out: `domestic` for an expense, `none` for an income |
| `lines[]` | one per VAT rate: `vatRate`, `amount` (with VAT unless `amountsIncludeVat` is `false`; negative on a credit of the supplier), `vat?` (as the receipt states it, when rounding makes it differ) |
| `importVat` | the import VAT paid to customs, with `import` |
| `goodsReceivedOn`, `invoiceReceivedOn`, `validInvoice`, `supplierCashAccounting` | decide when the input VAT counts (rule 10). Without a valid invoice none counts |
| `fileIds[]` | receipts uploaded before (section 6). An unknown file or one of another entry refuses the request and saves nothing: `400 BILLING_FILE_NOT_FOUND` |
| `paid { date, method, reference? }` | only when creating: the whole amount moved on that day |

The answer is `{ entry, files }`. `entry` adds what was worked out: `lines[]` with `net`, `vat`, `gross`; `net`, `vat`, `gross`; `inputVat { basis, countsOn, amount }` with `basis` one of `receipt`, `payment`, `self_assessed`, `import`, `no_valid_invoice`, `none`; `payments[]`, `paidAmount`, `outstanding`, `state` (`open`, `paid`, `void`).

- `POST /v1/admin/billing/entries/{id}/payments` with `{ amount, date, method, reference? }` records a payment, a part payment included; on the cash basis the expense counts on that day. `POST /v1/admin/billing/entries/{id}/payments/{paymentId}/void` cancels it.
- `POST /v1/admin/billing/entries/{id}/void` with `{ reason }`: the entry stays and no longer counts.
- An entry that counts in a filed period can be neither changed nor voided (`409 BILLING_PERIOD_LOCKED`, `details.lockedUntil`): the difference is entered as a new entry in the open period, or the period is opened again first.
- **A supplier's electronic invoice** is read by `POST /v1/admin/billing/entries/e-invoice` (multipart, field `file`): an XRechnung in the UBL or CII syntax, or a ZUGFeRD / Factur-X PDF. The file is kept as the receipt, and the answer is what the invoice states: `file`, `supplier`, `totals`, `dueDate`, `paymentReference`, `currency`, and `entry`, a filled-in body for `POST /v1/admin/billing/entries` that the admin completes with a category, checks and saves. `uncertain[]` names fields to look at, `missing[]` what the invoice lacks, `duplicateOf` an entry that has this invoice already. `400 BILLING_E_INVOICE_UNREADABLE`: the file is no electronic invoice.

## 6. Receipts and the archive

<!-- docs:routes /v1/admin/billing/files -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| POST | `/v1/admin/billing/files` | Admin: `billing.manage` | Upload a receipt |
| GET | `/v1/admin/billing/files/{id}` | Admin: `billing.read` | A file of the archive |
| DELETE | `/v1/admin/billing/files/{id}` | Admin: `billing.manage` | Delete a file |

<!-- docs:end -->

- `POST /v1/admin/billing/files` (multipart, field `file`) takes a PDF, a JPEG, PNG or WebP picture or an XML file, up to `MEDIA_MAX_UPLOAD_MB`. What a file is, is decided by its first bytes, not by what the browser says (`400 BILLING_FILE_INVALID`). The answer: `id`, `name`, `contentType`, `size`, `sha256`, `purpose`, `retainUntil`. The file belongs to an entry once its `id` is in `fileIds`.
- A file is encrypted before it reaches the storage (AES-256-GCM with `BILLING_FILES_KEY`) and is given back only through `GET /v1/admin/billing/files/{id}`, checked against its fingerprint and never cached. Without the key nothing is stored: `503 BILLING_ARCHIVE_NOT_CONFIGURED`. **The key must never be changed or lost once files exist**: they cannot be read without it.
- `DELETE /v1/admin/billing/files/{id}` works for an upload that belongs to no entry yet, and for any file once its retention is over; otherwise `409 BILLING_RETENTION_ACTIVE` with `details.retainUntil`.
- The PDF of every issued document and of every reminder is archived the same way at the moment it is written.

## 7. The webshop in the books

<!-- docs:routes /v1/admin/billing/shop -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/billing/shop/orders` | Admin: `billing.read` | The paid orders of the webshop, matched to their documents |
| POST | `/v1/admin/billing/shop/orders/{orderId}/cancellation-invoice` | Admin: `billing.manage` | Issue the cancellation invoice of a cancelled order |
| GET | `/v1/admin/billing/shop/invoice-check` | Admin: `billing.read` | Check the invoices of the webshop against § 14 UStG |

<!-- docs:end -->

- **The invoice of the shop stays what it is.** It is issued when the payment is captured and emailed once with the order confirmation, as before; billing sends no second one and stores no copy. It appears in the register and in every report straight from the `invoices` collection.
- **A webhook that arrives twice counts once**: the shop captures a payment once, and the books read the order, not the events.
- **A cancelled order gets a Stornorechnung.** When a paid order is cancelled (by the admin or the customer), the shop now issues a credit note with `creditReason: "cancellation"` over what is left of its invoice, in a step of its own after the cancellation, once per invoice (the index `one_cancellation_per_invoice`). The order notes it in `payment.creditedAmount` and its history. Before 2026-12-17 a cancellation issued no document ([invoices](invoices.md)). Since 2026-12-26 it is attached to the email about the cancellation (`order_cancelled`); the customer finds it among their documents as well. One issued later by an admin (below) is not emailed.
- **A partial return** issues the shop's credit note for the returned items, as before; in the books it is a Rechnungskorrektur of that invoice with the VAT of the rates it names.
- **The VAT follows the money** (rules 8 and 9): the sale counts on the day of the payment, a credit note or cancellation once its refund is completed.
- `GET /v1/admin/billing/shop/orders` matches the paid orders to their documents. A row: `orderId`, `orderNumber`, `orderStatus`, `paymentStatus`, `customerName`, `country`, `paidAt`, `invoiceNumber`, `paid`, `credited`, `refunded`, `refundDue`, `fee` (`null` until the provider reported it), `feeVat` (the VAT on the fee under § 13b, owed and deducted in the same return; `null` until the fee is known, `0` with `no_vat`), `payout` (paid, less refunds and the fee; the VAT on the fee moves no money and is not in it), `issues[]`: `invoice_missing`, `cancellation_invoice_missing`, `refund_due`. `summary { from, to, payments { amount, count }, refunds, fees, feesVat, payout, attention }` adds up the money that moved in the range; `feesVat { treatment, vatRate, base, vatOwed, inputVat }` is the reverse-charge VAT on those fees. Filters: `from`, `to`, `state=attention`, `orderNumber`.
- `POST /v1/admin/billing/shop/orders/{orderId}/cancellation-invoice` issues the Stornorechnung of an order that was cancelled before 2026-12-17. `409 BILLING_DOCUMENT_STATE`: the order is not cancelled, has no invoice, or is cancelled in the books already.
- `GET /v1/admin/billing/shop/invoice-check?from=&to=` reads every invoice and credit note of the shop as it was issued and checks it against § 14 UStG: `checked`, `complete`, `incomplete`, `missing: [{ detail, count }]`, `documents[]` (the newest hundred incomplete ones: `id`, `number`, `type`, `orderNumber`, `issuedAt`, `missing[]`) and `remarks[]`. The remark `delivery_date_not_printed` counts the invoices that print no day of delivery because they are issued with the payment, before the dispatch: no gap by the letter of the law where the day of the payment is the day of the invoice, and a point for the tax adviser (section 16).

## 8. The dashboard

<!-- docs:routes /v1/admin/billing/dashboard -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/billing/dashboard` | Admin: `billing.read` | The dashboard of billing and accounting |

<!-- docs:end -->

`GET /v1/admin/billing/dashboard?from=&to=` (default: this month until today):

| Field | Meaning |
| --- | --- |
| `income { sales, other, total }` | Money received for sales in the range, without VAT, and other income |
| `expenses { entries, paymentFees, paymentFeesVat, total }` | Money paid, without VAT, and what the payment provider kept. `paymentFeesVat { treatment, vatRate, base, vatOwed, inputVat }` is the VAT on those fees under § 13b: owed and deducted, so it is in no total |
| `profit` | `income.total − expenses.total` |
| `vat.current { period, from, to, dueDate, payable }` | What the running period comes to so far |
| `vat.due { period, from, to, dueDate, payable, overdue }` | The period before it, while its return is not marked as filed; else `null` |
| `unpaid { count, amount, overdueCount, overdueAmount }` | The unpaid invoices of billing |
| `thresholds` | As `GET /v1/admin/billing/reports/thresholds` |
| `warnings[]` | `{ code, details? }`: `turnover_threshold`, `oss_threshold`, `vat_return_due` (ten days or less), `vat_return_overdue`, `company_details_missing`, `bank_details_missing`, `archive_not_configured` |
| `series[]` | `{ month, income, expenses, profit }` per month of the range, for a chart |

The dashboard shows what was paid; the EÜR (section 11) is the figure for the tax return and counts a business meal at 70 %.

## 9. The register

<!-- docs:routes /v1/admin/billing/register -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/billing/register` | Admin: `billing.read` | Every invoice of the business in one list |
| GET | `/v1/admin/billing/register/numbering` | Admin: `billing.read` | Whether the numbers of a year are without a gap |

<!-- docs:end -->

- `GET /v1/admin/billing/register`: every invoice, cancellation invoice and correction of the business in one list, newest first, of the webshop (`source: "shop"`) and of billing (`source: "billing"`). A row: `id`, `source`, `type` (`invoice`, `cancellation`, `correction`), `number`, `issuedAt`, `buyerName`, `orderNumber`, `originalNumber`, `net`, `vat`, `gross` (negative on a correcting document). `sums { net, vat, gross }` are those of everything the filters match. Filters: `source`, `type`, `from`, `to`, `q`. The PDF of a row is `GET /v1/admin/invoices/{id}/pdf` for `shop` and `GET /v1/admin/billing/documents/{id}/pdf` for `billing`.
- `GET /v1/admin/billing/register/numbering?year=`: per series (`invoice`, `credit_note`, `quote`, `delivery_note`) `prefix`, `count`, `shop`, `billing`, `first`, `last`, `gapless`, `missing[]`, `duplicates[]`. A year that began at a number other than 1 is gapless from its first number.

## 10. The advance VAT return

<!-- docs:routes /v1/admin/billing/vat-returns -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/billing/vat-returns` | Admin: `billing.read` | The VAT return periods of a year |
| GET | `/v1/admin/billing/vat-returns/{period}` | Admin: `billing.read` | The summary of one advance VAT return |
| POST | `/v1/admin/billing/vat-returns/{period}/file` | Admin: `billing.manage` | Mark a VAT return as filed |
| POST | `/v1/admin/billing/vat-returns/{period}/reopen` | Admin: `billing.manage` | Open a filed VAT return again |

<!-- docs:end -->

A summary to copy into ELSTER or to hand to the tax adviser. **Nothing is sent to the tax office.**

- `GET /v1/admin/billing/vat-returns?year=`: the periods of a year (`interval`: quarters, or months) with `period` (`2026-Q4`, `2026-11`), `from`, `to`, `dueDate`, `complete`, `filedAt`, `overdue`.
- **The due day** is the 10th (`dueDay`) of the month after the period, moved to the next working day when it falls on a Saturday, a Sunday or a public holiday of the federal state (`state`, § 108 AO), and a month later with a `extensionMonths` of 1. Tested: Q4 2026 is due on 2027-01-11, Q1 2027 on 2027-04-12.
- `GET /v1/admin/billing/vat-returns/{period}`: `figures { lines[], outputTax, selfAssessedTax, inputTax, payable, oss { net, vat }, paymentFees { treatment, vatRate, base, vatOwed, inputVat } }`. `paymentFees` says how much of Kennzahl 46 and 67 comes from the fees of the payment provider; a return that was filed before 2026-12-26 has none in its `filedFigures`. A line: `code` (the Kennzahl of the form), `label { de, en }`, `base` (cents), `baseEuro` (whole euros, as the form asks), `tax`.

| Kennzahl | What |
| --- | --- |
| 81, 86, 35 | Sales at 19 %, at 7 %, at other rates |
| 43 | Exports |
| 89, 93, 95 | Goods bought in another EU country, with the VAT owed |
| 46, 84 | Services and supplies under § 13b, with the VAT owed |
| 66, 61, 62, 67 | Input VAT: of invoices, of goods from the EU, import VAT, of § 13b |
| 83 | What is to be paid; negative: what comes back (`payable`) |

- Sales under the One-Stop-Shop are in `figures.oss` and in no line: they are declared in the OSS return. A domestic sale without VAT has a line with the code `-` for the tax adviser to classify.
- `POST /v1/admin/billing/vat-returns/{period}/file` marks the return as filed: `filedFigures` keeps the figures of that moment, the period is closed (rule 13) and its reminders end. `409 BILLING_PERIOD_INVALID`: the period is not over yet. Afterwards `differs` says whether the records still give what was filed.
- `POST /v1/admin/billing/vat-returns/{period}/reopen` with `{ reason }`: only the newest filed period (`409 BILLING_PERIOD_LOCKED` for an older one).
- **Reminders.** `remindDaysBefore` days before the due day (10 and 3) an email in German goes to `reminderEmail`, else to the email address of the company, with the period, the due day and what is to be paid as the records stand. Each reminder is sent once, a failed one is tried again by the next run, and none goes out once the return is marked as filed. The check runs with the scheduled jobs (`POST /v1/jobs/run`, whose answer names it as `billing { vatReminders }`) and a few times a day while the API runs.

## 11. Profit, thresholds and exports

<!-- docs:routes /v1/admin/billing/reports /v1/admin/billing/exports -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/billing/reports/eur` | Admin: `billing.read` | Profit on the cash basis (EÜR) |
| GET | `/v1/admin/billing/reports/oss` | Admin: `billing.read` | Sales to consumers in other EU countries, and the OSS report |
| GET | `/v1/admin/billing/reports/thresholds` | Admin: `billing.read` | How close the year is to its limits |
| GET | `/v1/admin/billing/exports/csv` | Admin: `billing.read` | A CSV export |
| GET | `/v1/admin/billing/exports/datev/preview` | Admin: `billing.read` | What the DATEV export of a range would hold |
| GET | `/v1/admin/billing/exports/datev` | Admin: `billing.read` | The DATEV booking batch of a range |

<!-- docs:end -->

- **EÜR**, `GET /v1/admin/billing/reports/eur?from=&to=`: `income { sales { byRate[], taxFree, net }, vatReceived, other[], vatRefunded, total }`, `expenses { byCategory[], paymentFees, paymentFeesVat, inputVatPaid, vatPaid, nonDeductible, total }`, `profit`. A category row: `category`, `name`, `account`, `amount` (paid), `deductible`, `nonDeductible`. VAT received is income and VAT paid is an expense, as the cash basis has it. Depreciation of assets (AfA) is not worked out.
- **Thresholds**, `GET /v1/admin/billing/reports/thresholds?year=`: `turnover` (the net sales of the year by the documents of both sides, against 800,000 €) and `oss` (section 12), each with `value`, `limit`, `percent`, `warnPercent`, `state` (`ok`, `warning`, `exceeded`).
- **CSV**, `GET /v1/admin/billing/exports/csv?type=&from=&to=`: `invoices`, `income`, `expenses`, `vat`. In `expenses`, a fee of the payment provider carries its treatment and the VAT owed on it under § 13b in the VAT column. Semicolons, a decimal comma, UTF-8 with a byte order mark; a cell that begins like a formula is written as text.
- **DATEV**, `GET /v1/admin/billing/exports/datev?from=&to=`: a booking batch (Buchungsstapel, EXTF) on the cash basis for one calendar year: money received and paid back for sales, the fees of the payment provider, the payments of the entries, with the accounts and tax keys of the settings. `GET /v1/admin/billing/exports/datev/preview` says first what it would hold: the number of bookings, `skipped` (left out because an account is missing), `missingSettings`, `ready`.

## 12. Sales to consumers in other EU countries

`GET /v1/admin/billing/reports/oss?year=&quarter=` answers `{ year, active, since, rates, tracking, report }`.

- **Tracking.** `tracking`: the net sales of the year to consumers in other EU countries, of the webshop (by the country of the delivery address) and of billing, in total and `byCountry[]`, against 10,000 € (`thresholds.oss`), with `state` `ok`, `warning` (from 80 %) or `exceeded`. The dashboard shows the warning.
- **Switching on.** With `oss.active`, a `since` day and the rates of each country in `oss.rates`, an invoice of billing to a consumer in another EU country takes `taxTreatment: "oss"`: its lines carry the rates of that country and the note of the settings is printed. A country without rates is refused: `409 BILLING_OSS_RATE_MISSING`.
- **The report.** With `quarter`, `report { period, from, to, rows: [{ country, vatRate, net, vat }], net, vat }`: the figures of the OSS return.
- **The checkout of the webshop is not changed.** The shop delivers within Germany and charges German VAT. Charging the VAT of another country at the checkout is not built; it is a decision for the day the shop delivers abroad.

## 13. Errors

| Code | Status | When |
| --- | --- | --- |
| `BILLING_CONTACT_NOT_FOUND`, `BILLING_DOCUMENT_NOT_FOUND`, `BILLING_ENTRY_NOT_FOUND`, `BILLING_PAYMENT_NOT_FOUND` | 404 | |
| `BILLING_FILE_NOT_FOUND` | 404, or 400 with `details.field: "fileIds"` | The file does not exist, or belongs to another entry |
| `BILLING_DOCUMENT_LOCKED` | 409 | An issued document was to be changed or deleted |
| `BILLING_DOCUMENT_INCOMPLETE` | 409 | `details.missing`: the details of § 14 UStG that are missing |
| `BILLING_DOCUMENT_STATE` | 409 | The document is not in a state that allows the action |
| `BILLING_CORRECTION_INVALID` | 400 | `details.problem` (section 4) |
| `BILLING_PAYMENT_INVALID` | 400 or 409 | 400: more than is owed, more paid back than received, or a day in the future. 409: the payment is void already, or voiding it would leave more paid back than received (void the repayment first) |
| `BILLING_VAT_ID_INVALID` | 400 | The VAT id of a contact has not the form of its country |
| `BILLING_OSS_RATE_MISSING` | 409 | No rate for the country of destination |
| `BILLING_ENTRY_INVALID` | 400 or 409 | 400: a wrong field of an entry (`details.field`), such as a category that does not exist. 409: an invoice entered twice (`details.duplicate`), an entry that is void, or one that was changed in the meantime |
| `BILLING_FILE_INVALID` | 400 | Not a PDF, picture or XML file, or empty |
| `BILLING_ARCHIVE_NOT_CONFIGURED` | 503 | `BILLING_FILES_KEY` is not set |
| `BILLING_RETENTION_ACTIVE` | 409 | `details.retainUntil` |
| `BILLING_PERIOD_LOCKED` | 409 | The day lies in a period whose VAT return is filed; the return is filed already; or the period to reopen is not the newest filed one |
| `BILLING_PERIOD_INVALID` | 400 or 409 | 400: not a period (`2026-Q4`, `2026-11`). 409: the period is not over yet |
| `BILLING_E_INVOICE_UNREADABLE` | 400 | The upload is no electronic invoice |
| `BILLING_EMAIL_FAILED` | 503 | The mail provider refused; nothing was sent or written |

A missing permission answers `403 ADMIN_PERMISSION_DENIED`, a wrong field `400 VALIDATION_FAILED` with `details: [{ field, problems[] }]`.

## 14. The audit log

<!-- docs:routes /v1/admin/billing/audit -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/billing/audit` | Admin: `billing.read` | The audit log of billing, newest first |

<!-- docs:end -->

A page, newest first, of `id`, `at`, `adminId`, `adminEmail`, `action`, `entityType`, `entityId`, `label`, `details`. Every document created, changed, issued, converted, cancelled, corrected or sent, every payment and reminder, every entry, contact, file, change of the settings (with the changed keys), filed or reopened period and cancellation invoice of a shop order is written with who did it. `adminId: null` is the system (a scheduled job). Filters: `entityType` (`document`, `payment`, `entry`, `contact`, `settings`, `period`, `file`, `shop_order`), `entityId`, `action` (such as `document.issue`). The API has no call that changes or removes an entry.

## 15. What changed for the webshop

Built with this module, on the shop's side:

| Change | Where |
| --- | --- |
| A paid order that is cancelled gets a cancellation invoice: a credit note with `creditReason: "cancellation"`, a `CN-` number, and `payment.creditedAmount` raised by its amount | `src/modules/payments/payments.service.ts`, `src/modules/invoices/invoices.service.ts` |
| The German PDF of a credit note reads "Rechnungskorrektur" (before: "Gutschrift"), with "Korrekturnummer" and "Korrekturdatum"; a cancellation reads "Stornorechnung" / "Cancellation invoice" | `src/modules/invoices/invoice-pdf.service.ts` |
| From `cashAccountingNote.from` (2028-01-01) every new invoice and credit note of the shop carries the words on taxation on payments under its bill, after the shop's own footer | `InvoicesService.addFooterNote` |
| The figure "credits" of the start page leaves cancellation invoices out: a cancelled order is counted with the cancelled orders, as before | `src/modules/analytics/analytics.service.ts` |
| The answer of `POST /v1/jobs/run` has a new part `billing { vatReminders }` | `src/jobs/jobs.controller.ts` |
| One index more on `invoices`: `one_cancellation_per_invoice` (run `npm run db:indexes`) | `src/modules/invoices/invoice.schema.ts` |

Nothing else of the shop changed: checkout, payment, the invoice email, returns, refunds and the profit of an order work as before, and their tests pass unchanged except one expectation (the cancellation invoice of a cancelled order).

## 16. For the tax adviser

Decisions taken while building that a tax adviser should confirm before the figures are used for a return. Each is a setting or a small change, not a rebuild.

| Point | What the module does now |
| --- | --- |
| The fee of the payment provider | Reverse charge (`paymentFees.treatment: "reverse_charge"`, since 2026-12-26): 19 % on the fee in Kennzahl 46 and the same amount in Kennzahl 67. To confirm: that every fee of Stripe is a service under § 13b (1) UStG taxable in Germany and none of it is a tax-free financial service (§ 4 Nr. 8 UStG), in which case the base of Kennzahl 46 would be smaller. `no_vat` switches it off |
| DATEV accounts and tax keys | A proposal in the frame SKR 03; empty consultant and client numbers. The first import is to be tested |
| The invoice of the webshop prints no day of delivery | Issued with the payment, before the dispatch; the check reports it as a remark, not as a gap (§ 14 Abs. 4 Nr. 6, Abs. 5 UStG) |
| Exports and OSS sales | An export counts in Kennzahl 43 as the customer pays, like a domestic sale; an OSS sale counts on the day of its invoice, whatever the payment |
| Import VAT | Counted on the date of the entry, and as paid on that day in the EÜR |
| The EÜR | Without depreciation (AfA) and without the private share of mixed costs; business meals at 70 % |
| Electronic invoices | None is written. Those of suppliers (EN 16931, CII and UBL) are read by the module's own reader, and the admin checks what was read before saving |
| Sales to businesses | Not built (section 1). Before the first sale to a business: net prices, the VAT id of the buyer, tax-free deliveries within the EU and electronic invoices (an obligation between businesses in Germany) are to be decided with the tax adviser |
| Storno and correction share the `CN-` series | One gapless series for every correcting document of both sides |
| Sales to consumers in other EU countries | Tracked; the checkout does not charge another country's VAT (section 12) |

## 17. Admin panel

The panel has an area "Billing & Accounting" on these calls. What it has to take out since 2026-12-17 is in the [prompt](../integration/prompts/admin-panel-billing-consumers-only.md). This section is the contract.

### Ground rules

- **The panel works nothing out.** No total, VAT amount, due date, status or warning is computed in the browser: totals come from `POST /v1/admin/billing/documents/preview`, everything else from the answers. Amounts are cents and are only formatted.
- **Access.** The menu entry shows with `billing.read`; every control that changes something needs `billing.manage` and is hidden or disabled without it. `403 ADMIN_PERMISSION_DENIED` is handled as everywhere in the panel. The role form offers the two new permissions.
- **Languages.** The area has its interface in German and English, with a switch the admin's browser remembers. The API answers codes and, where it has texts of its own, both languages (`name { de, en }` of a category, `label { de, en }` of a VAT line). The language of a document is a field of the document (`language`, German by default) and has nothing to do with the language of the interface.
- **Small screens.** Lists become cards, forms one column, and the bill of the form stays in view while lines are typed.
- **Files.** PDF, CSV and DATEV files are fetched with the session (`credentials: 'include'`) and saved under the name of `Content-Disposition`. Uploads are multipart with the field `file`.
- **Errors.** Branch on `error.code` (section 13), show `details` where the table names them, and add the codes to the texts the panel knows.

### Pages

| Page | Calls | Shows |
| --- | --- | --- |
| Dashboard | `GET /v1/admin/billing/dashboard?from=&to=` | Tiles: income, expenses, profit, VAT due (`vat.due`, else `vat.current`), unpaid invoices with the overdue part. `warnings[]` as banners, `series[]` as a chart |
| Documents | `GET /v1/admin/billing/documents` | Tabs by `kind`, the filters, the badges `status`, `payment` and `overdue`, "New invoice", "New quotation", "New delivery note" |
| Document form | `GET /v1/admin/billing/contacts/lookup`, `GET /v1/admin/billing/documents/products`, `POST /v1/admin/billing/documents/preview`, `POST /v1/admin/billing/documents`, `PUT /v1/admin/billing/documents/{id}` | Below |
| Document | `GET /v1/admin/billing/documents/{id}` and the actions of section 4 | Below |
| Contacts | section 3 | List, form, archive and restore |
| Expenses & income | section 5 and 6 | List with `state`, the form, receipts, payments, void |
| Webshop | section 7 | The orders with `issues[]`, the tiles of `summary`, "Issue cancellation invoice" on `cancellation_invoice_missing`, the result of the invoice check |
| Invoice register | section 9 | Every invoice of both sides with `sums`, and the numbering check of a year |
| VAT return | section 10 | The periods of a year; one period with its lines; "Mark as filed", "Open again" |
| Reports | section 11 and 12 | EÜR, thresholds, sales to other EU countries with the OSS report, the exports |
| Settings | section 2 | The settings in groups; a banner for `companyMissing` (link to the company settings) and for `archiveEnabled: false` |
| Audit log | section 14 | The list with its filters; from a document or an entry, its own history (`entityType`, `entityId`) |

One place outside the area: the invoices of the payments area know the new `creditReason` value `cancellation` ("Cancellation invoice").

### An invoice in under a minute

The form is one page, usable with the keyboard alone:

1. **Customer.** One search field on `GET /v1/admin/billing/contacts/lookup?q=`. Picking a row sets `contactId` or `customerId` and shows the address. "New customer" opens the `buyer` fields in place. There is no kind of customer to choose, and one price column: "incl. VAT".
2. **Lines.** One search field per line on `GET /v1/admin/billing/documents/products?q=`. Picking a row fills `description`, `sku`, `unit`, `vatRate`, `unitPrice`, `productId`, `variantId`. A line can also be typed freely, with its price including VAT. The rate is a select of `settings.vatRates`, preset with `settings.defaultVatRate`.
3. **The bill.** After every change (a short pause), `POST /v1/admin/billing/documents/preview` with `taxTreatment`, `lines`, `shipping`. Show `lines[].lineTotal`, and from `totals` the total (`gross`) and, per rate of `byRate[]`, the VAT it holds ("incl. 7 % VAT: …"), then `net`.
4. **Defaults**, so that nothing else must be filled in: kind `invoice`, language `de`, delivery date today, the payment term and the texts of the settings.
5. **Save.** "Save draft" sends the body; "Issue" sends it with `issue: true`. Both carry an `idempotencyKey` made once when the form opens, so a double click creates one document. After the issue: the document page, with "Download PDF" and "Send by email".
6. **What is missing** is said at the field: `400 VALIDATION_FAILED` has `details[].field`; `409 BILLING_DOCUMENT_INCOMPLETE` has `details.missing[]` (table below). A draft shows the same list as `missingDetails` before the admin tries to issue.

### The document page

- **Draft:** Edit, Delete, Issue, PDF preview. `missingDetails` as a checklist.
- **Issued:** a lock sign, no editing. `intact: false` is a red warning: the stored content is not what was issued.
- **Quotation:** Accept, Decline, "Make delivery note", "Make invoice" (`convert`), Send, PDF.
- **Delivery note:** "Make invoice", Send, PDF.
- **Invoice:** the amount owed (`outstanding`) with `payment` and `overdue`; "Record payment" (amount preset with `outstanding`, date today); "Send"; "Reminder" (offered when the invoice is overdue; the API decides whether a level is due); "Correct" (the lines of `correctable.lines` with a quantity field each, never more than `quantity`; shipping up to `correctable.shipping`; a reason); "Cancel invoice" (a reason and a confirmation that says a Stornorechnung is issued); PDF.
- `payment: "refund_due"`: a notice "{amount} is to be paid back to the customer" with the button "Record repayment" (a payment with a negative amount).
- The lists of the answer: `payments` (with "Void" and its reason), `corrections` and `followUps` (links), `reminders` (with their PDF), `files`.
- A cancellation or a correction shows the invoice it belongs to (`original`), and the invoice shows them.

### Expenses with a receipt

1. Upload first: `POST /v1/admin/billing/files` per file; keep the `id`s.
2. Or "Read e-invoice": `POST /v1/admin/billing/entries/e-invoice`; fill the form from `entry`, mark the fields of `uncertain[]`, show `missing[]`, and when `duplicateOf` is set link to that entry instead of saving a second one.
3. The form: supplier (lookup or name), date, number, category (the active categories of the type, by `name` in the language of the interface), tax treatment, one line per VAT rate, "Paid on" (`paid`). Save with `fileIds`.
4. The entry page shows `inputVat` in words (`basis`), the payments and the receipts (opened through `GET /v1/admin/billing/files/{id}`).

### The VAT return page

The lines as a table of `code`, `label`, `baseEuro` and `tax`, with `payable` large at the end and the sentence "Copy these figures into ELSTER. Nothing is sent from here." `figures.oss` in a note of its own when it is not zero. "Mark as filed" asks for confirmation and says that the period is then closed; afterwards `filedAt`, and a warning when `differs` is true. "Open again" asks for the reason.

### Texts for the codes

| `missingDetails`, `details.missing` | English | German |
| --- | --- | --- |
| `seller_name`, `seller_address`, `seller_tax_id` | Company name / address / VAT ID or tax number is missing in the company settings | Firmenname / Anschrift / USt-IdNr. oder Steuernummer fehlt in den Firmeneinstellungen |
| `buyer_name`, `buyer_address` | The customer's name / full address is missing | Name / vollständige Anschrift des Kunden fehlt |
| `issue_date`, `number` | Set when the invoice is issued | Wird beim Ausstellen vergeben |
| `line_description`, `line_quantity` | A line has no description / quantity | Eine Position hat keine Bezeichnung / Menge |
| `service_date` | The delivery date is missing | Das Lieferdatum fehlt |
| `net_and_tax_by_rate`, `gross_and_rate` | Amounts per VAT rate are missing | Beträge je Steuersatz fehlen |
| `exemption_note` | The note on the tax exemption is missing | Der Hinweis auf die Steuerbefreiung fehlt |
| `original_invoice` | The original invoice is not named | Die ursprüngliche Rechnung ist nicht genannt |
| `cash_accounting_note` | The note "Versteuerung nach vereinnahmten Entgelten" is missing | Der Hinweis „Versteuerung nach vereinnahmten Entgelten“ fehlt |

| `warnings[].code` | English | German |
| --- | --- | --- |
| `turnover_threshold` | Turnover of the year is at {percent} % of {limit} | Der Jahresumsatz liegt bei {percent} % von {limit} |
| `oss_threshold` | Sales to consumers in other EU countries are at {percent} % of {limit} | Verkäufe an Verbraucher in anderen EU-Ländern liegen bei {percent} % von {limit} |
| `vat_return_due` | The VAT return {period} is due on {dueDate} | Die Umsatzsteuer-Voranmeldung {period} ist am {dueDate} fällig |
| `vat_return_overdue` | The VAT return {period} was due on {dueDate} and is not marked as filed | Die Umsatzsteuer-Voranmeldung {period} war am {dueDate} fällig und ist nicht als abgegeben markiert |
| `company_details_missing` | Company details are missing: {missing} | Firmenangaben fehlen: {missing} |
| `bank_details_missing` | No bank account is set for invoices | Für Rechnungen ist keine Bankverbindung hinterlegt |
| `archive_not_configured` | The archive is not set up on the server: no receipts can be stored | Das Archiv ist auf dem Server nicht eingerichtet: Belege können nicht gespeichert werden |

`state: "exceeded"` of a threshold turns its warning red. What follows from a passed limit is for the tax adviser to confirm: the turnover limit of § 20 UStG looks at the year before, so taxation on payments would end with the following year; above 10,000 € the VAT of the country of destination applies (§ 3c UStG).

## 18. Code map

<!-- docs:files src/modules/billing -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/billing/billing-jobs.service.ts` | Service | Reminds of the advance VAT return before it is due. |
| `src/modules/billing/billing-setup.controller.ts` | Controller | 10 routes under `/v1/admin/billing`. |
| `src/modules/billing/billing.module.ts` | Module | Billing and accounting. |
| `src/modules/billing/audit/audit.schema.ts` | Schema | Who did what in billing and accounting, and when. |
| `src/modules/billing/audit/audit.service.ts` | Service | The audit log of billing and accounting. |
| `src/modules/billing/common/dates.ts` | Rules and helpers | The calendar of the billing module. |
| `src/modules/billing/common/eu.ts` | Rules and helpers | The member states of the European Union, and what a VAT identification number of each looks like. |
| `src/modules/billing/common/holidays.ts` | Rules and helpers | A deadline of the tax office that falls on a Saturday, a Sunday or a public holiday moves to the next working day (§ 108 AO). |
| `src/modules/billing/common/money.ts` | Rules and helpers | The arithmetic of the books. |
| `src/modules/billing/common/send-file.ts` | Rules and helpers | Sends a file of the billing module to the browser. |
| `src/modules/billing/contacts/contact.schema.ts` | Schema | A contact of billing. |
| `src/modules/billing/contacts/contacts.service.ts` | Service | The customers and suppliers of billing, and the lookup that also finds the customers of the webshop. |
| `src/modules/billing/contacts/dto/contact.dto.ts` | Requests | Request bodies and query parameters, with their validation. |
| `src/modules/billing/documents/compliance.ts` | Rules and helpers | What an invoice must state by law. |
| `src/modules/billing/documents/corrections.ts` | Rules and helpers | What is left of an invoice after its corrections, and what a correction may take back. |
| `src/modules/billing/documents/document-email.ts` | Rules and helpers | The cover letters of the documents of billing. |
| `src/modules/billing/documents/document-output.service.ts` | Service | The documents of billing as files and as emails. |
| `src/modules/billing/documents/document-payments.service.ts` | Service | The money of the invoices of billing. |
| `src/modules/billing/documents/document-pdf.service.ts` | Service | Draws the documents of billing as A4 pages. |
| `src/modules/billing/documents/document-totals.spec.ts` | Unit tests | 10 tests |
| `src/modules/billing/documents/document-totals.ts` | Rules and helpers | The bill of a document. |
| `src/modules/billing/documents/document-view.ts` | Rules and helpers | What the API answers about a document, and the figures worked out from it. |
| `src/modules/billing/documents/document.schema.ts` | Schema | A document written in billing. |
| `src/modules/billing/documents/documents.controller.ts` | Controller | 18 routes under `/v1/admin/billing`. |
| `src/modules/billing/documents/documents.service.ts` | Service | The documents of billing. |
| `src/modules/billing/documents/issuing.ts` | Rules and helpers | What is decided when a document is issued. |
| `src/modules/billing/documents/parties.ts` | Rules and helpers | The two parties of a document as they are printed. |
| `src/modules/billing/documents/payment.schema.ts` | Schema | Money that moved for an invoice of billing. |
| `src/modules/billing/documents/product-lookup.service.ts` | Service | The products a line of a document can be picked from. |
| `src/modules/billing/documents/dto/document.dto.ts` | Requests | What decides the amounts of a document. |
| `src/modules/billing/einvoice/e-invoice-reader.ts` | Rules and helpers | Electronic invoices. |
| `src/modules/billing/einvoice/extracted.ts` | Rules and helpers | How the VAT of a line of a supplier's invoice is treated, as the invoice says. |
| `src/modules/billing/einvoice/pdf-attachments.ts` | Rules and helpers | A ZUGFeRD or Factur-X invoice is a PDF that carries the invoice a second time as XML, attached inside the file. |
| `src/modules/billing/einvoice/xml.ts` | Rules and helpers | A small reader for the XML of electronic invoices. |
| `src/modules/billing/entries/entries.controller.ts` | Controller | 11 routes under `/v1/admin/billing`. |
| `src/modules/billing/entries/entries.service.ts` | Service | Expenses and other income, with their receipts and their payments. |
| `src/modules/billing/entries/entry-tax.spec.ts` | Unit tests | 21 tests |
| `src/modules/billing/entries/entry-tax.ts` | Rules and helpers | The VAT of an expense or an income. |
| `src/modules/billing/entries/entry.schema.ts` | Schema | An expense or an income of the business that is not a sale of its own invoices. |
| `src/modules/billing/entries/dto/entry.dto.ts` | Requests | Request bodies and query parameters, with their validation. |
| `src/modules/billing/files/file.schema.ts` | Schema | The archive. |
| `src/modules/billing/files/files.service.ts` | Service | The archive of billing and accounting. |
| `src/modules/billing/ledger/ledger.service.ts` | Service | The books, read where the records are. |
| `src/modules/billing/ledger/recognition.spec.ts` | Unit tests | 14 tests |
| `src/modules/billing/ledger/recognition.ts` | Rules and helpers | When a sale counts. |
| `src/modules/billing/reports/exports.service.ts` | Service | The files for the tax adviser and for a spreadsheet. |
| `src/modules/billing/reports/gaps.ts` | Rules and helpers | The numbers missing between the first and the last of a series, and the ones used more than once. |
| `src/modules/billing/reports/period-lock.service.ts` | Service | The days that are closed. |
| `src/modules/billing/reports/period.schema.ts` | Schema | A VAT return period. |
| `src/modules/billing/reports/register.service.ts` | Service | One register of every invoice and correcting document the business issued, whichever part of the system issued it. |
| `src/modules/billing/reports/reports.controller.ts` | Controller | 16 routes under `/v1/admin/billing`. |
| `src/modules/billing/reports/reports.service.ts` | Service | The reports of billing. |
| `src/modules/billing/reports/vat-return.spec.ts` | Unit tests | 11 tests |
| `src/modules/billing/reports/vat-return.ts` | Rules and helpers | The figures of the advance VAT return (Umsatzsteuer-Voranmeldung), by the numbers of its fields (Kennzahlen). |
| `src/modules/billing/reports/writers.ts` | Rules and helpers | The export files of billing. |
| `src/modules/billing/reports/dto/report.dto.ts` | Requests | Request bodies and query parameters, with their validation. |
| `src/modules/billing/settings/billing-settings.schema.ts` | Schema | The settings of billing and accounting. |
| `src/modules/billing/settings/billing-settings.service.ts` | Service | Reads and replaces the settings of billing and accounting. |
| `src/modules/billing/settings/billing-settings.spec.ts` | Unit tests | 4 tests |
| `src/modules/billing/settings/billing-settings.ts` | Rules and helpers | Everything about billing and accounting that the owner or the tax adviser changes without a release. |
| `src/modules/billing/shop/shop.service.ts` | Service | The webshop seen from the books. |
| `src/modules/billing/shop/dto/shop.dto.ts` | Requests | Request bodies and query parameters, with their validation. |

<!-- docs:end -->
