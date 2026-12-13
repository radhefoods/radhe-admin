# Tax & Accounting

The books of the shop for the owner and the tax adviser (Steuerberater): what was sold, what was bought and spent, what VAT is owed, what the business earned, where the money is, which tax deadlines come, and the files the tax adviser needs. One set of entries feeds every screen and every report, so two screens never disagree. It is made for a German sole trader (Einzelunternehmen).

This is the technical document: the rules, the formulas, what is stored and what was tested. The guide for the panel is [admin-panel.md](admin-panel.md).

| | |
| --- | --- |
| **Status** | **Partially implemented**: the backend is complete and tested; the admin panel is not built; the owner confirmed the defaults (EÜR, Istversteuerung, quarterly returns, SKR03, Hebesatz 430 %, Freibetrag 24,500 €, Steuermesszahl 3.5 %) on 2026-12-13; they, the rules for the day the VAT counts, the DATEV accounts and tax keys and a first DATEV import **must be checked with the tax adviser before the figures are used for a return** |
| **Since** | 2026-12-12 |
| **Code** | `src/modules/accounting` |
| **Collections** | `accountingEntries`, `accountingDocuments`, `accountingCategories`, `accountingOptions`, `accountingSettings`, `accountingAccounts`, `accountingTransactions`, `accountingPeriods`, `accountingState`, `accountingAudit`, `accountingAccessRequests`, `marketingCampaigns`, `taxObligations`, `inventorySnapshots`, `inventoryOwnerships` |
| **Permissions** | `accounting.*` (20, section 1); only the owner and the role Steuerberater can hold them |
| **Admin panel** | Not started ([prompt](../../integration/prompts/admin-panel-tax-accounting.md)) |
| **Retail website** | Not involved |
| **Tests** | `test/accounting-access.e2e-spec.ts`, `test/accounting-documents.e2e-spec.ts`, `test/accounting-sales-payments.e2e-spec.ts`, `test/accounting-reports.e2e-spec.ts`, `test/accounting-adjustments.e2e-spec.ts`, `src/modules/accounting/accounting.spec.ts`, `src/modules/accounting/accounting-adjustments.spec.ts` |

Rests on [invoices](../invoices.md), [payments and refunds](../payments-and-refunds.md), [costs and profit of an order](../order-profit.md) and [admin access](../admin-access.md).

**Not legal or tax advice.** The module calculates by the rules written here. Whether they fit the business (the accounting method, the VAT method, the treatment of a special case) is decided by the tax adviser.

## 0. How it fits together

| Part | What it does | Section |
| --- | --- | --- |
| Access | Who may see and change the books | 1 |
| Settings, categories | How the business is taxed; the day the books begin; the cost categories of the owner | 2, 3 |
| The books | One collection of entries; everything else adds them up | 4 |
| Documents | Supplier invoices and other papers: upload, read, check, approve; the encryption of their files, key change and backups | 5 |
| Sales | The invoices, credit notes and refunds of the shop, read by themselves in the background | 6 |
| Payments | Accounts, money movements, what they pay, bank import | 7 |
| Profit & Loss | The management view and the tax view (EÜR) | 8 |
| VAT | Umsatzsteuer, Vorsteuer, Zahllast | 9 |
| Gewerbesteuer, tax calendar | The estimate of the year; the deadlines | 10, 11 |
| Marketing | Campaigns, spending, attributed orders | 12 |
| Inventory, cash flow | Stock at buying prices, the supplier's and the business's own apart; money in and out, the forecast | 13, 14 |
| Monthly closing | The checklist and the lock | 15 |
| Reports & export | 29 reports as PDF, Excel, CSV; DATEV; the ZIP for the tax adviser | 16 |

Amounts are whole cents. Rates are hundredths of a percent (`700` is 7 %). Days are `YYYY-MM-DD` in the time zone of the business (Europe/Berlin).

**The date filter.** Every screen takes `range`: `today`, `yesterday`, `week` (the last 7 days, today included), `two_weeks` (14), `month` (30), `quarter` (90), or `custom` with `from` and `to` (at most 3,660 days). Left out: `month`. The screens that show figures also take `period`, a calendar period of the tax office: `2026`, `2026-Q4` or `2026-11`; it wins over `range`. Every answer says what it covers (`from`, `to`, `days`) and the span before it of the same length (`previous`), which the comparisons use.

## 1. Access

- Only two kinds of people reach `/v1/admin/accounting/…`: the **owner** (an admin with the role `super_admin`) and a **tax adviser** (an admin with the system role `steuerberater`). Everyone else answers `403 ACCOUNTING_ACCESS_DENIED`, also with a role that lists `*`. An `accounting.*` permission cannot be put into a role (`400` on the role routes).
- A tax adviser reaches nothing else of the panel.
- The owner holds all 20 permissions. A tax adviser always holds `accounting.read` and `accounting.export`. Every other permission is a **grant** the owner gives to one person, with an optional end (`expiresAt`) and note. A grant that ended counts as not given.
- A tax adviser can ask for permissions (`POST access/requests`); the owner approves all, some or none. `accounting.access` is never granted.
- Everything that changes the books is written to the audit log (`accountingAudit`): who, in which role, under which permission, what was before and after. The log cannot be changed through the API.

| Permission | Allows |
| --- | --- |
| `accounting.read` | Every screen and list |
| `accounting.export` | Reports as files, the DATEV file, the ZIP package, archives of documents |
| `accounting.upload` | Upload documents, replace the file of one |
| `accounting.records` | Enter records by hand; campaigns; take an inventory; read the shop into the books now |
| `accounting.edit` | Reopen an approved document (its entries are taken back); delete a document that was uploaded by mistake |
| `accounting.correct` | Correct the fields of a document; read its file again; send it back for correction |
| `accounting.approve` | Approve a document: it goes into the books |
| `accounting.classify` | Change category, subcategory, campaign |
| `accounting.categories_create`, `_edit`, `_deactivate`, `_delete` | The cost categories and subcategories |
| `accounting.payments` | Accounts and money movements |
| `accounting.reconcile` | Say what a movement pays; bank import; auto-match |
| `accounting.tax` | Tax calendar; the adjustments of the Gewerbesteuer |
| `accounting.comment` | Comments and requests on documents |
| `accounting.close`, `accounting.reopen` | Close a month; open it again |
| `accounting.settings` | The accounting settings and the two lists of options |
| `accounting.access` | Grants and requests of tax advisers (owner only) |

