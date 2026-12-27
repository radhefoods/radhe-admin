# Billing & Accounting

**Status:** Implemented (met only the mock API so far; not seen in a browser)
**API reference:** section 40 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/billing.md`](../reference/backend/billing.md) (section 17 is what the panel shows; the end of section 1 lists what is not part of it) · the shop's cancellation invoice: [`reference/backend/invoices.md`](../reference/backend/invoices.md)

The books of the company next to the webshop: invoices, quotations and delivery notes written by hand, their payments, reminders, corrections and cancellations; contacts; expenses and other income with their receipts; the advance VAT return; the webshop's orders against their invoices; the invoice register; reports and exports; the settings; the audit log.

**Consumers only.** Radhe Foods sells to consumers, and since 17 December 2026 the API's billing module knows nothing else: a document has no kind of customer, every price of a document includes VAT, and an issued document is a PDF. What a sale to a business needs is not in the area: net prices, the VAT ID of a buyer and its check, tax-free deliveries within the EU, electronic invoices written by billing (XRechnung, ZUGFeRD), documents from a wholesale request. The purchase side is whole: suppliers with their VAT ID and tax number, goods bought in another EU country, services under § 13b, imports, and reading the electronic invoice a supplier sends. The wholesale catalogue and its quotation requests are another feature and have nothing to do with this area.

The panel works nothing out: every total, VAT amount, due date, status and warning is an answer of the API. Amounts are whole cents and VAT rates hundredths of a percent; the panel only formats them.

## Pages

One entry in the navigation, "Billing & Accounting" (group "Billing"), opens the area. Inside, `BillingFrame` (`src/app/(panel)/billing/layout.tsx`) shows the pages as tabs and the switch of the language above whatever page is open.

| Address | View | What it shows |
| ------- | ---- | ------------- |
| `/billing` | `BillingDashboardView` | A period, the warnings, five figures, income against expenses by month, the limits of the year |
| `/billing/documents` | `BillingDocumentsView` | Invoices, quotations, delivery notes: tabs by kind, filters, a table (cards on a phone) |
| `/billing/documents/new?kind=` | `BillingDocumentNewView` | The form of a new invoice, quotation or delivery note |
| `/billing/documents/{id}` | `BillingDocumentView` | One document with everything about it and its actions |
| `/billing/documents/{id}/edit` | `BillingDocumentEditView` | The form of a draft; an issued document gets a notice and the way back |
| `/billing/contacts`, `/new`, `/{id}` | `BillingContactsView`, `BillingContactNewView`, `BillingContactView` | Customers and suppliers, archive and restore |
| `/billing/entries`, `/new`, `/{id}`, `/{id}/edit` | `BillingEntriesView`, `BillingEntryNewView`, `BillingEntryView`, `BillingEntryEditView` | Expenses and other income, receipts, payments, void |
| `/billing/webshop` | `BillingWebshopView` | The paid orders of the shop with their documents, "Issue cancellation invoice", the invoice check |
| `/billing/register` | `BillingRegisterView` | Every invoice of both sides in one list with its sums, and the numbering check of a year |
| `/billing/vat-returns`, `/{period}` | `BillingVatReturnsView`, `BillingVatReturnView` | The periods of a year; the figures of one return by Kennzahl, "Mark as filed", "Open again" |
| `/billing/reports` | `BillingReportsView` | Profit on the cash basis (EÜR), the limits, EU sales and OSS, the CSV and DATEV exports |
| `/billing/settings` | `BillingSettingsView` | Company, bank, numbering, texts, VAT return, categories, DATEV accounts |
| `/billing/audit` | `BillingAuditView` | Who did what, filtered by record, action and day |

The addresses are the `billing…` entries of `src/lib/routes.ts`. List filters and the choices of a page live in the address.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `billing.read` | The navigation entry and every page, the preview of a bill, every download (PDF, CSV, DATEV, receipts) |
| `billing.manage` | Everything that changes something: create, save, issue, pay, void, send, remind, correct, cancel, convert, accept and decline, archive, upload, read an e-invoice, file and reopen a VAT return, the cancellation invoice of a shop order, the settings |

With `billing.read` alone everything is visible and nothing can be changed: the action buttons of a record are shown disabled with the reason (`ActionButton`), forms are a disabled `fieldset` with a note (`ReadOnlyNote`), the lists do not offer "New …", and the pages `/billing/documents/new` and `/billing/documents/{id}/edit` show the permission notice. Two links lead out of the area and follow their own permissions: the page of a shop order (`orders.read`) and the PDF of a shop invoice in the register (`payments.read`, API reference section 12). Both permissions are in the role form; the panel now knows 18 resources and 35 permissions ([`security/permissions.md`](../security/permissions.md)).

## Two languages

The area speaks German or English. The switch (DE / EN) sits in the frame; the choice is kept in the browser under `rf.admin.billing.language` and starts from the browser's language. `useBilling()` gives a page its words (`t`), its formatters (`f`: money, numbers, days in German time) and `describe(error)`. The shared parts inside the area (tables, pager, dialogs, the unsaved-changes question, toasts, permission notices) take their words from `UiText` ([`design-system/components.md`](../design-system/components.md)), which the frame fills with `billingUiText(language)`. The rest of the panel stays English.

The language of a document is another thing: its field `language`, German by default, decides the words on the PDF.

## What an admin can do

### An invoice in under a minute

The form follows "An invoice in under a minute" of section 17.

1. "New invoice" opens the form with the cursor in the customer search. Typing asks `contacts/lookup`; a pick sets `contactId` or `customerId` and shows the address. "New customer" opens the buyer fields instead. There is no kind of customer to choose.
2. The description of a line is the product search (`GET …/documents/products?q=&language=`: the pack sizes of the webshop). A pick fills description, unit, price and VAT rate and moves the cursor to the quantity. The one price column is labelled "incl. VAT"; a line can also be typed freely. Enter in the price or the discount of the last line adds a line.
3. The bill beside the lines is the answer of `POST …/documents/preview` (`taxTreatment`, `lines`, `shipping`), asked 350 ms after the last change. It shows the total (`totals.gross`), the VAT each rate of `totals.byRate` holds ("incl. 7 % VAT") and the net amount. The form adds nothing up; while a newer answer is on its way the old one is shown dimmed, and totals are only ever shown next to the lines they were asked for.
4. "Save draft" sends `POST …/documents` (or `PUT` for a draft). "Issue invoice" sends the same with `issue: true` and an `idempotencyKey` made once per opened form; a second click sends nothing, and a repeated request would get the same invoice back. Issuing a stored draft is `PUT` then `POST …/issue`, which has no body. The tax treatment is `domestic` (preset), `export` or `oss`.

Enter in a field never saves by accident. Service date is today (not on a quotation); the payment term comes from the settings.

What the API refuses lands at its field: `VALIDATION_FAILED` paths (`lines.2.unitPrice`) at the line, and the `missing[]` of `BILLING_DOCUMENT_INCOMPLETE` at the buyer's name, address, the service date or the lines, with the sentences of section 17 (`billingMissingText`). An invoice above 250 € without the customer's address is refused this way at the address. What is missing on the company's side (`seller_…`) is said above the form with a link to the settings. The first wrong field gets the focus.

### The page of a document

The header offers what the kind and the state allow; the API's `locked` decides whether Edit is offered at all.

| Action | Request | Notes |
| ------ | ------- | ----- |
| Issue | `POST …/{id}/issue` | Confirmation; no body. Refusals: `BILLING_DOCUMENT_INCOMPLETE`, `BILLING_OSS_RATE_MISSING`, `BILLING_DOCUMENT_STATE` |
| Edit, Delete | `PUT`, `DELETE …/{id}` | Drafts only |
| Record payment | `POST …/{id}/payments` | Amount preset to what is owed, date today; a repayment (when `refund_due`) is sent negative |
| Void payment | `POST …/payments/{paymentId}/void` | With a reason |
| Send | `POST …/{id}/send` | Recipient preset from the buyer |
| Reminder | `POST …/{id}/reminders` | With "Email it to the customer at once" |
| Correct | `POST …/{id}/correct` | Quantities per line, taken back from what `correctable` still allows |
| Cancel | `POST …/{id}/cancel` | With a reason; writes the cancellation invoice |
| Convert | `POST …/{id}/convert` | Quotation to delivery note or invoice, delivery note to invoice; opens the new draft |
| Accept, Decline | `POST …/{id}/quote-status` | Quotations |
| PDF | `GET …/pdf` | In the panel's viewer and as a download. An issued document is a PDF, nothing else |

Below: the figures (net, VAT, gross, paid, outstanding), the lines, the bill (`BillTable`, the same part as in the form: total, the VAT each rate holds, net amount), payments, reminders, the corrections and the cancellation that belong to an invoice (and on those the link back to the original), follow-up documents, the parties, the facts, the archived files and the link to the document's history in the audit log. After a correction or a cancellation the admin stays on the invoice; the toast names the new number.

### Contacts

List by role and search; a form for customers and suppliers. The VAT ID, the tax number and "taxed on payments" are the details of a supplier: they show while the role Supplier is ticked and are not sent without it. A VAT ID that has not the form of its country is refused at its field (`BILLING_VAT_ID_INVALID`); whether the number exists is not checked. A contact is archived and restored, never deleted. Its page links to its documents and entries.

### Expenses and income

An expense has lines per VAT rate, a tax treatment (domestic, EU acquisition, reverse charge, import, none), a supplier from the contacts with the role supplier, and receipts. A receipt is uploaded first (`POST …/files`) and the entry is saved with its `fileIds`. "Read e-invoice" (new expense only) sends an XRechnung or ZUGFeRD file to `POST …/entries/e-invoice` and fills the form with what the API read; what it could not read (`missing`) or is unsure of (`uncertain`) is marked, and an invoice that is already booked (`duplicateOf`) is linked instead of saved twice. The page of an entry records payments, voids them and voids the entry, each with a reason. Other income is the same form without the VAT fields.

### VAT return

The periods of a year with their state and what is payable; one return with its figures by Kennzahl as the API answers them. "Mark as filed" locks the period; "Open again" asks for a reason.

### Webshop, register, reports, settings, audit log

- **Webshop:** the paid orders with their invoice, credit notes and refunds, a summary, the filter "Needs a look", and "Issue cancellation invoice" for an order cancelled before 17 December 2026 that has none. A second tab shows the invoice check against § 14 UStG.
- **Invoice register:** every invoice of the shop and of billing with the sums of the answer; the numbering check of a year (gaps and duplicates as the API reports them).
- **Reports:** EÜR, the limits of the year (small business, OSS), EU sales and the OSS return of a quarter, CSV exports by type and period, and the DATEV export with a preview of what the file would hold (bookings counted, what is skipped for a missing account).
- **Settings:** one form, saved as the whole object (`PUT …/settings`). Since 2026-12-26 it holds the box "Payment provider fees" (next section).
- **Audit log:** filters by record type, record, action and day; a record links to its page where the panel has one (`auditRecordHref`).

### VAT on the fee of the payment provider (26 December 2026)

The fee of the payment provider is a service from another EU country: the business owes the VAT on it (§ 13b UStG) and deducts the same amount as input VAT in the same return. Brief: `docs/integration/prompts/admin-panel-compliance-2026-12-26.md` in `radhe-api`. **It is told in Billing & Accounting only:** no order, no fee and no cost or profit of an order changes, and the order page shows nothing of it. The panel works no amount out; every figure is the API's.

| Where | What it shows | From |
| ----- | ------------- | ---- |
| Settings, box "Payment provider fees" | "VAT treatment" (`no_vat` "No VAT", `reverse_charge` with § 13b in its name) with a sentence on what the choice means for the return, and the VAT rate of the fee, shown only with the reverse charge ("19 % unless the tax adviser says otherwise.") | `paymentFees.treatment`, `paymentFees.vatRate` |
| VAT return | A section "Payment provider fees": base, VAT owed (Kennzahl 46), input VAT (Kennzahl 67), with the sentence that the amount payable does not change. Left out on a return whose figures have none (filed before) | `figures.paymentFees` |
| Dashboard and the EÜR report | A line "VAT on fees (§ 13b)": owed and deducted, with the note that it is in no total | `paymentFeesVat` |
| Webshop | Per order "VAT on fee (reverse charge)" ("—" while `null`: the fee is not known yet); in the summary "VAT on fees (reverse charge)" with the amount deducted and "Moves no money." | `feeVat`, `feesVat` |

The shared piece is `PaymentFeesVat` in `src/features/billing/parts.tsx`; the words are in `text/` in both languages. The lines, the section of the return and the column of the webshop are shown only with the treatment `reverse_charge`: with `no_vat` the amounts are 0 and nothing is drawn.

### Outside the area

- `creditReason` of the shop's invoices knows a third value, `cancellation`, shown as "Cancellation invoice" on the invoices list and the order page (`creditReasonLabel`).

## Rules and calculations

- **Nothing is computed.** No total, VAT amount, due date, status or warning is derived in the browser. The form's bill is the preview; a list's sums are the answer's sums.
- **What the panel checks before sending** is only what would make a request pointless: required fields, a number that parses (`parseBillingCents`, `parseBillingNumber`, comma or point by language), limits from `BILLING_LIMITS`. The API decides everything else.
- **Line numbers** of the API count from 0; the panel shows them from 1.
- **Errors** branch on `error.code`. The 20 `BILLING_…` codes of section 13 are in `src/lib/api/errors.ts` with their `details`, their sentences in both languages in `text/errors.ts` (`billingDescribeError`); for example `BILLING_PAYMENT_INVALID` with `paymentAboveOwed` names the amount still owed. A code the panel does not know shows the API's message.

## API calls

All 55 calls of section 40 are functions of `api.billing` (`src/lib/api/endpoints/billing.ts`), typed in `src/lib/api/types/billing.ts`. Query keys are `queryKeys.billing.*`; every write invalidates `invalidation.billing` (the whole area: a payment changes the document, the dashboard, the register and the VAT return at once). Mutations are silent to the global error toast: the page or its dialog shows the error in the chosen language. Downloads go through `src/lib/api/files.ts` (`ApiFile`: the blob with the file name of the answer).

## Source files

| File | Role |
| ---- | ---- |
| `src/features/billing/frame.tsx`, `use-billing.ts`, `language.ts` | The frame with tabs and language switch; the hook every page uses |
| `text/*.ts` | The words, English and German, one file per page group, plus `errors.ts` |
| `format.ts`, `rules.ts`, `error-text.ts` | Formatting, parsing typed numbers, error sentences |
| `parts.tsx`, `blocks.tsx`, `fields.tsx`, `suggest.tsx` | Shared parts: amounts, badges, dialogs for a reason, downloads, the PDF viewer, file lists, the link to a record's history; tiles, figure tables, the day and year filters; plain form controls; the search field with suggestions |
| `documents/` | `documents-view`, `document-form`, `document-view`, `document-model` (draft, request body, where an error belongs), `queries` |
| `dashboard/`, `contacts/`, `entries/`, `vat/`, `webshop/`, `register/`, `reports/`, `settings/`, `audit/` | A view per page with its `queries.ts` |
| `src/features/payments/credit-reason.ts` | The one place outside the area |
| `*-flows.test.tsx`, `document-model.test.ts` | One file per folder; each expectation is read through the API in the test |
| `mocks/modules/billing.ts`, `mocks/billing/*.ts` | The mock of section 40 with its seed ([`development/mock-api.md`](../development/mock-api.md)) |

## Not built, limits and known gaps

- **Never met the real API, never seen in a browser.** The tests run against the panel's own mock, written from the documents and the `radhe-api` source. The phone layout (cards, one column) is written but cannot be measured in the unit tests. No Playwright spec exists for the area.
- **Field errors of the API are English.** `problems[]` of `VALIDATION_FAILED` carries English sentences only; in German the field shows "Not valid" with the API's words.
- **Unticking the role Supplier removes the tax details.** The VAT ID and the tax number of a contact are sent only for a supplier, and the API clears what is not sent.
- **No sales to businesses.** See the top of this page; building them again is a decision with the tax adviser (section 16 of the backend document).
- **"Read e-invoice"** is offered on a new expense only.
- **Receipts cannot be removed** from a saved entry (the API refuses it during retention).
- **The shop's invoice PDF in the register** needs `payments.read`; with `billing.read` alone the button is disabled with a hint.
- **The mock is simpler than the backend:** the fee of an order is a stand-in rule and its VAT is worked out from it, no email, stand-in PDF and DATEV files, approximate CSV columns; an e-invoice is recognised only as XML.
- Where the API's answers differ from the documents is listed in `DECISIONS.md` (two sections of 17 December 2026).
