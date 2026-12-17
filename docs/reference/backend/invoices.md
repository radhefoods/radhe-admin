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
| **Tests** | `test/payments.e2e-spec.ts`, `test/returns.e2e-spec.ts`, `test/admin-requests.e2e-spec.ts`, `test/invoice-pdf.e2e-spec.ts` (the PDF), `test/billing-shop.e2e-spec.ts` (the cancellation invoice, the shared numbers) |

## 1. Rules

| | Invoice | Credit note |
| --- | --- | --- |
| Number | `INV-<year>-<6 digits>`, for example `INV-2026-000184` | `CN-<year>-<6 digits>` |
| Issued | When the payment is captured, in the transaction that confirms the order | When the final bill of an invoiced order goes down, in the transaction of that change |
| Content | The final bill of the order at that moment: the lines kept, the discount and coins as negative lines per VAT rate, the delivery fee, VAT by rate | The **difference** between the bill before and after, by VAT rate. It names the invoice it corrects, the reason (`return`, `adjustment`) and the reference (the return number, or the SKU and reason of the correction). With the reason `cancellation` it is the **cancellation invoice** of a cancelled order: all that the invoice and its earlier credit notes left on the bill |
| Paid | Issued and paid at the same moment (`paidAt`) | Not a payment: the money goes back with a [refund](payments-and-refunds.md) |

- **Numbers run per type and per year** (the year in the time zone of the business, `BUSINESS_TIMEZONE`). The invoices, cancellation invoices and corrections written in [billing](billing.md) take their numbers from the same two sequences (`InvoicesService.takeNumber`), so `INV-` and `CN-` are each one series for the whole business. The number is taken inside the transaction that writes the document: when the transaction fails, no number is used up. There are no gaps and no duplicates.
- **A document is a snapshot.** It carries the seller (name, address, email, phone, website, VAT id, tax number, register entry, the footer), the customer (name, company, address, email) and the lines as they were. Changing the company details later changes no document that exists.
- **No invoice without the details of the seller.** Name, address, email and a VAT id or tax number must be set in the company settings ([settings](settings.md)). Until then the checkout is refused with `409 COMPANY_DETAILS_MISSING` and `details.missing`.
- **An order that is not paid has no invoice.**
- **A paid order that is cancelled gets a cancellation invoice** (Stornorechnung, since 2026-12-17). The invoice stays as it is; a credit note with `creditReason: "cancellation"` takes back what is left of it, so that the invoice, its credit notes and the cancellation come to zero, per VAT rate and to the cent. It is issued in a step of its own right after the cancellation, once per invoice (the unique index `one_cancellation_per_invoice`), and raises `payment.creditedAmount` of the order. It is not emailed. The refund is decided on the order, as before. An order cancelled before that day has none until an admin issues it (`POST /v1/admin/billing/shop/orders/{orderId}/cancellation-invoice`).
- **A bill that goes up issues nothing.** Raising a corrected quantity again does not take a credit note back.
- **The language** is the language of the order. The PDF is drawn when it is asked for, from the stored document (section 2).
- Prices include VAT; the document holds net, VAT and gross by rate ([money and VAT](../business-logic/money-and-vat.md)). The PDF states the VAT as one amount and names the rate under the bill (section 2).

## 2. The PDF