<!-- docs:routes /v1/admin/accounting/access /v1/admin/accounting/audit -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/access/me` | Admin: `accounting.read` | What the signed-in person may do in Tax & Accounting |
| GET | `/v1/admin/accounting/access` | Admin: `accounting.access` | The tax advisers and what each may change |
| PUT | `/v1/admin/accounting/access/advisers/{adminId}/grants` | Admin: `accounting.access` | Set what a tax adviser may change |
| DELETE | `/v1/admin/accounting/access/advisers/{adminId}/grants/{permission}` | Admin: `accounting.access` | Take one permission back from a tax adviser |
| POST | `/v1/admin/accounting/access/requests` | Admin: `accounting.read` | Ask the owner for permissions |
| GET | `/v1/admin/accounting/access/requests` | Admin: `accounting.read` | The permission requests |
| POST | `/v1/admin/accounting/access/requests/{id}/decide` | Admin: `accounting.access` | Answer a permission request |
| GET | `/v1/admin/accounting/audit` | Admin: `accounting.read` | The history of changes in Tax & Accounting |

<!-- docs:end -->

## 2. Settings

One set of settings, kept with the day from which each version counts (`validFrom`): a figure of last year is calculated with the settings of last year. `GET settings?at=2025-12-31` reads an old version.

| Setting | Values | Default | Decides |
| --- | --- | --- | --- |
| `accountingMethod` | `euer`, `bilanz` | `euer` | The tax view of the Profit & Loss (section 8) and the bookings for DATEV |
| `vatMethod` | `ist`, `soll` | `ist` | When Umsatzsteuer counts: when the customer paid, or when the invoice was written |
| `vatFilingFrequency` | `monthly`, `quarterly`, `yearly` | `quarterly` | The advance returns on the tax calendar |
| `vatPermanentExtension` | boolean | `false` | Dauerfristverlängerung: every advance return is due a month later |
| `vatRates` | `standard`, `reduced` | 1900, 700 | Which rate is which in the reports |
| `chart` | `skr03`, `skr04` | `skr03` | The accounts proposed for DATEV; changing it sets `datev.accounts` to the chart's own |
| `tradeTax` | `allowance`, `baseRate`, `multiplier`, `municipality` | 24,500.00 €, 3.5 %, 430 % | Section 10 |
| `costOfGoods` | `supplier_invoices`, `inventory_change`, `order_costs` | `supplier_invoices` | Section 8 |
| `paymentFees` | `from_orders`, `from_documents` | `from_orders` | Whether the fee of each payment is booked from the order, or from the statements of the provider uploaded as documents (never both) |
| `inventoryOwnership` | `supplier`, `own` | `supplier` | Whose the stock of a pack size is while nobody decided on that pack size (section 13) |
| `federalState` | `BW`, `BY`, … or null | null | The regional public holidays of the tax calendar |
| `annualReturnsDue` | `month`, `day` | 31 July | The deadline of the annual returns of a year, in the year after |
| `financialYearStartMonth` | 1 to 12 | 1 | The financial year of the DATEV file |
| `datev` | `consultantNumber`, `clientNumber`, `accountLength`, `accounts` | none, none, 4, SKR03 | The head and the accounts of the DATEV file (section 16) |
| `extraction.enabled` | boolean | `true` | Whether an uploaded file is read |
| `deliveryVatAllocation`, `inventoryValuation` | fixed | `proportional_net`, `buying_price` | Shown, not changeable |

**Accounting Start Date.** The day the books begin is a fact of its own, not a versioned setting (`books` in the answer of `GET settings`; kept in `accountingState`):

| Field | Means |
| --- | --- |
| `startDate` | The first day of the books. Until the owner sets it: the first day of the month of the first entry, taken once and then kept (while the books are empty, the month of today) |
| `configured` | `true` once the owner set it |
| `taxObligationsFrom` | Optional: the day from which tax returns are due, when that is later than the start (costs before the business was registered). `null`: the start date |
| `effectiveTaxObligationsFrom` | The day that counts for the tax calendar |

- `PUT settings/books { startDate?, taxObligationsFrom?, note? }` (`accounting.settings`) sets it; a day in the future is refused (`400 ACCOUNTING_SETTINGS_INVALID`). The change is in the audit log (`books.start`).
- **Recording an older invoice never moves the start date or a deadline.** The invoice is booked on its own day and shows in every figure of its period; the start date changes only through this route.
- What depends on it: the open months the closing warns about begin with the start month (section 15); the system puts tax deadlines on the calendar only for periods that end on or after `effectiveTaxObligationsFrom` (section 11); the Gewerbesteuer history begins with the start year.
- What existed before the start is entered with its real dates: old invoices and expenses as documents (uploaded or by hand), unpaid supplier bills and unpaid customer invoices the same way (they stay open until a movement pays them, so they show as payables and receivables), old money movements as movements. The balance an account had on the first day is its `openingBalance` with `openingDate` (section 7).

A change that makes no sense answers `400 ACCOUNTING_SETTINGS_INVALID`. Two lists belong to the settings: the marketing channels (`options/marketing_channel`) and the payment methods (`options/payment_method`). A choice in use is switched off, not deleted (`409 ACCOUNTING_OPTION_IN_USE`).

<!-- docs:routes /v1/admin/accounting/settings /v1/admin/accounting/options -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/settings` | Admin: `accounting.read` | The accounting settings |
| PUT | `/v1/admin/accounting/settings/books` | Admin: `accounting.settings` | Set the Accounting Start Date |
| GET | `/v1/admin/accounting/settings/history` | Admin: `accounting.read` | Every version of the accounting settings |
| PATCH | `/v1/admin/accounting/settings` | Admin: `accounting.settings` | Change accounting settings |
| GET | `/v1/admin/accounting/options/{list}` | Admin: `accounting.read` | A list the owner keeps: marketing channels or payment methods |
| POST | `/v1/admin/accounting/options/{list}` | Admin: `accounting.settings` | Add an entry to a list |
| PATCH | `/v1/admin/accounting/options/{list}/{id}` | Admin: `accounting.settings` | Rename an entry of a list, switch it on or off, or move it |
| DELETE | `/v1/admin/accounting/options/{list}/{id}` | Admin: `accounting.settings` | Delete an entry of a list that is not in use |

<!-- docs:end -->

## 3. Categories

Every cost belongs to a category, and a category has a **classification** that decides where its amounts count. The books start with 17 categories (`standard`); the owner adds, renames, reorders and switches off as needed (`custom: true` on the ones the owner created). A new category shows on every screen and in every report as soon as something is booked under it: nothing is hard-wired to a name.

| Classification | Counts as | Shows in the sections |
| --- | --- | --- |
| `product_purchase` | Goods bought. No expense of the management view (the cost of what was sold is); an expense of the EÜR when paid | purchases, supplier, expenses |
| `cost_of_goods_sold` | Cost of goods, entered directly | purchases |
| `operating_expense`, `administrative_expense`, `labour_expense` | Operating expense | expenses |
| `marketing_expense` | Operating expense | marketing, expenses |
| `delivery_expense` | Operating expense | delivery, expenses |
| `supplier_service_expense` | Operating expense | supplier, expenses |
| `packaging_expense` | Operating expense | packaging, expenses |
| `payment_fee_expense` | Operating expense | expenses |
| `asset_purchase` | An asset: no expense; its depreciation is the tax adviser's | expenses |
| `tax_document`, `supporting_document` | Kept, without amounts in the books | tax, supporting |

- A name is used once (`409 ACCOUNTING_CATEGORY_NAME_TAKEN`). A category with records is switched off, not deleted (`409 ACCOUNTING_CATEGORY_IN_USE`); a switched-off one takes no new record (`409 ACCOUNTING_CATEGORY_INACTIVE`) and keeps its old ones in every report.
- The two categories the system books under by itself (`system: true`: Product Purchases, Payment Processing) can be renamed, not deleted.
- A category proposes the tax treatment, the VAT rate and the DATEV account (`accountCode`) of its records; a subcategory can have an account of its own.

