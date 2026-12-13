# Prompt for the admin panel agent: the menu "Tax & Accounting"

Copy everything below the line into the agent that works on the admin panel (`radhe-admin`).

---

You are working on the Radhe Foods admin panel (`radhe-admin`, Next.js). Build a new menu **Tax & Accounting** with 18 sections. The backend is complete and tested since 2026-12-12; the panel has nothing of it yet.

**What it is.** The books of the shop for two kinds of people: the **owner** and the **tax adviser** (Steuerberater). Supplier invoices are uploaded, read and approved; the sales of the shop come in by themselves; payments are matched; the screens show VAT, Profit & Loss, Gewerbesteuer, cash flow, the tax calendar and the monthly closing; reports are exported as PDF, Excel, CSV, DATEV and one ZIP for the tax adviser.

**Read first**, in this order. All three were copied into the panel on 2026-12-12 and are current:

1. `docs/reference/backend/tax-accounting-admin-integration.md`: **the guide for this work**. Screen by screen: which calls, which fields, which buttons need which permission. Build from this.
2. `docs/reference/backend/tax-accounting.md`: the rules and formulas behind the figures, every route with its permission, the error codes.
3. Section 38 of `docs/api/admin-api-reference.md`: the overview of the routes.

This prompt is the summary; where they differ, the documents are right.

**Do not change the theme, the Liquid Glass look, colours, fonts, layout or any unrelated functionality.** Use the components, tables, forms, filters and patterns the panel already has. Follow `CONTRIBUTING.md` and the documentation standard of the panel.

## Rules that must hold

1. **Access.** Call `GET /v1/admin/accounting/access/me` after sign-in. `403 ACCOUNTING_ACCESS_DENIED`: the menu does not exist for this person. It is shown only to the owner (`role: "owner"`) and to tax advisers (`role: "steuerberater"`). A tax adviser sees **only** this menu: hide the rest of the panel for them. No other employee sees it, also not with a role that has every permission.
2. **Buttons follow `permissions`** of that answer. The owner has all. A tax adviser has `accounting.read` and `accounting.export` and whatever the owner granted; where one is missing, offer "Request permission" (`POST access/requests`).
3. **The panel calculates nothing.** No total, no VAT, no margin, no tax, no percentage. Every amount comes from the API in whole cents; the panel formats it. Rates are hundredths of a percent (`700` is 7 %). `null` is "not known": show a dash.
4. **One date filter on every screen**: Today, Yesterday, Week, 2 Weeks, Month, Quarter, Custom → `range=today|yesterday|week|two_weeks|month|quarter|custom` (+ `from`, `to`). VAT, Profit & Loss, the tax screens and the reports also offer calendar periods → `period=2026`, `2026-Q4`, `2026-11`. Print the dates the answer gives (`from`, `to`), do not work them out. The Gewerbesteuer block is always the year's and does not follow the filter.
5. **Nothing is invented.** A field the reader of a document did not find stays empty for the person to fill; highlight the fields named in `extraction.uncertain` and `missing`.
6. **Categories are data.** The upload form, the filters, the dashboard cards, the Profit & Loss and the reports take their categories from the API (`GET categories`, `expenseCategories[]`, `categories[]`). A category the owner creates must appear everywhere without a change of code. Do not hard-code category names.
7. **Closed months are locked.** Show the lock; on `409 ACCOUNTING_PERIOD_CLOSED` say that the month is closed.
8. **Every figure can be opened**: a click on an amount of the dashboard, Profit & Loss or VAT opens `GET entries` with the same span and the filter of that amount, and an entry links to its document, invoice or order.

## The 18 sections

