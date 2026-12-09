# Invoices and credit notes

Every paid order gets an invoice at the moment it is paid. Whenever its bill goes down afterwards (a return, a corrected quantity, a resolved problem report), a credit note is issued for the difference. Both are documents with a number that is never reused, and neither is ever changed.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-10-16 (issued with the payment) |
| **Code** | `src/modules/invoices` |
| **Collection** | `invoices` (both document types); the numbers come from `counters` |
| **Permissions** | `payments.read` |
| **Admin panel** | Built |
| **Retail website** | Built |
| **Tests** | `test/payments.e2e-spec.ts`, `test/returns.e2e-spec.ts`, `test/admin-requests.e2e-spec.ts`, `test/invoice-pdf.e2e-spec.ts` (the PDF) |

## 1. Rules

| | Invoice | Credit note |
| --- | --- | --- |
| Number | `INV-<year>-<6 digits>`, for example `INV-2026-000184` | `CN-<year>-<6 digits>` |
| Issued | When the payment is captured, in the transaction that confirms the order | When the final bill of an invoiced order goes down, in the transaction of that change |
| Content | The final bill of the order at that moment: the lines kept, the discount and coins as negative lines per VAT rate, the delivery fee, VAT by rate | The **difference** between the bill before and after, by VAT rate. It names the invoice it corrects, the reason (`return`, `adjustment`) and the reference (the return number, or the SKU and reason of the correction) |
| Paid | Issued and paid at the same moment (`paidAt`) | Not a payment: the money goes back with a [refund](payments-and-refunds.md) |

- **Numbers run per type and per year** (the year in the time zone of the business, `BUSINESS_TIMEZONE`). The number is taken inside the transaction that writes the document: when the transaction fails, no number is used up. There are no gaps and no duplicates.
- **A document is a snapshot.** It carries the seller (name, address, email, phone, website, VAT id, tax number, register entry, the footer), the customer (name, company, address, email) and the lines as they were. Changing the company details later changes no document that exists.
- **No invoice without the details of the seller.** Name, address, email and a VAT id or tax number must be set in the company settings ([settings](settings.md)). Until then the checkout is refused with `409 COMPANY_DETAILS_MISSING` and `details.missing`.
- **An order that is not paid has no invoice.** An order that is cancelled after the payment keeps its invoice; no credit note is issued for a cancellation: the refund is decided on the order.
- **A bill that goes up issues nothing.** Raising a corrected quantity again does not take a credit note back.
- **The language** is the language of the order. The PDF is drawn when it is asked for, from the stored document (section 2).
- Prices include VAT; the document shows net, VAT and gross by rate ([money and VAT](../business-logic/money-and-vat.md)).

## 2. The PDF