<!-- docs:routes /v1/admin/accounting/categories -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/categories` | Admin: `accounting.read` | The categories and their subcategories |
| POST | `/v1/admin/accounting/categories` | Admin: `accounting.categories_create` | Create a category |
| PUT | `/v1/admin/accounting/categories/order` | Admin: `accounting.categories_edit` | Put the categories in an order |
| PATCH | `/v1/admin/accounting/categories/{id}` | Admin: `accounting.categories_edit` | Rename or reclassify a category |
| POST | `/v1/admin/accounting/categories/{id}/activate` | Admin: `accounting.categories_deactivate` | Switch a category on again |
| POST | `/v1/admin/accounting/categories/{id}/deactivate` | Admin: `accounting.categories_deactivate` | Switch a category off |
| DELETE | `/v1/admin/accounting/categories/{id}` | Admin: `accounting.categories_delete` | Delete a category that was never used |
| POST | `/v1/admin/accounting/categories/{id}/subcategories` | Admin: `accounting.categories_create` | Add a subcategory |
| PATCH | `/v1/admin/accounting/categories/{id}/subcategories/{subcategoryId}` | Admin: `accounting.categories_edit` | Rename a subcategory, or give it an account or a place |
| POST | `/v1/admin/accounting/categories/{id}/subcategories/{subcategoryId}/activate` | Admin: `accounting.categories_deactivate` | Switch a subcategory on again |
| POST | `/v1/admin/accounting/categories/{id}/subcategories/{subcategoryId}/deactivate` | Admin: `accounting.categories_deactivate` | Switch a subcategory off |
| DELETE | `/v1/admin/accounting/categories/{id}/subcategories/{subcategoryId}` | Admin: `accounting.categories_delete` | Delete a subcategory that was never used |

<!-- docs:end -->

## 4. The books

`accountingEntries` is the only place amounts are added up from. An entry is one amount of one kind on one day:

| Field | Means |
| --- | --- |
| `key` | Unique: what the entry is. Writing the same thing twice changes nothing (no duplicates) |
| `basis` | `accrual` (the day of the invoice) or `cash` (the day the money moved) |
| `side`, `kind` | `income` or `expense`; the classification (for income: `product_sales`, `delivery_revenue`, `other_revenue`) |
| `date`, `vatDate`, `originalDate` | The day it counts; the day its VAT counts (section 9); the day it had before a closed month moved it |
| `certainty` | `confirmed` (an invoice, a credit note, a real fee, an approved document) or `estimated` (the buying price an order kept: an operational figure until the supplier's invoice is in the books) |
| `vatOnPayment` | An advance invoice: the VAT of what is paid before the delivery counts on the day of the payment (section 9) |
| `net`, `vat`, `gross`, `vatRate` | The amounts |
| `deductibleVat`, `amount` | The Vorsteuer that may be deducted; the cost to the business (`net` plus the VAT that may not be deducted) |
| `treatment` | `taxable`, `zero_rated`, `exempt`, `reverse_charge`, `non_deductible`, `partially_deductible`, `no_vat` |
| `source` | Where it comes from: `invoice`, `credit_note`, `refund`, `order`, `document`; with its id and number |
| `categoryId`, `subcategoryId`, `campaignId`, `party`, `channel`, `orderNumber`, `transactionId` | What it belongs to |

- Every invoice is in the books twice: once by its date (`accrual`) and once by its payment (`cash`). A report reads one basis, never both.
- An entry is never changed. A correction takes the old entries back (`voidedAt`) and writes new ones; both stay.
- **A closed month takes no entry.** What belongs to a closed month is written into the first open month, with `originalDate` saying where it came from. Money movements dated in a closed month are refused (`409 ACCOUNTING_PERIOD_CLOSED`).
- **Nothing counts twice.** Each record has one key per line and basis; the goods of an order are in the books as an estimate (`cost_of_goods_sold`, `estimated`) and the supplier's invoice for the same goods as a purchase (`product_purchase`, `confirmed`), and a Profit & Loss reads one of the two, never the sum (section 8). The fee of a payment comes from the order or from the provider's statement, by the setting `paymentFees`, never from both.
- VAT is rounded per line or per rate group as the source did it, and a split (a part payment, a delivery fee over two rates) always adds up to the cent (`divide`, `settledShare` in `common/money.ts`).

## 5. Documents

A document is a supplier invoice, a credit note, a receipt, a notice of the tax office, a statement or another paper, and also a sale invoiced outside the shop (`direction: outgoing`).

1. **Upload** (`POST documents`, up to 20 files of 15 MB, PDF, JPEG, PNG or XML; the content is checked, not the name) under a category the person chooses. The file is encrypted (AES-256-GCM) before it is stored and is only read back through the API (see "The files" below).
2. **Reading.** An XRechnung (XML, CII or UBL) and a ZUGFeRD PDF carry the invoice as data: every field is taken from it (`extraction.method`: `xrechnung`, `zugferd`). A PDF with text is searched for the usual fields (`text`); what was not found for certain is listed in `extraction.uncertain` and `missing`. A scan or photo is not read (`readerAvailable: false`): no OCR service is connected, and its fields are typed in. **Nothing is guessed: a field that was not found stays empty.**
3. **Checks.** Each finding is an issue with a `code` and a severity. Errors block the approval: `MISSING_INVOICE_DATE`, `INVALID_DATE`, `MISSING_PARTY`, `NO_LINES`, `LINE_SUM_MISMATCH`, `VAT_MISMATCH`, `VAT_NOT_EXPECTED`, `TOTAL_NET_MISMATCH`, `TOTAL_VAT_MISMATCH`, `TOTAL_GROSS_MISMATCH`, `CURRENCY_UNSUPPORTED` (only EUR). Warnings do not: `MISSING_INVOICE_NUMBER`, `MISSING_TAX_ID`, `FUTURE_DATE`, `DUE_BEFORE_INVOICE`, `RECEIVED_BEFORE_INVOICE`, `UNUSUAL_VAT_RATE`, `DUPLICATE`, `PAYMENT_FEES_ALREADY_BOOKED` (a paper of Stripe, PayPal or Klarna under a payment fee category while the fees are booked from the orders: approving it would count the fee twice).
4. **Duplicates.** The same file, or the same supplier with the same invoice number, is marked (`duplicateOf`). Approving one needs `acceptDuplicate: true` (`409 ACCOUNTING_DOCUMENT_DUPLICATE`).
5. **Approval** writes the entries: one per line and basis. Only an approved document counts anywhere.
6. **Reopening** an approved document takes its entries back; it is refused while payments are assigned (`409 ACCOUNTING_DOCUMENT_HAS_PAYMENTS`).

| Status | Means | Next |
| --- | --- | --- |
| `uploaded`, `processing` | Stored; being read | `pending_review` |
| `pending_review` | Waits for a person | `approved`, `needs_correction` |
| `needs_correction` | A person sent it back, with a note | `pending_review` (after a change), `approved` |
| `approved` | In the books | `pending_review` (reopened) |

- A line has `net`, `vatRate` and a tax treatment. `reverse_charge`: the VAT is owed and deducted by the business in the same period. `non_deductible`: the VAT is a cost. `partially_deductible` with `deductiblePercent`: that share is deducted, the rest is a cost. `businessPercent` below 100: only that share is a business cost at all.
- A line can have a category, subcategory and campaign of its own; else the document's.
- **The days of a document are kept apart**: `invoiceDate`, `receivedDate` (the day the invoice arrived), `deliveryDate` or `serviceFrom`/`serviceTo`, `dueDate`, the days it was paid (its payments, `paidAt`), and the day its VAT counts. That last one is worked out (`data.taxRecognition`: `date`, `rule`, `receivedAssumed`, `onPayment`; per line `lines[].taxDate`) or set by a person (`taxDate`). The rules are in section 9.
- `paidPrivately: true`: the owner paid from private money. The cost counts as paid on the invoice date and as money the owner put in; no movement on a business account is needed.
- Payment status (`unpaid`, `partial`, `paid`, `not_applicable`) comes only from the money movements assigned to the document (section 7).
- Comments: a `comment`, or a `request` that stays open until someone resolves it (the tax adviser asking for a missing paper).

**The files.** (`documents/document-files.service.ts`, `documents/document-security.service.ts`)

- **Key.** `ACCOUNTING_FILES_KEY` (64 hex characters) encrypts, separate from every other key. In production a file is stored only with this key: without it an upload answers `503 ACCOUNTING_FILES_KEY_MISSING` and the dashboard says so; the shop itself keeps running. Outside production a key derived from `TOTP_ENCRYPTION_KEY` stands in, and it still reads files that were stored under it.
- **Format.** `RFA1` + the id of the key (4 bytes) + IV (12) + tag (16) + ciphertext; the head is covered by the tag. The id of a key is the first eight hex characters of its SHA-256: it names the key without giving anything of it away, and is kept on the document (`file.keyId`). A key itself is never returned by the API or written to a log.
- **Changing the key without losing a file.** (1) Put the new key into `ACCOUNTING_FILES_KEY` and the old one into `ACCOUNTING_FILES_KEYS_PREVIOUS` (several, comma-separated); restart. Every file stays readable. (2) `POST security/reencrypt` until `remaining` is 0: each file is opened, compared with the fingerprint taken at upload, written under the new key at a **new** place, opened again as a check, and only then the document is pointed to it and the old place given up. A failure at any step leaves the old file as it is. (3) `GET security` lists the old key under `removableKeyIds`: now it can be removed.
- **A key that is missing does not destroy anything.** The files under it are reported (`unreadable`, the notification `files_key_missing`, `503 ACCOUNTING_FILE_UNREADABLE` when one is opened, with the id of the key that is needed) and open again as soon as the key is back.
- **Backup.** `POST security/backup` answers a ZIP of the files exactly as they lie in the storage, still encrypted, with `manifest.json` (document, reference, name, both fingerprints, key id). Up to `limit` files or 150 MB per archive; the headers `X-Backup-Complete` and `X-Backup-Next-Cursor` say whether more follow. The archive is useless without the key, so it can be kept anywhere; the key is kept somewhere else ([security](../../architecture/security.md), section 11).
- **Recovery.** `POST security/restore` takes such an archive and puts back only files that are gone or no longer open, each only after the copy was opened with a configured key and matched the fingerprint of the document. Intact files are not touched. `POST security/verify` checks files in batches.
- **Access.** A file is read with `accounting.read`, exported with `accounting.export`; the security routes need `accounting.settings` (the owner). There is no public or signed link to a file.
- **Audit.** Every upload, change, approval and deletion was already in the audit log; now also every opening (`document.file.view`), every download (`document.file.download`, also of an archive), every backup (`security.backup`), key change (`security.reencrypt`) and restore (`security.restore`).

<!-- docs:routes /v1/admin/accounting/security -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/security` | Admin: `accounting.settings` | The encryption of the documents: keys in use and what is to do |
| POST | `/v1/admin/accounting/security/verify` | Admin: `accounting.settings` | Check that the stored files can be opened and are unchanged |
| POST | `/v1/admin/accounting/security/reencrypt` | Admin: `accounting.settings` | Encrypt the files again with the current key |
| POST | `/v1/admin/accounting/security/backup` | Admin: `accounting.settings` | An encrypted backup of the document files |
| POST | `/v1/admin/accounting/security/restore` | Admin: `accounting.settings` | Put lost files back from a backup |

<!-- docs:end -->

