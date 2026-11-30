# Quotations

**Status:** Implemented
**API reference:** section 24 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/quotations.md`](../reference/backend/quotations.md)

Business customers ask for prices by the carton on the wholesale site. A request arrives here as a quotation in status `new`. An admin types the net price per carton of every line, saves, and sends the quotation: the API emails it to the requester with a PDF. Later the admin records the outcome (accepted, declined) or cancels the request. Accepting takes the cartons of every line from the wholesale stock (see [wholesale catalogue](wholesale-catalogue.md)). The reasons for the layout are in [`DECISIONS.md`](../../DECISIONS.md) ("Wholesale quotations (25 October 2026)" and "Every step of a quotation waits for unsaved prices").

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/quotations` | `src/app/(panel)/quotations/page.tsx` | `QuotationsView` | The quotations as a table with search, status filter, sort and pages. |
| `/quotations/[id]` | `src/app/(panel)/quotations/[id]/page.tsx` | `QuotationView` | One quotation: the lines to price, the stock taken, the emails, the contact, the request, the progress, the actions and the PDF. |

The addresses are `routes.quotations` and `routes.quotation(id)` in `src/lib/routes.ts`. The heads-up email of the API links to the detail page. "Quotations" is an entry of the "Wholesale" group in `src/components/shell/nav.ts` and carries the count of new requests (`attention.quotations.new`). The start page shows a card for new requests that links to `/quotations?status=new` (`src/features/today/today-view.tsx`).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `quotations.read` | The list, the detail page, the PDF. |
| `quotations.manage` | Saving prices and cartons, send, send again, mark accepted, mark declined, cancel. |
| `notifications.read` | The link "In the log" and the links from an email to its page in the messages log. |
| `notifications.manage` | "Retry" on a failed email. |