| # | Section | Main calls |
| --- | --- | --- |
| 1 | Accounting Dashboard | `GET dashboard`, `GET notifications` |
| 2 | Sales Invoices | `GET sales-invoices`, `GET sales-invoices/summary`, `GET sales-invoices/{number}/pdf`, `POST sales-invoices/download` |
| 3 | Invoices & Documents | `GET documents`, `GET documents/counts`, `GET documents/{id}`, `POST documents` (upload), the review steps |
| 4 | Purchase Invoices | `GET documents?section=purchases`, `GET purchases/summary` |
| 5 | Business Expenses | `GET documents?section=expenses`, `GET expenses/summary` |
| 6 | Delivery and Supplier Costs | `GET costs/delivery`, `GET costs/supplier`, `GET costs/packaging` |
| 7 | Marketing | `GET marketing/overview`, `marketing/campaigns` |
| 8 | Payments & Transactions | `GET accounts`, `GET transactions`, `POST transactions`, `PUT transactions/{id}/allocations`, `POST transactions/import` |
| 9 | Refunds & Credit Notes | `GET refunds` |
| 10 | VAT / Umsatzsteuer | `GET vat`, `GET vat/history` |
| 11 | Profit & Loss | `GET profit-loss?view=management|tax`, `GET profitability`, `GET entries` |
| 12 | Inventory Valuation | `GET inventory`, `inventory/snapshots` |
| 13 | Cash Flow | `GET cash-flow` |
| 14 | Tax Calendar & Payments | `GET tax-calendar`, `GET trade-tax` |
| 15 | Monthly Accounting Closing | `GET periods`, `GET periods/{month}`, `POST periods/{month}/close` |
| 16 | Reports & CA Export | `GET reports`, `GET reports/{id}`, `POST reports/export` |
| 17 | Steuerberater Access | `GET access`, `PUT access/advisers/{adminId}/grants`, `GET access/requests`, `GET audit` |
| 18 | Accounting Settings | `GET settings`, `PATCH settings`, `categories`, `options/{list}` |

All paths are under `/v1/admin/accounting`. The fields of every answer and the body of every call are in the guide (sections 4 to 18 there).

## The parts that need most care

- **Upload and review** (guide, section 5). The person chooses the category first, then drops up to 20 files (PDF, JPEG, PNG, XML; 15 MB each). Each file comes back already read. The review screen shows the file beside the form, the issues of the check after every change, and offers "Approve" only when no issue has the severity `error`. A scan or photo is not read (`readerAvailable: false`): say "type the fields in". A duplicate needs "Approve anyway" (`acceptDuplicate: true`).
- **Payments** (section 7). One movement can pay several documents, a document can be paid in parts. Money out is negative. Paying a tax is a movement with `type: "tax"` allocated to the obligation; nothing is marked paid without a movement. Bank statements are imported as CSV or CAMT.053.
- **Monthly closing** (section 15). 16 points, some confirmed by a checkbox, some read from the books with the number of records in the way. `409 ACCOUNTING_PERIOD_NOT_READY` asks "Close anyway?" → `acceptOpenPoints: true`. Reopening needs a reason.
- **Reports & CA Export** (section 16). A checkbox per report (29), "Select all", "Deselect all", the period, the format (PDF, Excel, CSV, DATEV, ZIP). `POST reports/export` answers the file: fetch it as a blob and save it under the name of `Content-Disposition`. One button "Steuerberater package" sends `format: "zip"`. Show "Preliminary" until every month of the span is closed. The preview renders any table from its `columns` (`type`: `text`, `money`, `number`, `percent`, `rate`, `date`).
- **Steuerberater Access** (section 17). The owner creates the tax adviser as an admin with the role "Steuerberater" (in Admin users; `GET access` gives `role.id`), then grants permissions per person, with an optional end date. The audit log is read only.
- **Settings** (section 18). Next to the tax methods show "Ask your tax adviser before changing this." A change takes `validFrom`.

## Texts

