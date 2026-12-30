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
- **A document is a snapshot.** It carries the seller (name, address, email, phone, website, VAT id, tax number, register entry, the footer), the customer (name, company, address, email: the billing address of the order), where the goods went when that is another address (`deliveryAddress`, since 2026-12-25), and the lines as they were. Changing the company details later changes no document that exists.
- **No invoice without the details of the seller.** Name, address, email and a VAT id or tax number must be set in the company settings ([settings](settings.md)). Until then the checkout is refused with `409 COMPANY_DETAILS_MISSING` and `details.missing`.
- **An order that is not paid has no invoice.**
- **A paid order that is cancelled gets a cancellation invoice** (Stornorechnung, since 2026-12-17). The invoice stays as it is; a credit note with `creditReason: "cancellation"` takes back what is left of it, so that the invoice, its credit notes and the cancellation come to zero, per VAT rate and to the cent. It is issued in a step of its own right after the cancellation, once per invoice (the unique index `one_cancellation_per_invoice`), and raises `payment.creditedAmount` of the order. **It is attached to the email about the cancellation** (`order_cancelled`, since 2026-12-26), as a PDF named after its number, and the text of the email names it; the cancellation of an order without an invoice carries nothing. The refund is decided on the order, as before. An order cancelled before that day has none until an admin issues it (`POST /v1/admin/billing/shop/orders/{orderId}/cancellation-invoice`).
- **A bill that goes up issues nothing.** Raising a corrected quantity again does not take a credit note back.
- **The language** is the language of the order. The PDF is drawn when it is asked for, from the stored document (section 2).
- Prices include VAT; the document holds net, VAT and gross by rate ([money and VAT](../business-logic/money-and-vat.md)). The PDF names the VAT rate on every row and states the tax in the bill, for each rate where there are several (section 2).

## 2. The PDF