- Both pages are wrapped in `RequirePermission permission="quotations.read"`; the list query is not sent without it.
- Without `quotations.manage` the lines are shown as text instead of inputs, the "More actions" menu with "Cancel request" is not rendered, and the action buttons stay visible, disabled, with a hint that names the permission.
- Accepting needs `quotations.manage` only, although it changes wholesale stock (the API's rule).

See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Find a quotation

The list searches number, company, contact and email (the API's `q`), filters by status and sorts newest first, last changed first or by company. Each row shows the number with its revision, the company and contact, the date, the lines and cartons, the status, the total including VAT (or "Not priced" with "2 of 3 priced") and when it was sent. An accepted quotation whose stock went below zero carries a red "Stock short" badge. The filters live in the address; a page holds 24 quotations (`QUOTATION_RULES.pageLimit`).

### Price the lines

The card "Lines" (`LinesCard`) shows every line as it was at the request: product, brand, article number, pack size, carton, VAT rate. While the quotation is not closed and the admin has `quotations.manage`, the cartons and the price per carton (euros, net of VAT) are inputs. "Save prices" sends only the lines that changed, each with only what changed (`toLinesPatch`), as whole cents. The API answers the quotation as it is now, which replaces the page; a quotation that was `new` or `sent` becomes `draft`.

- A line that has a price cannot be emptied: "A priced line keeps a price. Change it instead of removing it." (`emptiedPrices`).
- The column "Stock" shows the cartons on hand of the SKU right now, in red with "Short" while the line asks for more than there is, or "No longer in the catalogue" when the SKU is gone.
- The totals (cartons, net total, VAT per rate, total including VAT) are the API's and appear once every line has a price. While prices are typed and not saved, only the amount of each line follows.
- Leaving the page with unsaved prices asks first (`UnsavedGuard`).

### Send

"Send quotation" is offered in `new` and `draft`. It is held back with a hint while prices are typed but not saved ("Save the prices first.") and while a line has no price ("2 lines without a price."). The confirmation restates the number, the company, the lines and the total, and says where the email goes. From the second send on it says that the email names the quotation as updated (a new revision). If the API still answers `QUOTATION_NOT_PRICED`, the lines it names are marked "No price yet".

### After sending: send again, accept, decline

A `sent` quotation offers "Send again" (the same revision once more), "Mark declined" and "Mark accepted". A price changed on a sent quotation makes it a draft again; the next send is a new revision. All three wait for unsaved prices, like "Send".

"Mark accepted" records that the customer ordered and closes the quotation. No email is sent. The cartons of every line are taken from the wholesale stock, once. When lines ask for more than is on hand, a warning stands above the page and in the confirmation ("Short lines"), but accepting is never held back: the API refuses nothing for want of stock.

### Cancel

"Cancel request" is in the "More actions" menu while the quotation is `new`, `draft` or `sent`. The customer gets no email.

### Closed quotations

`accepted`, `declined` and `cancelled` are final: the page shows everything and changes nothing. An accepted quotation shows the card "Stock taken" (`StockTakenCard`): per line the article number, the cartons, and the count before and after, in red where it went below zero; a SKU that was gone by then reads "No longer in the catalogue, nothing taken".

### PDF viewer

The button "PDF" is available in every status to whoever may read the quotation. The file is fetched with the session (`api.quotations.pdf`) and shown in the shared viewer (`PdfDialog` and `usePdfFile` in `src/components/domain/pdf-viewer.tsx`), the same one the invoices use. Before every line is priced the dialog says that unpriced lines show a dash and the totals read "Prices to be confirmed". The PDF is drawn by the API; the panel renders nothing of it.

### Emails

The card "Emails" (`EmailsCard`) lists the messages the API returns with the quotation (`notifications`): the confirmation to the requester, the heads-up to the shop and each quotation sent, with recipient, subject, status and time. A failed email shows its last error and a "Retry" button, which uses the retry of the messages log (`useRetryNotification`) and then reloads the quotation. The messages log itself is described in [notifications](notifications.md).

### Contact, request and progress

The side column shows the contact (company, name, email and phone as links, city, language of the request), the request (message, time, privacy consent with its time and IP address) and the progress (priced, sent with the count of sends and the first send, closed, last change, each with the admin's name).

## Rules and calculations

| Rule | Where |
| ---- | ----- |
| Cartons of a line: a whole number from 1 to 10,000. | `LINES_SCHEMA`, `QUOTATION_RULES` |
| Price per carton: from €0.01 to €100,000.00, net of VAT, sent as whole cents (1 to 10,000,000). | `LINES_SCHEMA`, `QUOTATION_RULES` |
| Amount of a line while typing: cartons × price per carton. | `lineAmount` |
| Which actions a status offers: `new` and `draft` → send, cancel; `sent` → send again, decline, accept, cancel; closed → none. | `actionsFor` |
| The revision badge: "Revision 2", or "Revision 1 sent before" on a draft that was sent earlier. | `revisionText` |
| A line is short when the API says so (`items[].stock.short`); the panel never compares the numbers itself. | `shortLines` |

The API decides the status changes, the revision, the totals and the VAT per rate, the stock deduction and the emails. Money rules shared with the rest of the panel are in [money, VAT and units](../business-logic/money-vat-and-units.md).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/quotations` | The list | `api.quotations.list` |
| `GET /v1/admin/quotations/{id}` | The page, with its emails | `api.quotations.get` |
| `GET /v1/admin/quotations/{id}/pdf` | The PDF viewer | `api.quotations.pdf` |
| `PATCH /v1/admin/quotations/{id}` | Save prices and cartons | `api.quotations.update` |
| `POST …/{id}/send`, `…/resend`, `…/accept`, `…/decline`, `…/cancel` | The actions | `send`, `resend`, `accept`, `decline`, `cancel` |
| `POST /v1/admin/notifications/{id}/retry` | Retry a failed email | through `useRetryNotification` of `src/features/notifications/queries.ts` |

The functions are in `src/lib/api/endpoints/quotations.ts`. Query keys: `queryKeys.quotations.list(query)` and `queryKeys.quotations.detail(id)`. Every write (`useQuotationActions`) replaces the cached detail with the API's answer and carries `meta.invalidates = invalidation.quotation`: the quotation lists, the start page (`attention`), the messages log and the wholesale catalogue, whose stock an acceptance changes.

Errors:

| Code | Shown |
| ---- | ----- |
| `QUOTATION_NOT_PRICED` | In the dialog; the lines in `details.unpriced` are marked until the quotation changes. The page is loaded again. |
| `QUOTATION_STATUS_INVALID`, `QUOTATION_ITEM_NOT_FOUND` | In the dialog or the form; the page is loaded again, because someone else was faster. |
| `VALIDATION_FAILED` on `items.N.unitPrice` or `items.N.cartons` | Under the field of that line (the aliases of `useSubmit`). |
| `QUOTATION_NOT_FOUND` | "This quotation does not exist". |

## Source files

| File | Role |
| ---- | ---- |
| `src/features/quotations/quotations-view.tsx` | The list. |
| `src/features/quotations/quotation-view.tsx` | The page: actions with their confirmations, contact, request, progress, stock taken, PDF. |
| `src/features/quotations/quotation-lines.tsx` | The lines form and the totals. |
| `src/features/quotations/quotation-emails.tsx` | The emails card and the retry. |
| `src/features/quotations/rules.ts` | The rules as pure functions: actions by status, the lines schema, the patch, the stock warning. |
| `src/features/quotations/queries.ts` | Reads and the six writes. |
| `src/lib/api/endpoints/quotations.ts`, `src/lib/api/types/quotations.ts` | Endpoint functions, types, `QUOTATION_RULES`. |
| `src/components/domain/pdf-viewer.tsx` | The shared PDF viewer. |
| `src/features/quotations/quotation-flows.test.tsx`, `rules.test.ts` | Component and unit tests. |
| `e2e/quotations.spec.ts` | Browser tests. |
| `mocks/modules/quotations.ts`, `mocks/pdf.ts` | The mock API. |

## Not built, limits and known gaps

- A quotation cannot be created, and a line cannot be added or removed, in the panel: requests come only from the wholesale site, and the API offers no such endpoint.
- No notes, no validity date and no discount on a quotation; the API has none.
- An accepted quotation is not turned into an order or an invoice. Accepting only records the outcome and takes stock; nothing is put back automatically if the business falls through.
- The emails are in English only and written by the API; the panel has no editor for them.
- The copies of the backend documents disagree on the number format: `reference/backend/quotations.md` says `Q-<year>-<0001>`, the API reference (section 24) says `RFQ-2026-1051` with older records keeping `Q-2026-0001`. The panel shows whatever `number` the API returns and builds nothing from it.