English and German, as the panel does it. German tax terms stay German in both languages: Umsatzsteuer, Vorsteuer, Zahllast, EÜR, Gewerbesteuer, Freibetrag, Hebesatz, Steuerberater. Add a text for every error code `ACCOUNTING_*` (the list is in `tax-accounting.md`, "Errors", and in the API's error codes): an unknown code must not show as "Something went wrong on the server".

Show once, on the dashboard and on the tax screens: "These figures are prepared for your tax adviser. They are not tax advice."

## Not part of this work

- No OCR, no UTM attribution, no sending to ELSTER: the API has none (`tax-accounting.md`, "What is not built").
- No change to Orders, Finance ("Cost & profit"), Invoices or any existing screen.
- No calculation in the panel, no new backend route. If something seems to be missing from the API, write it down instead of working around it.

## When you are done

- Tests as the panel does them (the mock API gets the routes you use).
- Check with two accounts: the owner, and a tax adviser without grants (reads everything, can export, sees no button that changes anything, sees nothing else of the panel).
- Add the feature to the panel's own documents (`docs/features/`, `docs/README.md`) and report: what is built, what is not, and every place where the API answered something the guide did not say.

---

## Outcome (13 December 2026)

Built in one go, on the owner's word to start at once. What the panel does is in [Tax & Accounting](../../features/tax-accounting.md); this is what became of each part of the brief.

| Part | Outcome |
| --- | --- |
| The menu and who sees it | **Built.** `GET access/me` after the sign-in decides. The owner has the group "Tax & Accounting" before "Settings"; a tax adviser has that group alone and is led to `/accounting` from every other address (the profile stays reachable); every other employee has no such menu |
| Buttons by `permissions`, "Request permission" | **Built**, through one component (`AccountingAction`). The request is offered once per screen, not on every row |
| The panel calculates nothing | **Kept.** Where the API answers the span before without a `change`, no change is shown |
| The date filter | **Built** on every screen whose route takes it, with calendar periods on VAT, Profit & Loss, the tax screens and the reports. The lists of documents, sales invoices and movements have their own day filters, because their routes take `from` and `to` only |
| Highlight what is uncertain or missing | **Built** on the review screen |
| Categories are data | **Kept**: no category name is in the code |
| Closed months | **Partly.** The closing screen shows the lock, and a refused change says "The month is closed" with the months the API names. A lock on every record is not possible: no record says that its month is closed |
| Every figure can be opened | **Partly.** Where one filter of `GET entries` names exactly the entries of a figure. Differences and figures from movements, orders and inventories stay plain |
| The 18 sections | **Built**, all 18, with the review screen of a document as a page of its own |
| Texts in English and German | **English only**: the panel has no German interface. German tax terms are kept. A sentence for each of the 35 `ACCOUNTING_*` codes; the note for the tax adviser on the dashboard, VAT, Profit & Loss and the Tax Calendar |
| Tests, the mock | **Built.** The mock answers every route the panel uses (`mocks/accounting/`). Tests: the mock itself, every screen as the owner and as a tax adviser without grants, the shell for the three kinds of people, and the flows of documents, payments, closing, reports, access and settings |
| The check with two accounts | **Done in tests, not in a browser.** A tax adviser without grants reads every screen, exports, sees no button that changes anything, sends nothing but reads, and is asked for nothing outside `/v1/admin/accounting` |
| Documents | The feature document, the index, routes, permissions, navigation, endpoints, the mock, `DECISIONS.md` |

Not built: charts (series are tables), a German interface, a lock mark on single records, and what the list in the feature document names.

Where the API answered something the guide did not say, and what is written down for the backend (first of all: the API's CORS setting does not expose `Content-Disposition`, so the live panel cannot read the file name of an export): [`DECISIONS.md`](../../../DECISIONS.md), "Tax & Accounting".

Found by the tests while building: for an employee who is neither the owner nor a tax adviser, the refused answer of `access/me` was asked again by every part of the shell, and the gate of the panel closed and opened without end. The answer is now asked once and kept.

Checks on the last day: type check, linter and format check pass. The tests of Tax & Accounting (10 files, 106 tests), of the shell, of `src/lib`, `src/components`, the mock, and of the team, roles, search and profile pages pass. The other feature suites were started once in the background and stopped by the machine for lack of memory; they were not run again. Two expectations of the team tests were changed, because the mock has two more admins and one more role. The browser tests were not run. Nobody has seen the screens in a browser, and nothing has met the real API.