<!-- docs:routes /v1/admin/accounting/documents -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/documents` | Admin: `accounting.read` | The documents |
| GET | `/v1/admin/accounting/documents/counts` | Admin: `accounting.read` | How many documents wait in each status |
| POST | `/v1/admin/accounting/documents` | Admin: `accounting.upload` | Upload documents |
| POST | `/v1/admin/accounting/documents/manual` | Admin: `accounting.records` | Enter a record by hand |
| POST | `/v1/admin/accounting/documents/download` | Admin: `accounting.export` | The files of several documents as one ZIP |
| GET | `/v1/admin/accounting/documents/{id}` | Admin: `accounting.read` | One document with everything about it |
| GET | `/v1/admin/accounting/documents/{id}/file` | Admin: `accounting.read` | The file of a document, as it was uploaded |
| PATCH | `/v1/admin/accounting/documents/{id}` | Admin: `accounting.correct` | Correct the fields of a document |
| PUT | `/v1/admin/accounting/documents/{id}/classification` | Admin: `accounting.classify` | File a document under a category, subcategory or campaign |
| POST | `/v1/admin/accounting/documents/{id}/file` | Admin: `accounting.upload` | Add the paper to a record that was entered by hand |
| POST | `/v1/admin/accounting/documents/{id}/extract` | Admin: `accounting.correct` | Read the file of a document again |
| POST | `/v1/admin/accounting/documents/{id}/needs-correction` | Admin: `accounting.correct` | Send a document back for correction |
| POST | `/v1/admin/accounting/documents/{id}/approve` | Admin: `accounting.approve` | Approve a document |
| POST | `/v1/admin/accounting/documents/{id}/reopen` | Admin: `accounting.edit` | Reopen an approved document |
| POST | `/v1/admin/accounting/documents/{id}/comments` | Admin: `accounting.comment` | Comment on a document |
| POST | `/v1/admin/accounting/documents/{id}/comments/{commentId}/resolve` | Admin: `accounting.comment` | Mark a request as dealt with |
| DELETE | `/v1/admin/accounting/documents/{id}` | Admin: `accounting.edit` | Delete a document that was uploaded by mistake |

<!-- docs:end -->

## 6. Sales of the shop

Nothing is typed in for the shop. The invoices, credit notes, refunds, payment fees and order costs that exist are read into the books, each once:

- An **invoice** becomes entries per VAT rate, goods (`product_sales`) and delivery (`delivery_revenue`) apart, with exactly the net and VAT the invoice shows. The delivery fee is spread over the VAT rates in proportion to the net goods (`deliveryVatAllocation`). The `cash` entries carry the day of the payment.
- A **credit note** becomes negative entries by its date (`accrual`); the **refund** that pays it becomes negative `cash` entries on the day it was completed. A discount is never an expense: it is already less revenue on the invoice.
- The **fee of the payment** (the real Stripe fee kept on the order) becomes an expense under Payment Processing, and the **buying price of the goods** of the order becomes its cost of goods (`cost_of_goods_sold`), both as the [order profit](../order-profit.md) has them. The fee is a confirmed cost; the buying price is an estimate (`certainty: estimated`, section 8). A correction of an order writes the difference.
- Sales outside the shop (`offline`, `wholesale`) are documents with `direction: outgoing`.

Worked example, confirmed by `test/accounting-sales-payments.e2e-spec.ts`: an order of 2 × 2.73 € at 7 %, 2.98 € at 19 % and 4.99 € delivery is invoiced with 13.43 €; the books hold exactly 13.43 € gross on both bases, and reading the shop again adds nothing.

**When the shop is read** (`sales/sales-sync.service.ts`, `sales/sales-sync-jobs.service.ts`):

| When | How |
| --- | --- |
| In the background | A timer of the accounting module: 60 seconds after the start, then every `ACCOUNTING_SYNC_INTERVAL_SECONDS` (300; 60 to 3,600). The books stay current with nobody in the panel |
| With the scheduled jobs | `POST /v1/jobs/run` runs it last and reports it under `accounting`; a failure there does not fail the other jobs |
| When a screen opens | Before the figures are read. A failure does not stop the screen: it shows what is in the books, and the notification says they may be behind |
| Before a report is exported | Strict: when the shop cannot be read, the export answers `503 ACCOUNTING_SYNC_FAILED` instead of handing out figures that may be incomplete |
| "Sync now" | `POST sync` (`{ full: true }` reads everything again); answers the result with `sync`, or `503 ACCOUNTING_SYNC_FAILED` |

- **Status** (`GET sync`): `status` (`ok`, `failed`, `never`), `running`, `lastSyncAt` (the last run that went through), `lastAttemptAt`, `failures` (in a row), `lastError { message, at }`, `lastResult`, and `automatic { everySeconds, nextRunAt, retryInSeconds }`.
- **Retry.** After a failed run the timer comes back after 1 minute, then 2, 4, … never later than the interval, until a run goes through.
- **Notification.** While the last run failed, `GET notifications` and the dashboard carry `sync_failed` (severity `danger`) with the time of the last good run.
- **No duplicates.** Every entry has a unique key made of what it is (the invoice and its rate, the refund, the order and its fee); writing it again changes nothing, also when two runs overlap. A unique index enforces it.
- The existing shop code was not changed for this: the module reads the collections of the shop and writes only its own.

<!-- docs:routes /v1/admin/accounting/sales-invoices /v1/admin/accounting/sync -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/sales-invoices` | Admin: `accounting.read` | The sales invoices and credit notes |
| GET | `/v1/admin/accounting/sales-invoices/summary` | Admin: `accounting.read` | What was invoiced in a range |
| POST | `/v1/admin/accounting/sales-invoices/download` | Admin: `accounting.export` | Several sales invoices as PDFs in one ZIP |
| GET | `/v1/admin/accounting/sales-invoices/{number}/pdf` | Admin: `accounting.read` | The PDF of an invoice or credit note of the shop |
| GET | `/v1/admin/accounting/sync` | Admin: `accounting.read` | When the sales of the shop were last read into the books |
| POST | `/v1/admin/accounting/sync` | Admin: `accounting.records` | Read the sales of the shop into the books now |

<!-- docs:end -->

## 7. Payments

- **Accounts**: `bank`, `cash`, `stripe`, `paypal`, `private`, `other`. Two exist from the start: Stripe (its balance is calculated: what customers paid, less refunds through Stripe, less fees, less payouts) and Owner (private).
- A **movement** has an account, a day, an amount (positive in, negative out) and a type: `payment`, `tax`, `owner_contribution`, `owner_withdrawal`, `shop_refund`, `other`, `unassigned`; a `transfer` is a pair between two accounts (a Stripe payout to the bank).
- **Allocations** say what a movement pays: documents and tax obligations, in parts or whole, several per movement. The sum cannot exceed the movement or what is open on the document (`ACCOUNTING_ALLOCATION_INVALID`). An allocation to a document writes its `cash` entries for exactly the share paid.
- Transfers and private money change balances and never the profit. A refund of the shop paid by bank is recorded with its `refundNumber` and is not counted twice.
- **Bank import**: a CSV of the bank (date, amount, counterparty, reference; German number and date formats) or a CAMT.053 XML. A line already imported is skipped. `auto-match` assigns a movement to a document when the amount is the open amount and the invoice number or the supplier is found in it; `suggestions` lists candidates for the rest.

