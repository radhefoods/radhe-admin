# Billing address of an order

Every order has a shipping address and a billing address. The goods go to the shipping address (`deliveryAddress`); the invoice is made out to the billing address. The checkout page has the box "Billing address is the same as shipping address", ticked from the start; a customer who unticks it types a second address.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-12-25 |
| **Code** | `src/modules/orders/orders.service.ts` (`separateBillingAddress`, `createPending`), `src/modules/orders/order.schema.ts` (`billingAddress`, `billingAddressOf`), `src/modules/orders/dto/order.dto.ts` (`BillingAddressDto`), `src/modules/invoices/invoices.service.ts`, `src/modules/invoices/invoice-pdf.service.ts` |
| **Collection** | `orders` (`billingAddress`), `invoices` (`deliveryAddress`) |
| **Permissions** | None of its own: `orders.read` for the order, `invoices.read` for the invoice, as before |
| **Admin panel** | Not started ([prompt](../integration/prompts/admin-panel-billing-address.md)) |
| **Retail website** | Not started ([prompt](../integration/prompts/retail-website-billing-address.md)) |
| **Tests** | `test/billing-address.e2e-spec.ts` |

The checkout is in [cart and checkout](cart-and-checkout.md) and, for a guest, in [customer accounts](customer-accounts.md#6-ordering-as-a-guest); the invoice in [invoices](invoices.md).

## 1. Rules

- **The same address is the default.** A checkout that sends no `billingAddress` (or `null`) means "the same as the shipping address". The order then keeps one address, and it is both. Every order placed before 2026-12-25 is such an order; none was changed.
- **An address of its own is kept with the order.** A checkout that sends `billingAddress` gets an order with `billingAddress` beside `deliveryAddress`. It is a copy, like the delivery address: nothing changes it later.
- **The shipping address typed again is not a second address.** When every field of `billingAddress` equals the delivery address (first name, last name, company, street, house number, additional line, postal code, city, country), the order keeps one address.
- **The fields** are those of a delivery address, without a phone number and without a label: `firstName`, `lastName`, `street`, `houseNumber`, `postalCode`, `city` are required; `company`, `additionalLine` and `countryCode` are optional. Limits and patterns are those of a delivery address ([customer accounts](customer-accounts.md)).
- **In Germany.** `countryCode` is `DE` (the default) and nothing else, like a delivery address. Another country answers `400 VALIDATION_FAILED`.
- **Typed at the checkout, for that order.** The billing address is not stored in the address book of the customer and is not remembered for the next order. For a signed-in customer the website can fill the fields from a saved address before sending them.
- **What follows the billing address:** the invoice, its credit notes and its cancellation invoice (`customer`), the name of the buyer in billing ([billing](billing.md): the register and the list of shop orders), and a row "Billing address" in the confirmation email.
- **What follows the shipping address, as before:** the packing list, the delivery, the country the shop delivers to, the country of a sale in the tax reports, `city` and `postalCode` in the admin's list of orders, the name and phone number of the order (`customer`), and the address kept with a guest record.
- **An order cannot be changed afterwards**: neither address has an edit call.

## 2. What is stored

| Where | Field | Content |
| --- | --- | --- |
| `orders` | `deliveryAddress` | Where the goods go. Always there, as before |
| `orders` | `billingAddress` | Only on an order with a billing address of its own: `firstName`, `lastName`, `company?`, `street`, `houseNumber`, `additionalLine?`, `postalCode`, `city`, `countryCode`. Absent: the delivery address is the billing address |
| `invoices` | `customer` | Who the document is made out to: name, company and address lines of the **billing** address, and the email address of the order |
| `invoices` | `deliveryAddress` | Only on a document of an order with a billing address of its own: name, company and address lines of the shipping address. Absent: the goods went to the address of `customer`, as on every document from before |

A credit note and a cancellation invoice copy both from their invoice.

## 3. API

No new route. Two requests take one more field, and the answers of an order and of an invoice carry more.

**The checkout of a signed-in customer:** `POST /v1/store/checkout`. `addressId` stays the shipping address.

```json
{
  "addressId": "66f2a0c1e4b0f1a2b3c4d5e6",
  "billingAddress": {
    "firstName": "Bina", "lastName": "Payer", "company": "Payer & Töchter",
    "street": "Rechnungsweg", "houseNumber": "7", "additionalLine": "c/o Buchhaltung",
    "postalCode": "80331", "city": "München", "countryCode": "DE"
  },
  "expectedTotal": 2296,
  "consent": { "accepted": true, "versions": { "terms": 3, "privacy": 2 } }
}
```

**The checkout of a guest:** `POST /v1/store/guest/checkout`. `address` stays the shipping address; `billingAddress` is the same object as above, beside it.

| `billingAddress` | Means |
| --- | --- |
| left out, or `null` | The box is ticked: the invoice goes to the shipping address |
| an object | The box is not ticked: the invoice goes to this address |

| Field of `billingAddress` | Type | Required | Validation |
| --- | --- | --- | --- |
| `firstName`, `lastName` | string | yes | 1–80 characters after trimming |
| `company` | string \| null | no | ≤120 |
| `street` | string | yes | 1–120 |
| `houseNumber` | string | yes | 1–20 |
| `additionalLine` | string \| null | no | ≤120 |
| `postalCode` | string | yes | Five digits |
| `city` | string | yes | 1–80 |
| `countryCode` | string | no | `DE`; the default |

A field the API does not know, `phone` and `label` among them, answers `400 VALIDATION_FAILED`. The other checks and answers of both checkouts are unchanged.

**The order in every answer** (`POST /v1/store/checkout`, `POST /v1/store/guest/checkout`, `GET /v1/store/orders/{orderNumber}`, `GET /v1/store/guest/orders/{orderNumber}`, `GET /v1/admin/orders/{id}`, and every admin call that answers an order):

```json
{
  "deliveryAddress": { "firstName": "Anna", "lastName": "Schmidt", "street": "Hauptstraße", "houseNumber": "12a", "postalCode": "60311", "city": "Frankfurt am Main", "countryCode": "DE", "phone": "+4915112345678" },
  "billingAddress": { "firstName": "Bina", "lastName": "Payer", "company": "Payer & Töchter", "street": "Rechnungsweg", "houseNumber": "7", "additionalLine": "c/o Buchhaltung", "postalCode": "80331", "city": "München", "countryCode": "DE" },
  "billingSameAsDelivery": false
}
```

- `billingAddress` is **always an address**: the customer's own, or the delivery address where there is no other (then the two objects are equal, `phone` included). `company`, `additionalLine` and `phone` are absent when unset, as in `deliveryAddress`.
- `billingSameAsDelivery` is `true` when the order has one address. On every order from before 2026-12-25 it is `true`.
- The lists of orders are unchanged.

**The invoice** (`GET /v1/store/invoices/{number}`, `GET /v1/admin/invoices/{id}`):

```json
{
  "customer": { "name": "Bina Payer", "company": "Payer & Töchter", "addressLines": ["Rechnungsweg 7", "c/o Buchhaltung", "80331 München", "Deutschland"], "email": "anna@example.com" },
  "deliveryAddress": { "name": "Anna Schmidt", "company": null, "addressLines": ["Hauptstraße 12a", "60311 Frankfurt am Main", "Deutschland"] }
}
```

- `customer` is who the document is made out to: the billing address.
- `deliveryAddress` is `null` when the goods went to the address of `customer`.
- **The PDF** shows "Billing address" at the left and "Shipping address" at the right, as it did; with a billing address of its own the two now differ. Nothing else of the PDF changed.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `VALIDATION_FAILED` | 400 | `billingAddress` is no object, a required field is missing or too long, the postal code is not five digits, the country is not `DE`, or a field is sent that the API does not know (`phone`, `label`, `isDefault`). No order was created |

## 4. Admin panel

- **The order view** shows two blocks side by side: "Shipping address" (`deliveryAddress`, with the phone number) and "Billing address" (`billingAddress`). With `billingSameAsDelivery: true` the billing block says "Same as shipping address" instead of repeating the address.
- **The invoice view**, where the panel shows the parties of an invoice itself: "Billing address" from `customer`, "Shipping address" from `deliveryAddress`, or from `customer` when it is `null`.
- Nothing to send: the panel cannot change an address of an order. The list of orders, the packing list and the PDF of the invoice need no change.

## 5. Retail website

- **The checkout page** (signed in and guest): under the shipping address the box "Billing address is the same as shipping address" / "Rechnungsadresse entspricht der Lieferadresse", **ticked from the start**. While ticked, no billing fields are shown and no `billingAddress` is sent.
- **Unticked:** the billing fields appear: first name, last name, company (optional), street, house number, additional line (optional), postal code, city. No phone number, no label, no country choice. All required fields must be filled before the order can be placed; `billingAddress` is sent with the checkout.
- **Ticked again:** the fields are hidden and `billingAddress` is left out; what was typed may be kept in the page for the case that the box is unticked again.
- **Signed in:** the fields can be filled from one of the saved addresses of the customer (`GET /v1/store/me/addresses`); what is sent is the fields, not an id. The billing address is not added to the address book.
- **`400 VALIDATION_FAILED`** names the field in `error.details[]` (`{ field: "billingAddress.postalCode", problems: [...] }`): show the message at the field.
- **The order page, the confirmation page and the guest order page** show "Shipping address" and "Billing address"; with `billingSameAsDelivery: true` the second says "Same as shipping address".
- The idempotency key, `expectedTotal` and every other part of the checkout stay as they are.

## 6. Code map

| File | What it holds |
| --- | --- |
| `src/modules/orders/dto/order.dto.ts` | `BillingAddressDto`, `billingAddress` of `CheckoutDto`, `toBillingAddress` |
| `src/modules/payments/dto/guest-checkout.dto.ts` | `billingAddress` of `GuestCheckoutDto` |
| `src/modules/orders/orders.service.ts` | `separateBillingAddress`: the address to keep, or nothing when it is the delivery address again |
| `src/modules/orders/order.schema.ts` | `billingAddress` of an order; `billingAddressOf` |
| `src/modules/orders/order-view.service.ts` | `billingAddress` and `billingSameAsDelivery` in the answers |
| `src/modules/invoices/invoices.service.ts` | The customer of an invoice from the billing address; `deliveryAddress` of the document |
| `src/modules/invoices/invoice-pdf.service.ts` | The two addresses on the PDF (`addresses`) |
| `src/modules/orders/order-notifications.service.ts`, `src/mail/templates/order.templates.ts` | The row "Billing address" of the confirmation email |
| `src/modules/billing/ledger/ledger.service.ts`, `src/modules/billing/shop/shop.service.ts` | The name of the buyer in billing |