An invoice and a credit note are drawn the same way, on A4, in the look of the shop on paper (the kit of the [packing list](orders.md#31-the-packing-list): `src/common/pdf/glass-sheet.ts`). The PDF shows the stored document and **works nothing out again**: every amount on it is a field of the record (tested against the record and against what the API answers).

| On the page | From |
| --- | --- |
| The logo of the shop, "Invoice" or "Credit note", the number, and the seller in one line | the company settings (`logoUrl`); the logo built into the API where none is set or the set one cannot be drawn. `number`, `seller` |
| "Bill to": name, company, address | `customer` |
| "Details": number, date, order, and for a credit note the invoice it corrects. "PAID" on an invoice | `number`, `issuedAt` (in the timezone of the business), `orderNumber`, `invoiceNumber`, `paidAt` |
| One row per line: its number, the **picture of the product**, the description with the article number, the quantity, the unit price, the amount | `lines[]`; the picture is the one the order kept for that article (`items[].imageKey`) |
| "VAT summary": for every rate the net amount, the VAT and the gross amount; a row "Sum" when there are several rates | `totals.vat[]`, `totals.netTotal`, `totals.vatTotal` |
| The totals: goods, discount, coins redeemed, delivery, and "Total" (or "Credited") | `totals` |
| "All prices include VAT.", for a credit note what happens to the amount, and the shop's own footer text | `footer` |
| At the foot of every page: the seller with address, email, phone, website, VAT ID, tax number and register entry, and "Page 1 of 2" | `seller` |

- **The VAT is in the summary, not on every row.** An invoice whose lines all have the same rate (food at 7 %, the usual case) has no VAT column: the rate and the amounts stand once, in the summary. An invoice with **more than one rate** names the rate on every row ("7 %", "19 %"), because the invoice must say which rate applies to which product (§ 14 Abs. 4 Nr. 8 UStG; by § 32 UStDV the tax of an invoice with several rates may stand in a sum when every item names its rate). No row carries an amount of VAT in either case.
- **Pictures.** The picture of a line is found by its article number in the order of the invoice, read from the storage and made into a small JPEG (`src/storage/stored-pictures.service.ts`). A line without an article (the discount, the delivery) and a product whose picture is gone are drawn without one; the invoice is drawn all the same. A picture that stands on several rows, and the logo, are stored in the file once.
- **Pages.** A row is never split; the head of the table and a small head with the logo and the number are repeated on every following page; the VAT summary and the totals are kept together and stand once, after the last row; the foot with the details of the seller is on every page and is measured first, so that nothing is drawn over it (tested with 60 rows on three pages and more).
- **A credit note** reads "Credit note", names the invoice it corrects, shows no "PAID", and its total is "Credited".
- **The language** of the labels, dates and amounts is the language of the document.
- What the law asks of an invoice and where it stands on the page (§ 14 Abs. 4 UStG): the seller and the buyer with their addresses, the VAT ID or tax number of the seller, the date, the number, what was delivered and how much of it, the net amount by rate, the rate, the tax. **The date of the delivery is not on the document** (§ 14 Abs. 4 Nr. 6 UStG): the record does not hold one, because the invoice is issued at the payment, before the dispatch. Whether the wording of the invoice needs it is a question for the tax adviser of Radhe Foods.

## 3. Where documents show

- The confirmation email of an order carries the invoice as a PDF, drawn when the message is sent.
- The customer: the list of own documents, one document, the PDF. A guest opens the PDF with the token of the order.
- The admin: the list with the filters `type`, `customerId`, `orderNumber`, `number` (exact) and `numberPrefix`, one document with every line, the PDF. The payment view of an order lists its documents.
- `payment.invoiceNumber` on the order, `payment.creditedAmount` as the sum of its credit notes.

## 4. API

<!-- docs:routes /v1/store/invoices /v1/admin/invoices -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/invoices` | Customer | Own invoices and credit notes, newest first |
| GET | `/v1/store/invoices/{number}` | Customer | One document |
| GET | `/v1/store/invoices/{number}/pdf` | Customer | The document as a PDF |
| GET | `/v1/admin/invoices` | Admin: `payments.read` | Invoices and credit notes, newest first |
| GET | `/v1/admin/invoices/{id}` | Admin: `payments.read` | One document with every line |
| GET | `/v1/admin/invoices/{id}/pdf` | Admin: `payments.read` | The document as a PDF |

<!-- docs:end -->

A guest reads the PDF at `GET /v1/store/guest/orders/{orderNumber}/invoices/{number}/pdf` ([customer accounts](customer-accounts.md)). Sections 11 of [store-api.md](../api/store-api.md) and 12 of [admin-api.md](../api/admin-api.md) have the fields. The only error of its own is `404 INVOICE_NOT_FOUND` (unknown, or of another customer).

## 5. Code map

<!-- docs:files src/modules/invoices -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/invoices/invoice-attachment.service.ts` | Service | Lets a notification carry an invoice. |
| `src/modules/invoices/invoice-number.pipe.ts` | Pipe | An invoice or credit note number from the URL. |
| `src/modules/invoices/invoice-pdf.service.ts` | Service | Draws an invoice or a credit note as a PDF, page by page, in the look of the shop. |
| `src/modules/invoices/invoice-view.service.ts` | Service | Turns the records into what the API answers. |
| `src/modules/invoices/invoice.schema.ts` | Schema | An invoice is a record. |
| `src/modules/invoices/invoices.controller.ts` | Controller | The invoices and credit notes of the customer who is signed in. |
| `src/modules/invoices/invoices.module.ts` | Module | Invoices and credit notes. |
| `src/modules/invoices/invoices.service.ts` | Service | The difference of two bills, by VAT rate. |
| `src/modules/invoices/dto/invoice.dto.ts` | Requests | Request bodies and query parameters, with their validation. |

<!-- docs:end -->