<!-- docs:routes /v1/admin/accounting/accounts /v1/admin/accounting/transactions -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/accounts` | Admin: `accounting.read` | The accounts with their balances |
| POST | `/v1/admin/accounting/accounts` | Admin: `accounting.payments` | Add an account |
| PATCH | `/v1/admin/accounting/accounts/{id}` | Admin: `accounting.payments` | Change an account |
| DELETE | `/v1/admin/accounting/accounts/{id}` | Admin: `accounting.payments` | Delete an account that has no movement |
| GET | `/v1/admin/accounting/transactions` | Admin: `accounting.read` | The movements of money |
| GET | `/v1/admin/accounting/transactions/summary` | Admin: `accounting.read` | Money in and out, and what is open |
| POST | `/v1/admin/accounting/transactions` | Admin: `accounting.payments` | Record a movement, with what it pays |
| POST | `/v1/admin/accounting/transactions/transfer` | Admin: `accounting.payments` | Move money between two own accounts |
| POST | `/v1/admin/accounting/transactions/import` | Admin: `accounting.reconcile` | Import a statement of the bank |
| POST | `/v1/admin/accounting/transactions/auto-match` | Admin: `accounting.reconcile` | Assign the movements whose document is beyond doubt |
| GET | `/v1/admin/accounting/transactions/{id}` | Admin: `accounting.read` | One movement with what it pays |
| GET | `/v1/admin/accounting/transactions/{id}/suggestions` | Admin: `accounting.read` | The documents a movement most likely pays |
| PATCH | `/v1/admin/accounting/transactions/{id}` | Admin: `accounting.payments` | Say what a movement is, correct its texts |
| PUT | `/v1/admin/accounting/transactions/{id}/allocations` | Admin: `accounting.reconcile` | Set what a movement pays |
| DELETE | `/v1/admin/accounting/transactions/{id}` | Admin: `accounting.payments` | Delete a movement |

<!-- docs:end -->

## 8. Profit & Loss

Two views of the same books (`GET profit-loss?view=management|tax`):

**Management** (by invoice date, `accrual`):

```
net revenue        = product sales + delivery revenue + other revenue   (without VAT, credit notes taken off)
gross profit       = net revenue − cost of goods sold
operating profit   = gross profit − operating expenses
```

- **Cost of goods** (`costOfGoods` in the answer: `method`, `amount`, `certainty`, `confirmed`, `estimated`, `notInvoiced`):

  | `costOfGoods` | The amount is | Certainty |
  | --- | --- | --- |
  | `supplier_invoices` (default) | The approved supplier invoices for goods of the span (`product_purchase`) plus cost of goods entered directly | `confirmed` |
  | `inventory_change` | Opening inventory + goods invoiced − closing inventory, counting only the stock that belongs to the business (section 13); without two inventories the supplier invoices are used and the answer says so (`fallback: true`) | `confirmed` |
  | `order_costs` | The buying price each paid order kept | `estimated` |

  `confirmed` and `estimated` are always both in the answer, whichever is the amount, and `notInvoiced` is how far the estimate of what was sold exceeds what suppliers have invoiced (a hint that invoices are missing; never negative). The two are never added.
- **Operational profitability** (`GET profitability`, the order profit, the marketing figures) keeps using the order costs and says so: `costBasis: order_costs`, `certainty: estimated`. Nothing kept on an order is changed, so old orders keep their profit.
- **Payment fees** are the real fee of each payment (the Stripe balance transaction kept on the order; a PayPal or Klarna payment runs through Stripe and has its fee there too). A provider that is paid outside Stripe is recorded with its statements as documents.
- Operating expenses are every category with an operating classification (section 3), at `amount`. Goods bought (`productPurchases`) and assets (`investments`) are shown as well.

**Tax** (`accountingMethod: euer`, by the day of payment, `cash`):

```
Betriebseinnahmen = sales received (net) + Umsatzsteuer received + VAT refunds from the tax office
Betriebsausgaben  = goods paid + operating expenses paid + Vorsteuer paid + VAT paid to the tax office
Gewinn            = Betriebseinnahmen − Betriebsausgaben
```

Assets are not deducted (`assetPurchases`, for the tax adviser's depreciation). Gewerbesteuer is no expense. With `accountingMethod: bilanz` the tax view follows the accrual figures.

Worked example, confirmed by `test/accounting-reports.e2e-spec.ts`: in one month goods for 100.00 € + 7 % are bought and paid, adverts for 50.00 € + 19 % and labour for 200.00 € (a category the owner created) are invoiced and not paid. Management: cost of goods 100.00 € (the supplier's invoice, `confirmed`), operating expenses 250.00 €, operating profit −350.00 €. Tax: goods 100.00 €, Vorsteuer paid 7.00 €, profit −107.00 €.

`GET profitability?by=product|category|brand` ranks what was sold by revenue, cost and profit, from the paid orders of the span as the order profit calculates them. Every figure can be opened: `GET entries` lists the entries behind it.

## 9. VAT

```
Zahllast = Umsatzsteuer + VAT owed under reverse charge − deductible Vorsteuer
```

- **Umsatzsteuer**: `ist` counts an invoice of the shop when the customer paid (`cash` entries); `soll` when it was issued (`accrual`). Per rate, with the part on delivery charges and the corrections from credit notes and refunds.
- **Vorsteuer** counts on the day of its tax recognition (`vatDate`) under either method, at `deductibleVat`: per rate and category, with what is not or only partly deductible shown apart. The day is worked out by `documents/tax-recognition.ts`:

  | Case | The VAT counts | `rule` |
  | --- | --- | --- |
  | A bill for something already delivered | On the later of the day the invoice was received and the day of the delivery (or the end of the service). No `receivedDate` entered: the invoice date stands in, and `receivedAssumed` says so | `invoice_received` |
  | An invoice that comes before the delivery (advance invoice) | As far as it is paid before the delivery: on the day of the payment (not before the receipt). The rest: on the day of the delivery | `advance_invoice` |
  | Reverse charge (§ 13b UStG) | On the invoice date, at the latest at the end of the month after the service; owed and deducted on the same day. The receipt does not matter | `reverse_charge` |
  | A sale of the business outside the shop | On the day of the delivery; without one, the invoice date | `delivery`, `invoice` |
  | A person set `taxDate` | On that day | `manual` |

  The cost itself still counts by the invoice date (management view) or the payment (EÜR); only the VAT follows this day. For an advance payment the books write two entries without a net amount that move the paid share of the VAT to the day of the payment; they go when the payment is taken back, and the VAT of the invoice in sum stays what the invoice says. **These rules are a starting point to confirm with the tax adviser**; imports, permanent services and other special cases are set by hand with `taxDate`.
- A negative Zahllast is a refund to expect (`refundExpected`).
- `settlement` sets the Zahllast of a period against what was paid for it (the movements assigned to its obligation on the tax calendar).
- The report `vat_return` lays the figures out as the Umsatzsteuer-Voranmeldung asks for them (Kennzahlen 81, 86, 66, 67, 83). It is a summary for the return, not the return.

Worked example (the month above): Vorsteuer 7.00 € + 9.50 € = 16.50 €, no Umsatzsteuer, Zahllast −16.50 €. Advance invoice, confirmed by `test/accounting-adjustments.e2e-spec.ts`: goods for 200.00 € + 7 % invoiced on the 5th, delivered on the 20th of the next month, half paid on the 10th: 7.00 € Vorsteuer count on the 10th, 7.00 € with the delivery.

## 10. Gewerbesteuer

An estimate for the calendar year (`tax/trade-tax.ts`):

```
Gewerbeertrag     = profit of the tax view + adjustments of the tax adviser
                    rounded down to full 100 €, never below 0
taxable amount    = Gewerbeertrag − Freibetrag (24,500 €), never below 0
Steuermessbetrag  = taxable amount × 3.5 %
Gewerbesteuer     = Steuermessbetrag × Hebesatz (430 %)
```

| Profit | Taxable | Steuermessbetrag | Gewerbesteuer |
| ---: | ---: | ---: | ---: |
| 24,500 € | 0 € | 0.00 € | 0.00 € |
| 25,000 € | 500 € | 17.50 € | 75.25 € |
| 30,000 € | 5,500 € | 192.50 € | 827.75 € |
| 40,000 € | 15,500 € | 542.50 € | 2,332.75 € |
| 100,000 € | 75,500 € | 2,642.50 € | 11,362.75 € |

- The Freibetrag is the year's: the date filter of a screen never changes how much of it is used.
- **The rounding belongs to the tax, not to the notices.** `roundedIncome` (full 100 €) is what the tax is calculated from. `usedAllowance`, `utilization` and `alert` follow the Gewerbeertrag to the cent: `alert` is the highest of 75, 90 and 100 % that is reached, at exactly 18,375.00 €, 22,050.00 € and 24,500.00 € with the default Freibetrag (`alertThresholds` lists the amounts for the Freibetrag in force). 18,374.99 € raises none; 18,375.00 € raises 75.
- While the year runs the profit is the year's so far (`preliminary: true`), with a straight-line forecast to the end of the year (`yearEnd`).
- `paid` is what was paid on the Gewerbesteuer obligations of the year; `outstanding` and `overpaid` follow.
- Gewerbesteuer is not deducted from any profit.

## 11. Tax calendar

- The system puts on the calendar, per year: the Umsatzsteuer-Voranmeldungen (monthly or quarterly, due the 10th of the month after the period; a month later with Dauerfristverlängerung), the Umsatzsteuer-Jahreserklärung, the Gewerbesteuererklärung and the EÜR (due on `annualReturnsDue` of the year after).
- A deadline on a Saturday, Sunday or public holiday (nationwide, and of `federalState` when set) moves to the next working day.
- **Deadlines follow the real obligations**: nothing is put on the calendar for a period that ended before `effectiveTaxObligationsFrom` (section 2), and recording an older invoice adds none.
- The owner adds obligations by hand (a Gewerbesteuer or income tax prepayment from a notice) and sets the amount of any.
- An obligation is paid only by the money movements assigned to it. States: `upcoming`, `due_soon` (14 days), `overdue`, `filed`, `done`.

<!-- docs:routes /v1/admin/accounting/vat /v1/admin/accounting/trade-tax /v1/admin/accounting/tax-calendar -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/vat` | Admin: `accounting.read` | Umsatzsteuer of a calendar period |
| GET | `/v1/admin/accounting/vat/history` | Admin: `accounting.read` | The VAT settlements of a year, period by period |
| GET | `/v1/admin/accounting/trade-tax` | Admin: `accounting.read` | The Gewerbesteuer estimate of a year |
| GET | `/v1/admin/accounting/trade-tax/history` | Admin: `accounting.read` | The Gewerbesteuer estimates of the last years, five at most |
| PUT | `/v1/admin/accounting/trade-tax/{year}/adjustments` | Admin: `accounting.tax` | Set the adjustments to the Gewerbeertrag of a year |
| GET | `/v1/admin/accounting/tax-calendar` | Admin: `accounting.read` | The tax calendar of a year |
| GET | `/v1/admin/accounting/tax-calendar/{id}` | Admin: `accounting.read` | One tax obligation |
| POST | `/v1/admin/accounting/tax-calendar` | Admin: `accounting.tax` | Enter a tax obligation |
| PATCH | `/v1/admin/accounting/tax-calendar/{id}` | Admin: `accounting.tax` | Change a tax obligation |
| DELETE | `/v1/admin/accounting/tax-calendar/{id}` | Admin: `accounting.tax` | Delete an obligation entered by hand that nothing was paid on |

