# Tax & Accounting

**Status:** Implemented (met only the mock API so far; nobody has seen it in a browser)
**API reference:** section 38 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/tax-accounting.md`](../reference/backend/tax-accounting.md) · guide for the panel: [`reference/backend/tax-accounting-admin-integration.md`](../reference/backend/tax-accounting-admin-integration.md)

The books of the shop for the owner and the tax adviser (Steuerberater): what was sold, what was bought and spent, what was paid, the Umsatzsteuer and the Vorsteuer, the profit, the stock value, the deadlines of the tax office, the closing of a month and the files for the tax adviser. The API keeps the books and works every figure out; the panel shows them, takes in documents and payments, and exports. Built from the brief of 12 December 2026 ([archive](../archive/prompts/2026-12-tax-accounting.md)).

Two rules shape every screen:

- **The panel calculates nothing.** No total, no VAT, no margin, no tax, no percentage. Amounts are whole cents, rates hundredths of a percent, and a `null` is printed as a dash, never as 0 (`src/features/accounting/shared/format.ts`).
- **Only the owner and tax advisers get in.** Not a permission of a role: `GET accounting/access/me` decides. Every other employee has no such menu, also with a role that has every permission.

## Pages

All under `src/app/(panel)/accounting/`; the views are in `src/features/accounting/`.

| # | Address | View | What it shows |
| - | ------- | ---- | ------------- |
| 1 | `/accounting` | `dashboard/dashboard-view` (`DashboardView`) | Sales, costs, profit, VAT, Gewerbesteuer, the accounts, and the notifications with links into the sections |
| 2 | `/accounting/sales-invoices` | `sales/sales-invoices-view` (`SalesInvoicesView`) | Invoices and credit notes of the shop, sales outside the shop, the summary, PDF, ZIP, the sync |
| 3 | `/accounting/documents` | `documents/documents-view` (`DocumentsView`) | Every document with its status; upload and "Enter by hand" |
| 3 | `/accounting/documents/[id]` | `documents/document-review-view` (`DocumentReviewView`) | One document: the file beside the form, the checks, approve, comments, payment, history |
| 4 | `/accounting/purchases` | `costs/purchases-view` (`PurchasesView`) | What goods cost, by category and supplier, and the purchase invoices |
| 5 | `/accounting/expenses` | `costs/expenses-view` (`ExpensesView`) | Business expenses, by category and supplier, and their documents |
| 6 | `/accounting/costs` | `costs/costs-view` (`CostsView`) | Delivery, supplier and packaging costs as three tabs (`?tab=`) |
| 7 | `/accounting/marketing` | `marketing/marketing-view` (`MarketingView`) | Spending, what campaigns brought in, campaigns, marketing invoices |
| 8 | `/accounting/payments` | `payments/payments-view` (`PaymentsView`) | Accounts, money movements, allocations, statement import, automatic matching |
| 9 | `/accounting/refunds` | `refunds/refunds-view` (`RefundsView`) | Refunds and credit notes, read only |
| 10 | `/accounting/vat` | `vat/vat-view` (`VatView`) | The VAT settlement of a month, quarter or year, and the periods of a year |
| 11 | `/accounting/profit-loss` | `profit-loss/profit-loss-view` (`ProfitLossView`) | The management view and the tax view (EÜR), profitability by product, category, brand |
| 12 | `/accounting/inventory` | `inventory/inventory-view` (`InventoryView`) | Stock at buying price, what has no buying price, inventories taken |
| 13 | `/accounting/cash-flow` | `cash-flow/cash-flow-view` (`CashFlowView`) | Money in and out, the accounts, what is still to pay and to receive |
| 14 | `/accounting/tax-calendar` | `tax/tax-calendar-view` (`TaxCalendarView`) | Deadlines of the tax office, their payments, the Gewerbesteuer of a year |
| 15 | `/accounting/closing` | `closing/closing-view` (`ClosingView`) | The months of a year, the sixteen points of a month, close and reopen |
| 16 | `/accounting/reports` | `reports/reports-view` (`ReportsView`) | The reports as checkboxes, period, format, export, the Steuerberater package, a preview |
| 17 | `/accounting/access` | `access/access-view` (`AccessView`) | Tax advisers and what each may do, permission requests, the history of changes |
| 18 | `/accounting/settings` | `settings/settings-view` (`AccountingSettingsView`) | Tax settings with a valid-from day, categories, the two option lists |

Navigation: the group "Tax & Accounting" with these 18 entries (`ACCOUNTING_NAVIGATION` in `src/components/shell/nav.ts`), for the owner before "Settings".

## Who sees it (`src/lib/auth/accounting-access.tsx`)

`useAccountingAccess()` asks `GET accounting/access/me` once after the sign-in. A refusal is kept and not asked again; for the owner and a tax adviser the answer is asked again when the API refuses a permission somewhere, because a grant can end while a page is open.

| The API answers | The panel |
| --------------- | --------- |
| `role: "owner"` | The menu in the sidebar, with every button. |
| `role: "steuerberater"` | **Only** this menu: the rest of the navigation is not rendered, the command palette finds only these pages and searches nothing remote, and any other address leads to `/accounting` (`PanelGate` in `src/components/shell/app-shell.tsx`; the profile stays reachable). |
| `403 ACCOUNTING_ACCESS_DENIED` | No menu. A page under `/accounting` opened by its address says "Tax & Accounting is not open to you" and asks the API for nothing else (`AccountingPage`). |
| Anything else (network, 5xx) | The menu is left out; a page under `/accounting` shows the error with "Try again". |

## Permissions

The 20 activities of the answer's `permissions`, not of the role. A tax adviser always has the first two; the owner grants the others per person (not `accounting.access`).

| Permission | Allows |
| ---------- | ------ |
| `accounting.read` | Every screen and list, the file of a document |
| `accounting.export` | Reports, the Steuerberater package, the ZIP of invoices and of documents |
| `accounting.upload` | Upload documents, attach a file |
| `accounting.records` | Enter a record by hand, campaigns, inventories, "Sync now" |
| `accounting.correct` | Change the fields of a document, read it again, send it back |
| `accounting.classify` | Category and subcategory of a document |
| `accounting.approve` | Approve a document |
| `accounting.edit` | Reopen and delete a document |
| `accounting.categories_create`, `_edit`, `_deactivate`, `_delete` | Categories and subcategories |
| `accounting.payments` | Accounts, movements, allocations, transfers |
| `accounting.reconcile` | Statement import, automatic matching |
| `accounting.tax` | Tax obligations, the adjustments of the Gewerbesteuer |
| `accounting.comment` | Comments and requests on a document |
| `accounting.close`, `accounting.reopen` | Close a month, tick its points; reopen it |
| `accounting.settings` | Settings and the option lists |
| `accounting.access` | Grants of the tax advisers, deciding their requests (owner only) |

Every button that changes something is an `<AccountingAction permission="…">` (`shared/access.tsx`): it is rendered only with the permission. Without it a tax adviser sees "Request permission" in its place (once per screen; the actions of rows and dialogs render nothing), which opens a dialog that sends `POST access/requests`. Whole parts are wrapped in `<AccountingCan>`. A test renders every screen as a tax adviser without grants and finds no such button (`accounting-screens.test.tsx`).

## What every screen shares (`src/features/accounting/shared/`)

| Part | File | What it does |
| ---- | ---- | ------------ |
| The date filter | `span.tsx` (`useSpan`, `SpanFilter`, `Coverage`) | Today, Yesterday, Week, 2 Weeks, Month, Quarter, Custom (`range`, with `from` and `to`), and on the screens whose route takes it a calendar period (`period=2026`, `2026-Q4`, `2026-11`). Kept in the address. Nothing is asked while a custom range is incomplete. `Coverage` prints the days the answer gives, and the days it was compared with. |
| Figures | `parts.tsx` (`Tile`, `ComparisonTile`, `ChangeMark`, `Statement`, `Loaded`) | A figure as answered; the change against the span before is the API's `change`. |
| Every figure can be opened | `entries.tsx` (`Drill`, `EntriesDialog`, `EntrySourceLink`) | An amount is a button that lists its entries (`GET entries`) under the same span and the filter that names it, with the sums the API gives for all of them. An entry leads to its document (the review screen), invoice or credit note (the PDF) or order (not for a tax adviser). |
| Closed months | `parts.tsx` (`ClosedLock`, `ChangeError`) | `409 ACCOUNTING_PERIOD_CLOSED` is said as "The month is closed", with the months the API names. |
| Files | `download.ts` (`useDownload`), `src/lib/api/files.ts` | A file is fetched with the session and saved under the name of `Content-Disposition`; see "Not built" for the limit. |
| Formats | `format.ts` | `cents`, `rate`, `percent`, `count`, `ratio`, `day`, `moment`: `null` is a dash. |
| The note | `parts.tsx` (`Disclaimer`) | "These figures are prepared for your tax adviser. They are not tax advice." on the dashboard, VAT, Profit & Loss and the Tax Calendar. |

Status badges: `accountingDocument`, `accountingPayment`, `accountingObligation`, `accountingCampaign`, `accountingPeriod`, `accountingRequest`, `accountingSeverity` in `src/lib/status/index.ts`.

## What a person can do

### Documents (sections 3 to 7)

- **Upload** (`documents/upload-dialog.tsx`): the category first (and the subcategory, and a campaign for a marketing category), then up to 20 files (PDF, JPEG, PNG, XML; 15 MB each; what is refused is said before sending). The answer lists each file with how it was read and a link to its review screen.
- **Enter by hand** (`documents/manual-dialog.tsx`): a record without a file, incoming or a sale outside the shop (offline or wholesale). Net, VAT rate, VAT and gross are four fields; what is left empty is not sent.
- **The list** (`documents/document-list.tsx`): filters in the address (`status`, `q`, `sort`, `direction`, `kind`, `payment`, category, campaign, dates of the invoice), the status and payment badges, errors and warnings, the duplicate mark, open requests. The pages Purchase Invoices, Business Expenses, Delivery and Supplier Costs and Marketing show the same list for their `section`.
- **Review** (`documents/document-review-view.tsx` and `review-*.tsx`): the file beside the form (a PDF in a frame, a picture, or the note that an XML invoice has no picture). A field the reader was unsure about (`extraction.uncertain`) or did not find (`extraction.missing`) is highlighted. A file nothing could read says "Type the fields in". "Approve" is blocked while a check of severity `error` stands or the form has unsaved input; a duplicate is offered as "Approve anyway" (`acceptDuplicate: true`). Also: save, classify, "Needs correction" with a note, reopen, read again, attach a file, delete, comments and requests with "Resolve", the payment state with "Record payment", the history.

### Payments & Transactions (section 8)

Accounts with the balances the API states. "Record a movement" (`payments/movement-dialog.tsx`, also opened from a document and from a tax obligation): account, day, direction, amount, type, and allocations to one or several documents, or for `type: "tax"` to tax obligations. The panel does not check that allocations add up: the API answers `ACCOUNTING_ALLOCATION_INVALID`. Transfers between accounts, changing the allocations of a movement with the API's suggestions, the statement import (CSV or CAMT XML) with its result, and "Match automatically".

### Tax (sections 10, 11, 14)

- **VAT** takes only a calendar period (its own picker). Umsatzsteuer by rate, Vorsteuer, reverse charge, the Zahllast, the settlement, the periods of the year.
- **Profit & Loss**: the management view and the tax view, the basis as the settings state it. The Gewerbesteuer block is always the year's.
- **Tax Calendar**: the obligations with the state the API works out, create, edit, delete, "Record payment" (a movement of type tax; nothing is ever marked paid without one), and the Gewerbesteuer of a year with its adjustments.

### Monthly Accounting Closing (section 15)

The months of a year and one month with its sixteen points in the API's order: counts from the books, and points a person ticks. "Close month" on `409 ACCOUNTING_PERIOD_NOT_READY` shows the open points and asks "Close anyway?"; the second attempt sends `acceptOpenPoints: true`. A closed month is locked; "Reopen" needs a reason.

### Reports & CA Export (section 16)

The reports the API lists as checkboxes with "Select all" and "Deselect all", the period, the format, "Export" (one file), and "Steuerberater package" (`format: "zip"`). "Preliminary" or "Final" is the API's word. The preview of a report is a generic table drawn from its `columns`.

### Steuerberater Access and Accounting Settings (sections 17, 18)

- **Access**: per tax adviser a checkbox per grantable activity with an optional end date and a note; permission requests with approve (some or all, an end date) and decline; the history of changes, read only. A tax adviser sees their own permissions, their requests and the history.
- **Settings**: under "Ask your tax adviser before changing this." a change is saved with a valid-from day; the versions are listed. Categories (create, edit, switch off, delete, order, subcategories) and the two option lists (payment methods, marketing channels). Categories are data: no name is in the code.

## API calls

Everything goes through `api.accounting.*` (`src/lib/api/admin-api.ts`), built from four endpoint files with the types beside them:

| Endpoint file | Groups | Types |
| ------------- | ------ | ----- |
| `src/lib/api/endpoints/accounting-setup.ts` | `access`, `audit`, `settings`, `options`, `categories` | `types/accounting-setup.ts` |
| `src/lib/api/endpoints/accounting-documents.ts` | `documents` | `types/accounting-documents.ts` |
| `src/lib/api/endpoints/accounting-money.ts` | `sales`, `sync`, `accounts`, `transactions`, `marketing`, `inventory` | `types/accounting-money.ts` |
| `src/lib/api/endpoints/accounting-figures.ts` | `dashboard`, `notifications`, `entries`, `profitLoss`, `profitability`, `summaries`, `refunds`, `cashFlow`, `vat`, `tradeTax`, `taxCalendar`, `periods`, `reports` | `types/accounting-figures.ts` |

The types were written from the backend's source (`radhe-api/src/modules/accounting`), where it says more than the documents. Query keys: `queryKeys.accounting.part(name, query)`, `.record(name, id)`, `.access.me`. One set of entries feeds every screen, so every write names `invalidation.accounting` (everything under `["accounting"]`) as stale. The 35 error codes `ACCOUNTING_*` have a sentence each in `src/lib/api/error-text.ts`; for the codes under which several rules answer, the API's own message is added.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/accounting/shared/*` | The parts above |
| `src/features/accounting/<section>/*` | The views, dialogs and schemas of each section |
| `src/lib/auth/accounting-access.tsx` | Who gets in, and with which permissions |
| `src/components/shell/nav.ts`, `sidebar.tsx`, `command-palette.tsx`, `app-shell.tsx`, `topbar.tsx` | The menu, and the panel of a tax adviser |
| `mocks/accounting/*.ts`, `mocks/modules/accounting.ts` | The mock: `core.ts` (the guard, the date filter, closed months, history), `setup.ts`, `documents.ts`, `money.ts`, `figures.ts`, `closing.ts` |
| `mocks/accounting/accounting.test.ts` | Who gets in; every reading route answers; a tax adviser without grants is refused every change |
| `src/features/accounting/accounting-screens.test.tsx` | Every screen as the owner and as a tax adviser without grants |
| `src/features/accounting/**/*-flows.test.tsx` | The flows: documents, payments, closing, reports, access, settings |
| `src/features/accounting/shared/format.test.ts`, `span.test.ts`, `src/lib/api/files.test.ts`, `src/components/shell/nav.test.ts` | Formats, the date filter, file names, the menu |
| `src/components/shell/app-shell.test.tsx` | The panel of the owner, of a tax adviser and of any other employee; the access is asked once |