An invoice and a credit note are drawn the same way, on A4, in the look of the shop on paper (the kit of the [packing list](orders.md#31-the-packing-list): `src/common/pdf/glass-sheet.ts`). The PDF shows the stored document and **works none of its amounts out again**: every amount of the bill is a field of the record (tested against the record and against what the API answers). The one figure worked out for the page is what reduced products saved, which stands beside the bill.

| On the page | From |
| --- | --- |
| Upper left: the logo of the shop with the tagline "Bringing Home Closer." under it | the company settings (`logoUrl`); the logo built into the API where none is set or the set one cannot be drawn. The tagline is `BRAND_TAGLINE` in `src/common/brand-tagline.ts`, the same in both languages |
| Upper right, in small type: "Invoice" or "Credit note", the number, the date, the order, and for a credit note the invoice it corrects | `number`, `issuedAt` (in the timezone of the business), `orderNumber`, `invoiceNumber` |
| The seller in one small line; under it "Billing address" and "Shipping address" side by side: name, company, address | `seller`, `customer`. An order has one address, so both show the same one |
| One row per product: its number, the **picture of the product** as it is (no frame, in its own proportions), the name with the **pack size under it** ("250 g"), the quantity, the unit price, the amount. No article number. A product that was ordered at a reduced price shows its **regular price crossed out above the price it was sold at**, which is printed in the red the shop shows a reduced price in | `lines[]` with an article number; `lines[].packSize` (the description of a line ends with the pack size as before, and the PDF does not say it twice), and for an invoice from before this field existed the pack size of the order item; `lines[].regularUnitPrice`, and for an invoice from before this field existed the `regularUnitPrice` of the order item |
| The bill, in rows with the amounts at the right: Subtotal, Discount with its code, Coins redeemed, Shipping, Total excl. Tax, **Sales Tax as one amount and without a rate**, and large: **Paid** | `totals`; the Sales Tax is `totals.vatTotal`. The discount and the coins are shown only when there are any, and named as their line of the invoice names them ("Discount DIWALI10"). "Paid" when `paidAt` is set, else "Total"; "Credited" on a credit note |
| Under the amount, small and green: "You saved €1.40" | Worked out for the page: the sum of (regular price − price) × quantity of the reduced rows. Shown only when a product was reduced, never on a credit note, and **taken off nothing**: the reduced prices are already the prices of the rows |
| Under the bill, small: the VAT rate. "All prices include 7 % VAT."; with several rates what each of them comes to: "All prices include VAT: 7 % on € 17.16 net = € 1.20 · 19 % on € 20.86 net = € 3.96." | `totals.vat[]` |
| For a credit note what happens to the amount, and the shop's own footer text | `footer` |
| At the foot of every page: the seller with address, email, phone, website, VAT ID, tax number and register entry, and "Page 1 of 2" | `seller` |

- **No boxes.** The page has no bordered plate: the table stands between thin lines, the addresses and the bill stand free. Its parts are in the kit both PDFs share (`letterhead`, `plainHead` in `src/common/pdf/glass-sheet.ts`).
- **A discount code and redeemed coins have no row in the table.** The invoice stores them as negative lines per VAT rate, as before, and the API answers them as before; the PDF states them once, in the bill.
- **The VAT is one amount in the bill; its rate stands under the bill.** Since 2026-12-12 the page has no table "VAT by rate" beside the bill and no rate beside "Sales Tax" (the owner's decision). An invoice must still name its rate, and with several rates the net amount and the tax of each (§ 14 Abs. 4 Nr. 7 and 8 UStG): that is the small line under the bill, which is what keeps the invoice complete and should not be removed without the tax adviser. An invoice whose lines all have the same rate (food at 7 %, the usual case) has no VAT column. An invoice with **more than one rate** names the rate on every row ("7 %", "19 %"), because the invoice must say which rate applies to which product (by § 32 UStDV the tax of an invoice with several rates may stand in a sum when every item names its rate). No row carries an amount of VAT in either case. The record and the API hold the amounts by rate as before.
- **Amounts.** The currency sign stands a thin space from its figure, in both languages and everywhere on the page: "€ 13.49", "13,49 €". The fonts of a PDF have no thin space, so the kit places the two parts (`spaced` in `src/common/pdf/glass-sheet.ts`, 0.22 of the size of the type).
- **Pictures.** The picture of a row is the one its order kept for that article (`items[].imageKey`). It is read from the **middle size the catalogue keeps of that picture** (up to 800 pixels) and made into a JPEG whose longer side is 208 pixels, eight to the point of the page, in its own proportions and at quality 90 (`src/storage/stored-pictures.service.ts`, `shape: 'own'`), so that it is sharp in print and when the page is enlarged; it is drawn without a frame or a ground. Where that file is gone, the file the order names is read; **where the order kept none, or its file is gone too, the row shows the main picture the catalogue has for that pack size today**. This is only read, the order is not changed. A product that has no picture in the catalogue has none on the invoice, and the invoice is drawn all the same: the remedy is a picture on the pack size. The picture of another pack size is never used: it would show another pack. A picture that stands on several rows, and the logo, are stored in the file once.
- **Pages.** A row is never split; the head of the table and a small head with the logo and the number are repeated on every following page; the bill is kept together, with the lines under it, and stands once, after the last row; the foot with the details of the seller is on every page and is measured first, so that nothing is drawn over it. 60 rows take four pages (tested), where the boxed page took five.
- **A credit note** reads "Credit note", in German "Rechnungskorrektur" with "Korrekturnummer" and "Korrekturdatum" (until 2026-12-17: "Gutschrift"; in the VAT law that word means an invoice written by the buyer), names the invoice it corrects, shows neither "Paid" nor "You saved", shows "Shipping" only when a delivery fee is credited, and its total is "Credited".
- **A cancellation invoice** reads "Cancellation invoice" / "Stornorechnung", names the invoice it cancels ("Cancels invoice" / "Storniert Rechnung"), its total is "Cancelled" / "Storniert", and a sentence under the bill says that it cancels the invoice in full and that a paid amount is refunded.
- **A note the law asks for** can be added under the shop's own footer (`InvoicesService.addFooterNote`). [Billing](billing.md) adds the words "Versteuerung nach vereinnahmten Entgelten" to every document issued from the day set in its settings (2028-01-01).
- **The language** of the labels, dates and amounts is the language of the document.
- What the law asks of an invoice and where it stands on the page (§ 14 Abs. 4 UStG): the seller and the buyer with their addresses, the VAT ID or tax number of the seller, the date, the number, what was delivered and how much of it, the net amount ("Total excl. Tax"), the tax ("Sales Tax") and the rate (the line under the bill, which with several rates states the net amount and the tax of each). **The date of the delivery is not on the document** (§ 14 Abs. 4 Nr. 6 UStG): the record does not hold one, because the invoice is issued at the payment, before the dispatch. Whether the wording of the invoice needs it is a question for the tax adviser of Radhe Foods.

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