<!-- docs:end -->

## 12. Marketing

- A campaign has a channel, a period, a budget and a status: `planned`, `active`, `paused`, `completed`.
- **Spending** is every entry with the campaign on it (documents and lines assigned to it).
- **Orders** are attributed by a discount code of the campaign, or by hand (order numbers); by hand wins. An order counts for one campaign: a code or order number already used by another campaign is refused (`409 ACCOUNTING_CAMPAIGN_IN_USE`). The shop keeps no UTM parameters, so attribution by UTM is not available (`attribution.utm.available: false`).
- Figures of the attributed orders come from the order profit: net revenue, product, delivery and other costs.

```
contribution     = net revenue − product costs − delivery costs − other costs − spending
ROAS             = net revenue ÷ spending
cost per order   = spending ÷ orders
acquisition cost = spending ÷ new customers   (a first paid order)
ROI              = contribution ÷ spending
```

A ratio with nothing to divide by is `null`, not zero. A campaign that a document names cannot be deleted (`409 ACCOUNTING_CAMPAIGN_IN_USE`); it is set to `completed`.

<!-- docs:routes /v1/admin/accounting/marketing -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/marketing/overview` | Admin: `accounting.read` | The figures of marketing over a range |
| GET | `/v1/admin/accounting/marketing/campaigns` | Admin: `accounting.read` | The campaigns with spending and performance |
| GET | `/v1/admin/accounting/marketing/campaigns/{id}` | Admin: `accounting.read` | One campaign |
| POST | `/v1/admin/accounting/marketing/campaigns` | Admin: `accounting.records` | Create a campaign |
| PATCH | `/v1/admin/accounting/marketing/campaigns/{id}` | Admin: `accounting.records` | Change a campaign |
| DELETE | `/v1/admin/accounting/marketing/campaigns/{id}` | Admin: `accounting.records` | Delete a campaign that no document names |

<!-- docs:end -->

## 13. Inventory

- The value of the stock is units × buying price of each pack size, as the catalogue has them now. Pack sizes without a buying price are counted (`withoutCost`) and valued at 0.
- **Whose the stock is** is decided per pack size, and both kinds exist side by side:

  | Decision for a pack size | Counts as |
  | --- | --- |
  | none | The setting `inventoryOwnership` (default `supplier`) |
  | `supplier` | The supplier's: shown for information, no asset of the business |
  | `own` | The business's own: in the inventory valuation |
  | `own` with `ownQuantity` | That many units are the business's own, the rest the supplier's (`mixed`); never more than are in stock |

  `PUT inventory/ownership { items: [{ variantId, ownership: own | supplier | default, ownQuantity? }], note? }` (`accounting.records`, audited as `inventory.ownership`) sets it; `default` takes a decision back. The decisions are kept by the accounting module (`inventoryOwnerships`): the product, its stock and its prices are not touched.
- `GET inventory`: `current` carries `units`, `value` (everything in the stock list), `ownUnits`, `ownValue` (**the inventory valuation of the business**), `supplierUnits`, `supplierValue`, `defaultOwnership`; each item `ownership` (`own`, `supplier`, `mixed`), `ownershipSet`, `ownQuantity`, `supplierQuantity`, `ownValue`, `supplierValue`.
- An **inventory** (`POST inventory/snapshots`) keeps the stock of that moment with whose it was (`ownUnits`, `ownValue`, per item too), so a later change of a decision does not rewrite an old count. The cost of goods by `inventory_change` needs one at the start and one at the end of a span and uses the own values only.
- Movements by reason come from the stock ledger of the shop, valued at today's buying price. Damaged and expired goods are not recorded by the shop (`null`).

## 14. Cash flow

Money in and out of the business accounts (all but `private`) and of Stripe, by what it was: customer payments, tax refunds, owner contributions; costs by category, refunds, tax payments, owner withdrawals. Transfers between business accounts are neutral.

```
closing balance = opening balance + money in − money out      (unexplained = the difference, expected 0)
```

The **forecast** for 30, 60 and 90 days adds what is known: funds available, pending payouts and receivables due, less bills due and tax amounts due. It is marked `forecast: true` and is no promise.

## 15. Monthly closing

A month has a checklist of 16 points. Nine are read from the books (`automatic`): sales synchronized, extracted documents reviewed, bank, Stripe and PayPal reconciled, refunds verified, missing invoices and missing documents resolved, unmatched transactions resolved. Seven are confirmed by a person (`manual`): purchase invoices uploaded, expenses, marketing and delivery and supplier costs recorded, custom categories reviewed, VAT verified, review by the tax adviser. An automatic point can also be confirmed by hand, with a note.

- The months the dashboard warns about as still open begin with the month of the Accounting Start Date (section 2); earlier months hold historical records and are closed only if the owner wants to lock them.
- A month that is still running cannot be closed; one with open points only with `acceptOpenPoints: true`, and the open points are written into its history (`409 ACCOUNTING_PERIOD_NOT_READY`).
- Closing keeps the figures of the month (Profit & Loss, tax profit, VAT, cash flow) as a snapshot and locks it (section 4).
- Opening it again needs `accounting.reopen` and a reason. Both are in the audit log.

<!-- docs:routes /v1/admin/accounting/periods -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/periods` | Admin: `accounting.read` | The months of a year with their status |
| GET | `/v1/admin/accounting/periods/{month}` | Admin: `accounting.read` | The checklist of a month |
| POST | `/v1/admin/accounting/periods/{month}/confirmations` | Admin: `accounting.close` | Confirm a point of the checklist |
| POST | `/v1/admin/accounting/periods/{month}/close` | Admin: `accounting.close` | Close a month |
| POST | `/v1/admin/accounting/periods/{month}/reopen` | Admin: `accounting.reopen` | Open a closed month again |

<!-- docs:end -->

## 16. Screens, reports and export