Demo sign-ins of the mock: `steuerberater@radhefoods.de` (no grants) and `kanzlei@radhefoods.de` (some grants), see the root `README.md`.

## Not built, limits and known gaps

- **English only.** The brief asks for English and German "as the panel does it"; the panel has no German interface. The German tax terms are kept as they are.
- **Money and days are printed as the panel prints them** (`€1,234.56`, `5 Oct 2026`), not in the German form of the guide's examples.
- **The file name of an export.** The API's CORS setting exposes only `X-Request-Id`, so a browser on another address cannot read `Content-Disposition`. The panel then saves under a name of its own. Written down for the backend, not worked around ([`DECISIONS.md`](../../DECISIONS.md)).
- **Not every figure opens.** A figure opens its entries only where one filter of `GET entries` names exactly them. Differences (gross profit, Zahllast), figures from money movements (cash flow, payments), from orders (marketing revenue, refunds), from inventories, and rows "without category" stay plain.
- **Closed months are not marked on a record.** No document, movement or obligation says that its month is closed. The lock shows on the closing screen; elsewhere a refused change says so.
- **No charts.** Series (by day, by month) are tables.
- No OCR, no UTM attribution, no ELSTER: the API has none.
- The full list of where the API answers something else than the guide says is in [`DECISIONS.md`](../../DECISIONS.md), "Tax & Accounting".