An invoice and a credit note are drawn the same way, on A4, in the look of the shop on paper (the kit of the [packing list](orders.md#31-the-packing-list): `src/common/pdf/glass-sheet.ts`). The PDF shows the stored document and **works none of its amounts out again**: every amount of the bill is a field of the record (tested against the record and against what the API answers). The one figure worked out for the page is what reduced products saved against their regular prices: it stands in the bill as "Product discount", said and deducted nowhere, and counts in "You saved" under the amount.

| On the page | From |
| --- | --- |
| Upper left: the logo of the shop with the tagline "Bringing Home Closer." under it | the company settings (`logoUrl`); the logo built into the API where none is set or the set one cannot be drawn. The tagline is `BRAND_TAGLINE` in `src/common/brand-tagline.ts`, the same in both languages |
| Upper right, in small type: "Invoice" or "Credit note", the number, the date, the order, and for a credit note the invoice it corrects | `number`, `issuedAt` (in the timezone of the business), `orderNumber`, `invoiceNumber` |
| The seller in one small line; under it "Billing address" and "Shipping address" side by side: name, company, address | `seller`; `customer` (the billing address) at the left, `deliveryAddress` at the right. An order without a billing address of its own has one address, and both show it ([billing address](billing-address.md)) |
| One row per product: its number, the **picture of the product** as it is (no frame, in its own proportions), the name with the **pack size under it** ("250 g"), the quantity, the unit price, the **VAT rate of the row** ("7 %", "19 %") and the amount. No article number. A product that was ordered at a reduced price shows its **regular price crossed out to the left of the price it was sold at, both on one line**: the regular price smaller and grey, the price in the red the shop shows a reduced price in | `lines[]` with an article number; `lines[].vatRate`, the rate the invoice stored when it was issued, never the rate the product has today; `lines[].packSize` (the description of a line ends with the pack size as before, and the PDF does not say it twice), and for an invoice from before this field existed the pack size of the order item; `lines[].regularUnitPrice`, and for an invoice from before this field existed the `regularUnitPrice` of the order item |
| **No tag of a discount code on a row** (since 2026-12-30, the owner's decision): under the name of a product stands its pack size and nothing else, whether a code reached the row or not. The code is named once, in the bill, with all it took off. From 2026-12-18 to 2026-12-29 a row the code reached showed a small green tag beside its pack size, the code and what it took off that row | Nothing is read for it. `lines[].discountCode` and `lines[].discountAmount` are kept on the record as before (since 2026-12-18) and are not drawn |
| The bill, in rows with the amounts at the right: **Subtotal**, **Product discount**, Discount with its code, Coins redeemed, Shipping, Total excl. Tax, **Sales Tax**, and under a thin line, bold and in the size of the amounts above it (since 2026-12-25; larger before): **Paid**. The Sales Tax is **one amount without a rate**, with goods at several rates too (since 2026-12-26) | `totals`; the Subtotal is `totals.subtotal` plus the product discount, the goods at their regular prices; the Sales Tax is `totals.vatTotal` (the sum of `totals.vat[]` on an invoice from before that field). The product discount, the code and the coins are shown only when there are any; the code is named as its line of the invoice names it ("Discount DIWALI10"). "Paid" when `paidAt` is set, else "Total"; "Credited" on a credit note |
| In the bill, directly under the subtotal: "Product discount … -€ 1.42" ("Produktrabatt"), an amount with a minus sign like the code's | Worked out for the page: the sum of (regular price − price) × quantity of the reduced rows, from the regular prices and quantities the invoice keeps. Shown only when a product was reduced, never on a credit note. It is taken off the Subtotal of the page, which is why that Subtotal begins with the regular prices: **nothing is taken off twice** |
| Under the amount, small and green: "You saved € 1.70" | Worked out for the page: the product discount **plus what the discount code took off** (`totals.discount`), each counted once: "€ 1.42 + € 0.28". Shown when either is there, so also on an invoice with a code and no reduced product; never on a credit note. Redeemed coins and a delivery made free by a code are not counted. Until 2026-12-18 it was the product discount alone |
| For a credit note what happens to the amount, and the shop's own footer text | `footer` |
| At the foot of every page: the seller with address, email, phone, website, VAT ID, tax number and register entry; at the right "Page 1 of 2" and under it **"All prices incl. VAT."** ("Alle Preise inkl. MwSt."), which names no rate because a document can hold several | `seller` |

- **No boxes.** The page has no bordered plate: the table stands between thin lines, the addresses and the bill stand free. Its parts are in the kit both PDFs share (`letterhead`, `plainHead` in `src/common/pdf/glass-sheet.ts`).
- **Two kinds of discount, each a row, each taken off once** (since 2026-12-26, the owner's decision; from 2026-12-18 the product discount was a note "included in prices" beside a subtotal of the reduced prices). The bill begins with the goods at their **regular prices** (Subtotal). What **reduced products** saved is the row "Product discount", what a **discount code** took off the row "Discount CODE", both with a minus sign: Subtotal − Product discount − Discount − Coins redeemed + Shipping = Paid. Worked example, confirmed by `test/invoice-pdf.e2e-spec.ts`: Subtotal € 43.29, Product discount -€ 2.10, Discount WELCOME3 -€ 3.00, Shipping € 4.99, Paid € 43.18, "You saved € 5.10". "You saved" is the sum of the two. Nothing of this is stored or changed: `totals.subtotal` of the record is still the goods at the prices they were sold at, the totals, the VAT and the amount of the invoice are the ones of the record, and an invoice issued before shows the same bill when its PDF is fetched again. **No row carries a tag of the code** (since 2026-12-30): the code and its amount stand in the bill alone, on the invoice, the cancellation invoice and the credit note, in the emails about an order and on the website.
- **A discount code and redeemed coins have no row in the table.** The invoice stores them as negative lines per VAT rate, as before, and the API answers them as before; the PDF states them once, in the bill. **No row names the code or its share** (since 2026-12-30, the owner's decision; from 2026-12-18 a row the code reached showed both in a small green tag beside its pack size). The amount of a row stays quantity × unit price (`lineTotal`), the rows add up to the subtotal, and the code is taken off once, in the bill, under its name ("Discount WELCOME3"). What stays as it was: the unit price, the regular price crossed out beside a reduced one, the product discount, every amount, the VAT and the record. The share of the code that fell to the units of a row is still kept on the record (`lines[].discountCode`, `lines[].discountAmount`, since 2026-12-18): the shares add up to the "Discount" of the bill, nothing reads them for the page, and an invoice issued before 2026-12-30 shows no tag either when its PDF is fetched again.
- **The VAT rate stands on every row; the bill states the tax as one amount.** The table always has a VAT column, between the unit price and the amount (since 2026-12-18), and the foot of every page says "All prices incl. VAT." without a rate. The bill has the net amount ("Total excl. Tax") and the tax ("Sales Tax"): **one amount, no rate beside it, also for goods at several rates** (the owner's decision of 2026-12-26; before, an invoice with several rates had one tax row per rate with the net amount it is on). The rate of every product is still on its row. **What the bill no longer shows** with several rates: the net amount and the tax of each rate. § 14 Abs. 4 Nr. 7 and 8 UStG ask an invoice to break the fee and the tax down by rate; an invoice up to € 250 need only name the rates (§ 33 UStDV). For a consumer this changes nothing; a business customer who wants to deduct the input tax of an invoice above € 250 with two rates needs the breakdown. The record and the API hold the amounts by rate as before (`totals.vat[]`), so the rows can return without a change of data: confirm the form with the tax adviser. No row carries an amount of VAT.
- **Amounts.** The currency sign stands a thin space from its figure, in both languages and everywhere on the page: "€ 13.49", "13,49 €". The fonts of a PDF have no thin space, so the kit places the two parts (`spaced` in `src/common/pdf/glass-sheet.ts`, 0.22 of the size of the type).
- **Pictures.** The picture of a row is the one its order kept for that article (`items[].imageKey`). It is read from the **middle size the catalogue keeps of that picture** (up to 800 pixels) and made into a JPEG whose longer side is 208 pixels, eight to the point of the page, in its own proportions and at quality 90 (`src/storage/stored-pictures.service.ts`, `shape: 'own'`), so that it is sharp in print and when the page is enlarged; it is drawn without a frame or a ground. Where that file is gone, the file the order names is read; **where the order kept none, or its file is gone too, the row shows the main picture the catalogue has for that pack size today**. This is only read, the order is not changed. A product that has no picture in the catalogue has none on the invoice, and the invoice is drawn all the same: the remedy is a picture on the pack size. The picture of another pack size is never used: it would show another pack. A picture that stands on several rows, and the logo, are stored in the file once.
- **Pages.** A row is never split; the head of the table and a small head with the logo and the number are repeated on every following page; the bill is kept together, with the lines under it, and stands once, after the last row; the foot with the details of the seller is on every page and is measured first, so that nothing is drawn over it. 60 rows take four pages (tested), where the boxed page took five. The column of the unit price is as wide as the widest pair of a regular and a reduced price on the document needs (64 to 112 points; a pair wider than that, which no price of the shop is, stands in two lines), and the description takes what is left.
- **A credit note** reads "Credit note", in German "Rechnungskorrektur" with "Korrekturnummer" and "Korrekturdatum" (until 2026-12-17: "Gutschrift"; in the VAT law that word means an invoice written by the buyer), names the invoice it corrects, shows neither "Paid" nor "You saved", shows "Shipping" only when a delivery fee is credited, and its total is "Credited".
- **A cancellation invoice** reads "Cancellation invoice" / "Stornorechnung", names the invoice it cancels ("Cancels invoice" / "Storniert Rechnung"), its total is "Cancelled" / "Storniert", and a sentence under the bill says that it cancels the invoice in full and that a paid amount is refunded: "This document cancels the original invoice in full. If the invoice has already been paid, the amount will be refunded to you." / "Dieses Dokument storniert die ursprüngliche Rechnung vollständig. Falls die Rechnung bereits bezahlt wurde, wird Ihnen der Betrag zurückerstattet." (the owner's wording of 2026-12-27).
- **A note the law asks for** can be added under the shop's own footer (`InvoicesService.addFooterNote`). [Billing](billing.md) adds the words "Versteuerung nach vereinnahmten Entgelten" to every document issued from the day set in its settings (2028-01-01).
- **The language** of the labels, dates and amounts is the language of the document.
- What the law asks of an invoice and where it stands on the page (§ 14 Abs. 4 UStG): the seller and the buyer with their addresses, the VAT ID or tax number of the seller, the date, the number, what was delivered and how much of it, the net amount ("Total excl. Tax"), the tax ("Sales Tax") and the rate (on every row; with several rates the bill states the net amount and the tax of each). **The date of the delivery is not on the document** (§ 14 Abs. 4 Nr. 6 UStG): the record does not hold one, because the invoice is issued at the payment, before the dispatch. Whether the wording of the invoice needs it is a question for the tax adviser of Radhe Foods.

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