<!-- docs:routes /v1/admin/accounting/dashboard /v1/admin/accounting/notifications /v1/admin/accounting/entries /v1/admin/accounting/profit-loss /v1/admin/accounting/profitability /v1/admin/accounting/purchases /v1/admin/accounting/expenses /v1/admin/accounting/costs /v1/admin/accounting/refunds /v1/admin/accounting/cash-flow /v1/admin/accounting/inventory -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/dashboard` | Admin: `accounting.read` | The accounting dashboard |
| GET | `/v1/admin/accounting/notifications` | Admin: `accounting.read` | What needs attention |
| GET | `/v1/admin/accounting/entries` | Admin: `accounting.read` | The entries behind a figure |
| GET | `/v1/admin/accounting/profit-loss` | Admin: `accounting.read` | Profit & Loss |
| GET | `/v1/admin/accounting/profitability` | Admin: `accounting.read` | Profit by product, shop category or brand |
| GET | `/v1/admin/accounting/purchases/summary` | Admin: `accounting.read` | Purchase Invoices: the summary |
| GET | `/v1/admin/accounting/expenses/summary` | Admin: `accounting.read` | Business Expenses: the summary |
| GET | `/v1/admin/accounting/costs/delivery` | Admin: `accounting.read` | Delivery: revenue against carrier costs |
| GET | `/v1/admin/accounting/costs/supplier` | Admin: `accounting.read` | Supplier Costs |
| GET | `/v1/admin/accounting/costs/packaging` | Admin: `accounting.read` | Packaging |
| GET | `/v1/admin/accounting/refunds` | Admin: `accounting.read` | Refunds & Credit Notes |
| GET | `/v1/admin/accounting/cash-flow` | Admin: `accounting.read` | Cash flow |
| GET | `/v1/admin/accounting/inventory` | Admin: `accounting.read` | Inventory valuation |
| GET | `/v1/admin/accounting/inventory/snapshots` | Admin: `accounting.read` | The inventories that were taken |
| GET | `/v1/admin/accounting/inventory/snapshots/{id}` | Admin: `accounting.read` | One inventory with every pack size |
| GET | `/v1/admin/accounting/inventory/ownership` | Admin: `accounting.read` | The pack sizes whose ownership was set |
| PUT | `/v1/admin/accounting/inventory/ownership` | Admin: `accounting.records` | Say whose the stock of pack sizes is |
| POST | `/v1/admin/accounting/inventory/snapshots` | Admin: `accounting.records` | Take an inventory |

<!-- docs:end -->

**Reports.** 29 reports, each a list of tables built from the same figures as the screens (`GET reports`, `GET reports/{id}`):

`financial_summary`, `sales_invoices`, `purchase_invoices`, `expenses`, `expense_categories`, `expense_subcategories`, `delivery_supplier_costs`, `packaging_costs`, `marketing_expenditure`, `marketing_campaigns`, `labour_costs`, `custom_categories`, `output_vat`, `input_vat`, `vat_payable`, `vat_return`, `trade_tax`, `profit_loss`, `euer`, `cash_flow`, `bank_transactions`, `provider_transactions`, `receivables`, `payables`, `refunds_credit_notes`, `inventory`, `tax_payments`, `missing_documents`, `documents`.

**Export** (`POST reports/export`, `accounting.export`):

| `format` | Answer |
| --- | --- |
| `pdf` | The chosen reports in one PDF (A4 across) |
| `xlsx` | One workbook, a sheet per table; amounts are numbers |
| `csv` | One file for one report, a ZIP of files for several; semicolons, decimal comma, UTF-8 with byte order mark; a cell that begins like a formula is made text |
| `datev` | A DATEV Buchungsstapel (EXTF 700, Windows-1252) |
| `zip` | The package for the tax adviser |

- A report says `preliminary` until every month of its span is closed; the PDF, the workbook and the README of the package say it too.
- **DATEV.** With an EÜR the bookings follow the money (the day of payment), with a balance sheet the invoices. An expense is booked to the account of its category with the tax key 9 (19 %), 8 (7 %) or 94 (reverse charge); revenue to the automatic accounts of the settings; owner money, transfers and tax payments to their accounts. The cost of goods of an order is a management figure and is not booked. **The first import is to be tested by the tax adviser.**
- **The package** holds every chosen report as PDF and Excel in its folder (`01_Financial_Summary` … `15_Open_Items`), the DATEV file in `14_DATEV_Export`, the PDFs of the shop's invoices and credit notes in `02_Sales_Invoices/Invoices` (up to 200; for more the README says where to get them), each original document once in the folder of its category, and a `README.txt`. `documents: false` leaves the originals out.
- Every export is written to the audit log.

<!-- docs:routes /v1/admin/accounting/reports -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/accounting/reports` | Admin: `accounting.read` | The reports there are |
| GET | `/v1/admin/accounting/reports/{id}` | Admin: `accounting.read` | One report on the screen |
| POST | `/v1/admin/accounting/reports/export` | Admin: `accounting.export` | Reports as a file, or the package for the tax adviser |

<!-- docs:end -->

### Errors

| Code | Status | When |
| --- | --- | --- |
| `ACCOUNTING_ACCESS_DENIED` | 403 | Not the owner and not a tax adviser |
| `ADMIN_PERMISSION_DENIED` | 403 | A tax adviser without the permission of the route |
| `ACCOUNTING_GRANT_INVALID`, `ACCOUNTING_ADVISER_NOT_FOUND` | 400, 404 | A grant that cannot be given; no such tax adviser |
| `ACCOUNTING_REQUEST_NOT_FOUND`, `ACCOUNTING_REQUEST_DECIDED` | 404, 409 | A permission request |
| `ACCOUNTING_SETTINGS_INVALID` | 400 | Settings that contradict each other; a start date in the future; a pack size that is not in the catalogue |
| `ACCOUNTING_CATEGORY_*`, `ACCOUNTING_SUBCATEGORY_NOT_FOUND`, `ACCOUNTING_OPTION_*` | 404, 409 | Sections 2 and 3 |
| `ACCOUNTING_DOCUMENT_FILE_INVALID` | 400 | Not a PDF, JPEG, PNG or XML, or too large |
| `ACCOUNTING_DOCUMENT_INVALID` | 400 | Approving with errors open; `details` lists them |
| `ACCOUNTING_DOCUMENT_STATUS_INVALID` | 409 | The step does not fit the status |
| `ACCOUNTING_DOCUMENT_DUPLICATE` | 409 | Approving a duplicate without `acceptDuplicate` |
| `ACCOUNTING_DOCUMENT_HAS_PAYMENTS` | 409 | Reopening or deleting a document with payments |
| `ACCOUNTING_DOCUMENT_FILE_MISSING` | 400, 404, 409 | The record has no file |
| `ACCOUNTING_ALLOCATION_INVALID` | 400, 409 | Section 7 |
| `ACCOUNTING_ACCOUNT_IN_USE`, `ACCOUNTING_IMPORT_INVALID` | 409, 400 | An account with movements; a statement that cannot be read |
| `ACCOUNTING_PERIOD_CLOSED` | 409 | A change that belongs to a closed month |
| `ACCOUNTING_PERIOD_NOT_READY`, `ACCOUNTING_PERIOD_STATUS_INVALID` | 409 | Section 15 |
| `ACCOUNTING_CAMPAIGN_IN_USE` | 409 | Section 12 |
| `ACCOUNTING_REPORT_UNKNOWN`, `ACCOUNTING_RANGE_INVALID` | 400 | No such report; a span that cannot be read |
| `ACCOUNTING_SYNC_FAILED` | 503 | The shop could not be read into the books: "Sync now", or a report export (section 6) |
| `ACCOUNTING_FILES_KEY_MISSING` | 503 | Storing or re-encrypting a file in production without `ACCOUNTING_FILES_KEY` |
| `ACCOUNTING_FILE_UNREADABLE` | 503 | A stored file that is damaged or whose key is not configured; `details.keyId` names the key |
| `ACCOUNTING_BACKUP_INVALID` | 400 | Not a backup archive, or a file in it that is not the document's |

## 17. What is not built

| Not built | Why, and what is done instead |
| --- | --- |
| OCR of scans and photos | No OCR service is connected. Their fields are typed in; e-invoices and PDFs with text are read |
| Attribution by UTM | The shop does not keep UTM parameters. Discount codes and manual assignment |
| PayPal as an account of its own with calculated balance | PayPal payments run through Stripe. A `paypal` account can be kept by hand |
| Chargebacks, damaged and expired goods | Not recorded by the shop |
| Depreciation (AfA), income tax | The tax adviser's. Assets are listed |
| Sending a return to ELSTER | Never: the module prepares figures, a person files |
| Emails about deadlines or a failed sync | The switch `notifications.email` is kept; no email is sent yet. The dashboard shows the notifications |
| Reading supplier invoices line by line against stock | A supplier invoice is a cost of its period; it is not matched to single orders or units |
| Storing the encryption key | The key lives in the environment of the server; keeping a second copy of it safe is a task of the owner ([security](../../architecture/security.md), section 11) |

## 18. Code map

<!-- docs:files src/modules/accounting -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/accounting/accounting-adjustments.spec.ts` | Unit tests | 20 tests |
| `src/modules/accounting/accounting.module.ts` | Module | Tax & Accounting. |
| `src/modules/accounting/accounting.spec.ts` | Unit tests | 25 tests |
| `src/modules/accounting/access/access-request.schema.ts` | Schema | A tax adviser asking the owner for the permission to change something. |
| `src/modules/accounting/access/access.controller.ts` | Controller | Who gets into Tax & Accounting, and the history of every change in it. |
| `src/modules/accounting/access/access.service.ts` | Service | Who may do what in Tax & Accounting. |
| `src/modules/accounting/access/audit.schema.ts` | Schema | The permission of the owner under which a tax adviser changed something. |
| `src/modules/accounting/access/audit.service.ts` | Service | Who changes something, and under which permission. |
| `src/modules/accounting/access/dto/access.dto.ts` | Requests | Everything the tax adviser may change from now on. |
| `src/modules/accounting/categories/categories.controller.ts` | Controller | Accounting Settings, Expense Categories. |
| `src/modules/accounting/categories/categories.service.ts` | Service | The categories of spending and of documents. |
| `src/modules/accounting/categories/category.schema.ts` | Schema |  |
| `src/modules/accounting/categories/classification.ts` | Rules and helpers | What a category means to the books. |
| `src/modules/accounting/categories/default-categories.ts` | Rules and helpers | The categories a new installation starts with. |
| `src/modules/accounting/categories/dto/category.dto.ts` | Requests | Request bodies and query parameters, with their validation. |
| `src/modules/accounting/closing/closing.controller.ts` | Controller | Monthly Accounting Closing. |
| `src/modules/accounting/closing/closing.service.ts` | Service | Monthly Accounting Closing. |
| `src/modules/accounting/closing/period.schema.ts` | Schema | A point of the monthly checklist that a person confirmed by hand. |
| `src/modules/accounting/closing/dto/closing.dto.ts` | Requests | Request bodies and query parameters, with their validation. |
| `src/modules/accounting/common/money.ts` | Rules and helpers | The arithmetic of the books. |
| `src/modules/accounting/common/periods.ts` | Rules and helpers | Two kinds of periods. |
| `src/modules/accounting/common/send-file.ts` | Rules and helpers | Sends a file of the books to the browser. |
| `src/modules/accounting/common/state.schema.ts` | Schema | Small facts Tax & Accounting keeps about its own work. |
| `src/modules/accounting/common/zip.ts` | Rules and helpers | A ZIP archive, written here so that the exports need no library. |
| `src/modules/accounting/common/dto/range.dto.ts` | Requests | The date filter of every screen. |
| `src/modules/accounting/documents/document-figures.ts` | Rules and helpers | The arithmetic of a document. |
| `src/modules/accounting/documents/document-files.service.ts` | Service | The files of the documents. |
| `src/modules/accounting/documents/document-posting.ts` | Rules and helpers | What an approved document writes into the books. |
| `src/modules/accounting/documents/document-security.controller.ts` | Controller | Document security. |
| `src/modules/accounting/documents/document-security.service.ts` | Service | The care of the encrypted files of the documents. |
| `src/modules/accounting/documents/document.schema.ts` | Schema | Every invoice, receipt and paper of the business comes in here, once. |
| `src/modules/accounting/documents/documents.controller.ts` | Controller | Invoices & Documents. |
| `src/modules/accounting/documents/documents.service.ts` | Service | Invoices & Documents. |
| `src/modules/accounting/documents/tax-recognition.ts` | Rules and helpers | When the VAT of a document counts. |
| `src/modules/accounting/documents/dto/document.dto.ts` | Requests | The fields of a document. |
| `src/modules/accounting/documents/dto/security.dto.ts` | Requests | A part of the files. |
| `src/modules/accounting/documents/extraction/document-reader.ts` | Rules and helpers | Something that reads the fields of an invoice from a picture of it. |
| `src/modules/accounting/documents/extraction/e-invoice.ts` | Rules and helpers | Electronic invoices. |
| `src/modules/accounting/documents/extraction/extracted.ts` | Rules and helpers | What a reader found in a document. |
| `src/modules/accounting/documents/extraction/extraction.service.ts` | Service | Reads the fields of an uploaded document, by the best way the file offers. |
| `src/modules/accounting/documents/extraction/pdf-attachments.ts` | Rules and helpers | A ZUGFeRD or Factur-X invoice is a PDF that carries the invoice a second time as XML, attached inside the file. |
| `src/modules/accounting/documents/extraction/xml.ts` | Rules and helpers | A small reader for the XML of electronic invoices. |
| `src/modules/accounting/inventory/inventory.service.ts` | Service | Inventory valuation. |
| `src/modules/accounting/inventory/ownership.schema.ts` | Schema | Whose the stock of one pack size is, where that differs from the setting of the books. |
| `src/modules/accounting/inventory/snapshot.schema.ts` | Schema | One pack size as it was counted. |
| `src/modules/accounting/ledger/entry.schema.ts` | Schema | The books. |
| `src/modules/accounting/ledger/ledger.service.ts` | Service | The books. |
| `src/modules/accounting/marketing/campaign.schema.ts` | Schema | A marketing campaign. |
| `src/modules/accounting/marketing/marketing.controller.ts` | Controller | Marketing. |
| `src/modules/accounting/marketing/marketing.service.ts` | Service | Marketing. |
| `src/modules/accounting/marketing/dto/marketing.dto.ts` | Requests | Request bodies and query parameters, with their validation. |
| `src/modules/accounting/payments/account.schema.ts` | Schema | bank, cash. |
| `src/modules/accounting/payments/bank-import.ts` | Rules and helpers | Reading a statement of the bank. |
| `src/modules/accounting/payments/payments.controller.ts` | Controller | Payments & Transactions. |
| `src/modules/accounting/payments/payments.service.ts` | Service | Payments & Transactions. |
| `src/modules/accounting/payments/transaction.schema.ts` | Schema | A part of a movement and what it settles. |
| `src/modules/accounting/payments/dto/payments.dto.ts` | Requests | Request bodies and query parameters, with their validation. |
| `src/modules/accounting/reports/figures.service.ts` | Service | The figures of Tax & Accounting. |
| `src/modules/accounting/reports/overview.controller.ts` | Controller | The screens of Tax & Accounting that show figures. |
| `src/modules/accounting/reports/overview.service.ts` | Service | What the screens of Tax & Accounting show that is not a list of records. |
| `src/modules/accounting/reports/report-table.ts` | Rules and helpers | What a report is before it becomes a file. |
| `src/modules/accounting/reports/reports.controller.ts` | Controller | Reports & CA Export. |
| `src/modules/accounting/reports/reports.service.ts` | Service | Reports & CA Export. |
| `src/modules/accounting/reports/dto/overview.dto.ts` | Requests | The entries behind a figure. |
| `src/modules/accounting/reports/dto/reports.dto.ts` | Requests | Request bodies and query parameters, with their validation. |
| `src/modules/accounting/reports/writers/csv.ts` | Rules and helpers | CSV as German spreadsheets open it. |
| `src/modules/accounting/reports/writers/datev.ts` | Rules and helpers | A DATEV "Buchungsstapel" in the EXTF text format. |
| `src/modules/accounting/reports/writers/pdf.ts` | Rules and helpers | Reports as a PDF to read and print. |
| `src/modules/accounting/reports/writers/xlsx.ts` | Rules and helpers | An Excel workbook (.xlsx), written here so that the exports need no library. |
| `src/modules/accounting/sales/sales-entries.ts` | Rules and helpers | What the shop's own invoices mean to the books. |
| `src/modules/accounting/sales/sales-sync-jobs.service.ts` | Service | Keeps the books current while nobody looks at them. |
| `src/modules/accounting/sales/sales-sync.service.ts` | Service | Brings the sales of the shop into the books. |
| `src/modules/accounting/sales/sales.controller.ts` | Controller | Sales Invoices. |
| `src/modules/accounting/sales/sales.service.ts` | Service | Sales Invoices. |
| `src/modules/accounting/sales/dto/sales.dto.ts` | Requests | Request bodies and query parameters, with their validation. |
| `src/modules/accounting/settings/accounting-settings.schema.ts` | Schema | The accounting settings as they count from one day on. |
| `src/modules/accounting/settings/accounting-settings.service.ts` | Service |  |
| `src/modules/accounting/settings/accounting-settings.ts` | Rules and helpers | What the books are kept by. |
| `src/modules/accounting/settings/books.service.ts` | Service | Where the books begin. |
| `src/modules/accounting/settings/option.schema.ts` | Schema | One choice of a list. |
| `src/modules/accounting/settings/options.service.ts` | Service | The marketing channels and the payment methods. |
| `src/modules/accounting/settings/settings.controller.ts` | Controller | Accounting Settings. |
| `src/modules/accounting/settings/dto/settings.dto.ts` | Requests | The accounting settings that change. |
| `src/modules/accounting/tax/holidays.ts` | Rules and helpers | A deadline of the tax office that falls on a Saturday, a Sunday or a public holiday moves to the next working day (§ 108 AO). |
| `src/modules/accounting/tax/obligation.schema.ts` | Schema | Something the tax office expects by a day. |
| `src/modules/accounting/tax/obligations.service.ts` | Service | The tax calendar. |
| `src/modules/accounting/tax/tax.controller.ts` | Controller | VAT / Umsatzsteuer and Tax Calendar & Payments. |
| `src/modules/accounting/tax/tax.service.ts` | Service | The taxes of the business. |
| `src/modules/accounting/tax/trade-tax.ts` | Rules and helpers | Gewerbesteuer of a sole trader (Einzelunternehmen), for one year. |
| `src/modules/accounting/tax/dto/tax.dto.ts` | Requests | Request bodies and query parameters, with their validation. |

<!-- docs:end -->
