# Withdrawal from a contract ("Vertrag widerrufen")

A customer declares in the shop that they withdraw from a contract: with the form in the foot of every page (name, order number, email address, no sign-in), or with one button on an own order when signed in. The API keeps the declaration with the time of the server, links it to its order, and sends a confirmation of receipt at once: what was declared, with the date and time it arrived, and a link to follow it. The shop then decides: it **accepts** the withdrawal and settles it with what the shop has already (the cancellation of an order that has not arrived, or a return for goods that have), or it says **why there is no right of withdrawal**. The customer is told by email each time and sees the status with the link, without signing in.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-12-24 (declaration and confirmation of receipt); 2026-12-26 (decision, settlement, status for the customer) |
| **Code** | `src/modules/withdrawals`; the emails in `src/mail/templates/withdrawal.templates.ts`; the return of a withdrawal in `src/modules/returns/returns.service.ts` (`openForWithdrawal`) |
| **Collection** | `withdrawals`; the emails are records of `notifications`; a return of a withdrawal is a record of `returns` with `withdrawalId` |
| **Permissions** | `orders.read`, `orders.manage` |
| **Admin panel** | Not started: the list with its statuses, the decision, the card in the order view ([prompt](../integration/prompts/admin-panel-compliance-2026-12-26.md)) |
| **Retail website** | Not started here: the form still opens the email program instead of calling the API; the status page and the button on the order page are new ([prompt](../integration/prompts/retail-website-compliance-2026-12-26.md)) |
| **Tests** | `test/withdrawals.e2e-spec.ts`, `src/modules/withdrawals/withdrawal-rules.spec.ts`; the emails in `src/mail/templates/layout.spec.ts` |

How an email is queued, sent and retried is in [notifications](notifications.md). Returns are in [returns](returns.md), refunds in [payments and refunds](payments-and-refunds.md).

## 1. The law behind it

Read on 2026-12-26 at gesetze-im-internet.de. This is what the feature is built to; it is not legal advice, and the withdrawal instruction of the shop (the legal page `withdrawal`) is the owner's and the legal adviser's.

| Rule | What it says | Where the shop does it |
| --- | --- | --- |
| § 312g (1) BGB | A consumer may withdraw from a distance contract | The declaration, sections 2 and 4 |
| § 312g (2) BGB | No right of withdrawal for, among others, goods that spoil quickly or whose use-by date would soon pass (Nr. 2), sealed goods that are not suitable for return for reasons of health or hygiene once unsealed after delivery (Nr. 3), goods mixed inseparably with others after delivery (Nr. 4) | The admin decides per case: `reject` with `excluded_goods`. The API does not know which product is excepted |
| § 355 (1), (2) BGB | The withdrawal is declared to the trader, needs no reason, and the period is 14 days; sending the declaration in time is enough | No field for a reason; `receivedAt` is the time of the server |
| § 356 (2) Nr. 1 BGB | The period begins when the consumer has received the goods (with several parcels: the last one) | `assessment.periodEndsOn`: 14 days from `delivery.deliveredAt` of the order |
| § 356 (3) BGB | Without a proper instruction about the right the period does not begin; it ends at the latest 12 months and 14 days after the goods arrived | `assessment.longStopOn`, as a hint for the admin |
| § 356a BGB (since 19 June 2026) | A shop with online contracts offers a withdrawal function: labelled "Vertrag widerrufen", always available during the period, easy to find; the consumer names themselves, the contract and an electronic address for the confirmation; a second button "Widerruf bestätigen"; the trader confirms the receipt without delay on a durable medium, with the content and the date and time of receipt | The form and the two buttons are the website's; `POST /v1/store/withdrawals` and the email `withdrawal_received` are the rest |
| § 357 (1) BGB | Both sides return what they received within 14 days | `assessment.returnDueOn`, `assessment.refundDueOn`: 14 days from the day the declaration arrived |
| § 357 (2) BGB | The trader also pays back the delivery charge, except the extra for a dearer kind of delivery than the cheapest standard one | A complete return credits the delivery fee ([returns](returns.md)); a cancelled order is refunded whole |
| § 357 (3) BGB | The refund uses the same means of payment | Refunds go through Stripe to the means of payment of the order ([payments](payments-and-refunds.md)) |
| § 357 (4) BGB | The trader may hold the refund until the goods are back or the consumer has shown that they were sent | The email of an acceptance with a return says so; the refund follows the completed return |
| § 357 (5) BGB | The consumer bears the direct cost of sending the goods back if the trader told them so, unless the trader agreed to bear it | The emails say nothing about who pays: they point to the withdrawal instruction, and the admin can add a note |
| § 357a BGB | Compensation for a loss of value through handling that was not needed to check the goods, if the consumer was instructed | Not built: a return can be completed with fewer units, the rest is the admin's |
| §§ 187 (1), 188, 193 BGB | The day of the event is not counted; a period ends with its last day; a last day on a Saturday, Sunday or public holiday moves to the next working day | `lastDayOf` in `withdrawal-rules.ts`. **Public holidays are not known to the API** |

## 2. Rules

**What a declaration is**

- `name`, `orderNumber` and `email` are required; `items` (which goods, in the customer's words) and `locale` are optional. **No reason is asked for**, and the API has no field for one.
- Everything is kept **as the customer wrote it**: the name, the order number and the text of the goods are trimmed and otherwise unchanged. The email address is stored in lower case.
- `orderNumber` is free text of 1 to 40 characters and is **not checked against a pattern**. A declaration with a slip in the order number has still been made, so it is kept and confirmed like any other.
- `receivedAt` is the clock of the server at the moment the declaration is stored. It is the time the confirmation names.
- **A signed-in customer** withdraws from an own order with `POST /v1/store/orders/{orderNumber}/withdrawals`: the name and the address are the ones of the order, `confirm: true` stands for the second button. It is the same declaration, stored and confirmed the same way.
- **The declaration itself is never changed** afterwards. What changes is what the shop adds: the link to an order, the status, the decision.

**Linking to the order**

- The number the customer wrote is read generously: `RF-1084`, `rf 1084`, `#RF1084` and `1084` all name the order `RF-1084`.
- The declaration is linked **when an order has this number and was placed with this email address** (compared without regard to upper and lower case). Both must fit: the right number with another address links nothing.
- An order that was given up unpaid does not count, as everywhere a customer looks an order up.
- A declaration that found its order this way says `how: "automatic"`. That link is fixed.
- A declaration without an order stays in the list of the panel (`linked=false`) until an admin links it by hand (`how: "manual"`). A link made by hand can be changed and taken away again **until the declaration is decided**.
- **The answer of the public form is the same whether or not an order was found.** The call tells nobody which order numbers exist, or which address an order belongs to.

**Status**

| Status | Meaning | How it gets there |
| --- | --- | --- |
| `received` | It arrived; the shop has not decided | Every new declaration. A record of before 2026-12-26 has no status and counts as `received` |
| `accepted` | The shop recognises the withdrawal; the settlement is under way | `POST …/accept` |
| `rejected` | The shop says there is no right of withdrawal, and why | `POST …/reject` |
| `completed` | Accepted and settled: the goods are back or never left, the money went back | By itself or with `POST …/complete`, see below |

- A declaration is decided **once**. A second decision answers `409 WITHDRAWAL_ALREADY_DECIDED`.
- Receiving a declaration changes **nothing about the order**. Only an acceptance does, and only in the way the admin chooses.

**Accepting: three ways to settle**

| `settlement` | For | What happens | Completes |
| --- | --- | --- | --- |
| `order_cancelled` | An order that is not with the customer yet (`pending_payment`, `confirmed`, `processing`, `dispatched`) | The order is cancelled exactly as the button of the order view does it (reason `customer_request`, a line that names the withdrawal): the units go back to the stock, a cancellation invoice is issued for an invoiced order, what was paid waits for its refund | By itself, when nothing paid is left on the cancelled order (`paymentStatus` is neither `paid` nor `authorized`) |
| `return` | A delivered order | A return is opened for the goods, **accepted from the start** (`approved`) and **not bound to the return window** of the shop: the period of a withdrawal is the law's. `items` names the units; left out, it is every unit the customer still has. The customer gets the email of an approved return as well | By itself, when that return is completed (the goods are back, the bill is lowered, the refund follows as with every return) |
| `manual` | Anything else, for example a parcel that was refused at the door | Nothing else changes | Only with `POST …/complete` |

- An acceptance needs an order: `409 WITHDRAWAL_ORDER_MISSING` for a declaration that is linked to none.
- **When settling fails, nothing is decided**: `409 ORDER_CANNOT_BE_CANCELLED` (the goods are with the customer), `409 RETURN_NOT_POSSIBLE` (not delivered), `409 RETURN_QUANTITY_INVALID` (more than the customer has). The declaration stays `received` and no email is sent.
- A return of a withdrawal carries `withdrawalId` and the reason `changed_mind` on its lines (a withdrawal needs no reason; this is the nearest the returns have). It is completed, credited and refunded like every return: a complete return credits the delivery fee too.
- The withdrawal does not move money. Refunds stay with [payments and refunds](payments-and-refunds.md), decided by the admin.

**Rejecting**

| `reason` | The customer reads |
| --- | --- |
| `period_expired` | The 14 days had ended when the declaration arrived |
| `excluded_goods` | The law provides no right of withdrawal for these goods (§ 312g (2) BGB), with the two examples that matter for groceries |
| `order_not_found` | No order belongs to what was written. The only reason that needs no linked order to make sense |
| `not_a_consumer_contract` | The order was not placed as a consumer |
| `other` | Only the note: `note` is required |

- `note` (up to 2000 characters) is added to the email of either decision in a box "A note from Radhe Foods". `internalNote` is for the panel only and never reaches the customer.
- The email of a rejection ends with the sentence that the statutory rights in case of defects are not affected.

**The dates (`assessment`)**

- Worked out in the calendar of the shop (`BUSINESS_TIMEZONE`), as days `YYYY-MM-DD`.
- `deliveredOn`: the day of `delivery.deliveredAt`; `null` while the order is not delivered or no order is linked.
- `periodEndsOn`: `deliveredOn` + 14 days; a Saturday or Sunday moves to Monday. `null` before delivery: the period has not begun, and a withdrawal is possible already.
- `inTime`: the declaration arrived on or before `periodEndsOn`; `true` before delivery; `null` without an order.
- `longStopOn`: `deliveredOn` + 12 months + 14 days.
- `returnDueOn`, `refundDueOn`: the day the declaration arrived + 14 days.
- **They are an aid, not a verdict.** The API does not refuse a late declaration and does not reject it by itself: whether the customer was instructed properly, whether a holiday moved the day, and whether the goods are excepted is not in the database.

**The status link**

- The emails to the customer carry `<SHOP_URL>/withdrawal/status?token=…`. The token is the id of the declaration and a signature of it (HMAC-SHA256 with `LINK_HMAC_SECRET`): it opens the status of that one declaration and nothing else, and does not expire.
- The status shows what was declared and what the shop decided. It shows **no email address, no postal address, no amount and no internal note**.

**Sent twice**

- The same declaration (name, order number, email address and goods word for word) that arrives again **within ten minutes** is the first one sent twice. It is answered as the first, and nothing is stored or emailed again.

**Limits**

- 5 declarations per minute per IP address (`429 RATE_LIMITED`); 30 status calls per minute.
- The texts are length-limited (`name` 120, `orderNumber` 40, `items` 2000 characters) and shown as text, never as markup.

## 3. The emails

| Type | To | When | Language | Subject |
| --- | --- | --- | --- | --- |
| `withdrawal_received` | The address of the declaration | At once, for every declaration | `locale`, else `Accept-Language`, else English | "Confirmation of receipt: your withdrawal" / "Eingangsbestätigung Ihrer Widerrufserklärung" |
| `withdrawal_received_admin` | The company email of the settings (`company.email`) | At once, for every declaration | English | "Withdrawal declared for order RF-1084" (the number as written) |
| `withdrawal_accepted` | The address of the declaration | `POST …/accept` | The language of the declaration | "Your withdrawal for order RF-1084 is accepted" / "Ihr Widerruf zur Bestellung RF-1084 wurde angenommen" |
| `withdrawal_rejected` | The address of the declaration | `POST …/reject` | The language of the declaration | "Your withdrawal for order RF-1084" / "Ihr Widerruf zur Bestellung RF-1084" |

- **The confirmation of receipt** holds the content of the declaration and **the date and time of receipt to the second with the time zone** (`24 Dec 2026, 14:05:09 CET`, in German `24.12.2026, 14:05:09 MEZ`), and a button to the status. It confirms the receipt and nothing else.
- **Accepted** says what happens next, by settlement: the order is cancelled and nothing has to be sent back; or the goods are to be sent back without delay and by `returnDueOn` at the latest (sending them in time is enough), with the number of the return; or the shop gets in touch. It names the day by which the refund is due, says that the refund uses the same means of payment and, with a return, that it may be held until the goods are back or shown to be sent. For the costs of the return it points to the withdrawal instruction.
- **Rejected** gives the reason in a sentence, the note, and how to answer.
- All go to the address the declaration named. None contains a product, an address or an amount of the order.
- All are queued as every email: retried on failure, listed under the notifications and with the messages of the order. One email per declaration and step (`dedupeKey`).
- All four have a sample in the [email testing](email-testing.md) of the panel (group "Withdrawals").

## 4. API

**Retail website**

<!-- docs:routes /v1/store/withdrawals -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| POST | `/v1/store/withdrawals` | Public | Declare to withdraw from a contract |
| GET | `/v1/store/withdrawals/status` | Public | How far a declaration of withdrawal is, by the link of its emails |

<!-- docs:end -->

The two calls of an own order (`GET` and `POST /v1/store/orders/{orderNumber}/withdrawals`) are listed with the [orders](orders.md).

### `POST /v1/store/withdrawals`

Public. No authentication, no cookie, no `Idempotency-Key`.

```json
{
  "name": "Anna Schmidt",
  "orderNumber": "RF-1084",
  "email": "anna@example.com",
  "items": "1 x Basmati Rice 5 kg",
  "locale": "de"
}
```

| Field | Required | Rules |
| --- | --- | --- |
| `name` | yes | 1 to 120 characters after trimming |
| `orderNumber` | yes | 1 to 40 characters after trimming; any text |
| `email` | yes | An email address, at most 254 characters; trimmed and put in lower case |
| `items` | no | At most 2000 characters; line breaks are kept. Left out or empty: not said |
| `locale` | no | `en` or `de`: the language of the confirmation. Left out: the `Accept-Language` header, else English |

**Success:** `201`, always of this shape:

```json
{ "received": true, "receivedAt": "2026-12-24T13:05:09.412Z" }
```

`receivedAt` is the moment of receipt in UTC: the same moment the confirmation email names in the time zone of the shop. Show it to the customer in their own time zone.

**Errors**

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_FAILED` | A required field is missing or empty, a text is too long, `email` is no email address, `locale` is neither `en` nor `de`, or the body has a field the API does not know. `details` names the field. Nothing was stored and no email was sent |
| 429 | `RATE_LIMITED` | More than 5 calls in a minute from one IP address |

There is no "order not found" and no "already declared": both are answered `201`.

### `GET /v1/store/withdrawals/status?token=…`

Public. `token` is the one of the link in the emails.

```json
{
  "withdrawal": {
    "name": "Anna Schmidt",
    "orderNumber": "RF-1084",
    "items": "1 x Basmati Rice 5 kg",
    "receivedAt": "2026-12-24T13:05:09.412Z",
    "status": "accepted",
    "decidedAt": "2026-12-27T09:12:44.000Z",
    "reason": null,
    "note": "Please send the parcel to the address on the label.",
    "settlement": "return",
    "return": { "returnNumber": "RF-1084-R1", "status": "approved" },
    "returnDueOn": "2027-01-07",
    "refundDueOn": "2027-01-07",
    "completedAt": null
  }
}
```

| Field | Meaning |
| --- | --- |
| `orderNumber` | The number of the linked order, else the number as the customer wrote it |
| `status` | `received`, `accepted`, `rejected` or `completed` |
| `reason`, `note` | With a rejection its reason; with either decision the note of the shop. `null` otherwise |
| `settlement` | With an acceptance: `order_cancelled`, `return` or `manual` |
| `return` | The return of the goods and its status (`approved`, `completed`, …), or `null` |
| `returnDueOn` | With an acceptance by return: the day until which the goods are to be sent back |
| `refundDueOn` | With an acceptance: the day until which the money goes back |

`404 WITHDRAWAL_TOKEN_INVALID` for a token that is not genuine; `400 VALIDATION_FAILED` without one.

### `GET /v1/store/orders/{orderNumber}/withdrawals`

Signed-in customer, own orders only (`404 ORDER_NOT_FOUND` otherwise).

```json
{
  "period": { "deliveredOn": "2026-12-20", "endsOn": "2027-01-04", "running": true },
  "items": [ { "…": "as GET /v1/store/withdrawals/status answers it" } ]
}
```

- `period.endsOn` is `null` before delivery. `period.running` is true until the end of that day and before delivery; false for a cancelled order.
- `period` is a help for the page (show the button prominently while it runs). **A declaration can be sent in any case**; the shop decides whether it holds.

### `POST /v1/store/orders/{orderNumber}/withdrawals`

Signed-in customer. Body `{ "confirm": true, "items": "1 x Basmati Rice 5 kg", "locale": "de" }`: `confirm` must be `true`, the other two are optional. `201` with `received`, `receivedAt` and the answer of the `GET`, the new declaration first. The confirmation of receipt goes to the address of the order.

### Shop workflow

1. The link "Vertrag widerrufen" / "Withdraw from contract" in the foot of every page opens the form: name, order number, email address for the confirmation, and an optional text field for the goods. No field for a reason.
2. The customer confirms with the second button ("Widerruf bestätigen" / "Confirm withdrawal"). That click sends `POST /v1/store/withdrawals`. **The form must not open the email program instead**: only the API keeps the declaration and confirms its receipt.
3. `201`: show that the declaration was received, with `receivedAt` as date and time, and that a confirmation with a link to the status was sent. Say the same for every `201`.
4. `400`: show the message at the field `details` names. `429`: ask to try again in a minute. Any other failure: say that the declaration was **not** received and offer to send it again.
5. The page `/withdrawal/status?token=…` (and its German path) calls `GET /v1/store/withdrawals/status` and shows the status, the decision, the note and the two days. `404`: "This link is not valid."
6. On the page of an own order, a button "Withdraw from contract" (while `period.running`, prominent; afterwards still reachable), a confirmation step with the second button, then `POST /v1/store/orders/{orderNumber}/withdrawals`; below it the declarations of the order with their status.

**Admin panel**

<!-- docs:routes /v1/admin/withdrawals -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/withdrawals` | Admin: `orders.read` | Declarations of withdrawal, newest first |
| GET | `/v1/admin/withdrawals/count` | Admin: `orders.read` | How many declarations match the filters of the list |
| GET | `/v1/admin/withdrawals/{id}` | Admin: `orders.read` | One declaration, with what is needed to decide it |
| POST | `/v1/admin/withdrawals/{id}/accept` | Admin: `orders.manage` | Accept a withdrawal, and settle it |
| POST | `/v1/admin/withdrawals/{id}/reject` | Admin: `orders.manage` | Do not accept a withdrawal, and say why |
| POST | `/v1/admin/withdrawals/{id}/complete` | Admin: `orders.manage` | Say that an accepted withdrawal is settled |
| PUT | `/v1/admin/withdrawals/{id}/order` | Admin: `orders.manage` | Link a declaration to its order by hand, or take the link away |

<!-- docs:end -->

### A declaration in the list

```json
{
  "id": "676ab0c1d2e3f4a5b6c7d8e9",
  "name": "Anna Schmidt",
  "orderNumber": "rf 1084",
  "email": "anna@example.com",
  "items": "1 x Basmati Rice 5 kg",
  "locale": "de",
  "receivedAt": "2026-12-24T13:05:09.412Z",
  "order": {
    "id": "6751c0ffee0123456789abcd",
    "orderNumber": "RF-1084",
    "how": "automatic",
    "linkedByAdmin": null,
    "linkedAt": "2026-12-24T13:05:09.412Z"
  },
  "status": "accepted",
  "decision": {
    "outcome": "accepted",
    "at": "2026-12-27T09:12:44.000Z",
    "byAdmin": { "id": "…", "name": "…" },
    "reason": null,
    "note": "Please send the parcel to the address on the label.",
    "settlement": "return",
    "return": { "id": "…", "returnNumber": "RF-1084-R1" }
  },
  "completedAt": null,
  "completedByAdmin": null,
  "internalNote": null
}
```

`decision` is `null` while the declaration waits. `completedByAdmin` is `null` when it completed itself.

### One declaration (`GET …/{id}` and the answer of every action)

The fields of the list, and:

| Field | Meaning |
| --- | --- |
| `orderState` | `{ orderStatus, paymentStatus, deliveredAt }` of the linked order, or `null` |
| `returnState` | `{ id, returnNumber, status, completedAt }` of the return of the withdrawal, or `null` |
| `assessment` | The dates of section 2: `deliveredOn`, `periodEndsOn`, `longStopOn`, `inTime`, `receivedOn`, `returnDueOn`, `refundDueOn` |
| `possible.cancelOrder` | The declaration is undecided and the order can still be cancelled: offer `order_cancelled` |
| `possible.openReturn` | The declaration is undecided, the order is delivered and units are left to take back: offer `return` |

### `GET /v1/admin/withdrawals`

**Permission:** `orders.read`. Newest first.

| Query | Meaning |
| --- | --- |
| `status` | `received` (waits for a decision), `accepted`, `rejected` or `completed` |
| `orderId` | The declarations of one order: what the order view shows. When given, `linked` is ignored |
| `linked` | `false`: the declarations without an order. `true`: the others |
| `email` | The declarations that named this address |
| `limit` | 1 to 100, default 25 |
| `cursor` | `nextCursor` of the page before |

Answers `{ "items": [ declaration, … ], "nextCursor": "…" | null }`. `GET …/count` takes the same filters and answers `{ "total": 3 }`: with `status=received` the number for a badge.

### `POST /v1/admin/withdrawals/{id}/accept`

**Permission:** `orders.manage`.

```json
{
  "settlement": "return",
  "items": [{ "variantId": "6751c0ffee0123456789abce", "quantity": 1 }],
  "note": "Please send the parcel to the address on the label.",
  "internalNote": "Called the customer."
}
```

`items` only with `return`; left out, every unit the customer still has. Answers `{ "withdrawal": … }`.

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_FAILED` | `settlement` is missing or unknown, an item is not whole |
| 409 | `WITHDRAWAL_ALREADY_DECIDED` | Decided before; `details.status` |
| 409 | `WITHDRAWAL_ORDER_MISSING` | The declaration is linked to no order |
| 409 | `ORDER_CANNOT_BE_CANCELLED` | `order_cancelled` for an order that is with the customer |
| 409 | `RETURN_NOT_POSSIBLE` | `return` for an order that is not delivered |
| 409 | `RETURN_QUANTITY_INVALID`, 400 `ORDER_ITEM_NOT_FOUND` | `items` asks for more than is left, or for a pack size the order has not |

### `POST /v1/admin/withdrawals/{id}/reject`

**Permission:** `orders.manage`. Body `{ "reason": "period_expired", "note": "…", "internalNote": "…" }`. `400 VALIDATION_FAILED` for `other` without `note`; `409 WITHDRAWAL_ALREADY_DECIDED`.

### `POST /v1/admin/withdrawals/{id}/complete`

**Permission:** `orders.manage`. Body `{ "internalNote": "…" }` or `{}`. Marks an accepted withdrawal as settled and records who said so. Said for one that is completed already, it answers the declaration unchanged. `409 WITHDRAWAL_NOT_ACCEPTED` for a declaration that is `received` or `rejected`. No email.

### `PUT /v1/admin/withdrawals/{id}/order`

**Permission:** `orders.manage`. Links a declaration to its order by hand, moves it to another order, or takes the link away.

```json
{ "orderId": "6751c0ffee0123456789abcd" }
```

`orderId` is the id of the order (not its number), or `null` to take a link made by hand away. No email is sent and nothing about the order changes.

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_FAILED` | `orderId` is missing or is no id |
| 403 | `ADMIN_PERMISSION_DENIED` | The permission is missing |
| 404 | `WITHDRAWAL_NOT_FOUND` | No such declaration |
| 404 | `ORDER_NOT_FOUND` | No such order |
| 409 | `WITHDRAWAL_LINK_FIXED` | The declaration found its order by what the customer wrote (`how: "automatic"`) |
| 409 | `WITHDRAWAL_ALREADY_DECIDED` | The declaration is decided |

### Panel workflow

1. **The list "Withdrawals"** (with the orders in the menu): tabs or a filter by `status`, a badge with `GET …/count?status=received`, the filter "Without an order" (`linked=false`). A row shows the date and time, the name, the order number as written, the linked order as a link or "No order", and the status.
2. **One declaration**: what the customer wrote; the order with `orderState`; the dates of `assessment` with a clear mark for `inTime` (`true`: within 14 days; `false`: after them; `null`: no order) and the sentence that public holidays and the question of excepted goods are not checked; the decision once there is one; `returnState` with a link to the return.
3. **Deciding** (while `status` is `received`): "Accept" opens the choice of settlement. Offer "Cancel the order" when `possible.cancelOrder`, "Open a return" when `possible.openReturn` (with the lines of the order to pick units, all preselected), and "Settle by hand" always; a field for the note to the customer and one for the internal note. "Do not accept" asks for the reason (the five of section 2) and the note, required with "Other". Both say that the customer gets an email.
4. **Completing**: on an accepted declaration with `settlement: "manual"`, a button "Mark as settled". The others show what they wait for: "Completes when return RF-1084-R1 is completed" or "Completes when the cancelled order is refunded", with a link there.
5. **Linking by hand**: on an undecided declaration without an order, "Link to an order"; on one linked by hand, "Change order" and "Remove link". A declaration with `how: "automatic"` or with a decision offers neither.
6. **Order view**: `GET /v1/admin/withdrawals?orderId=…`; with entries, a card "Withdrawal declared" at the top of the order, each with its status and a link to the declaration.
7. **Return view**: a return with `withdrawalId` shows "From a withdrawal" with a link to the declaration.
8. Teach the notification list the two new types (`withdrawal_accepted`, `withdrawal_rejected`).

## 5. Data

- `withdrawals`: one record per declaration: `name`, `orderNumber`, `email`, `items`, `locale`, `receivedAt`, the IP address and the browser of the request (`ip`, `userAgent`, never answered by the API), `order` when it has one (`orderId`, `orderNumber`, `how`, `adminId`, `at`), `status`, `decision` (`outcome`, `at`, `adminId`, `reason`, `note`, `settlement`, `returnId`, `returnNumber`), `completedAt`, `completedBy`, `internalNote`. Indexes in [database-indexes](../architecture/database-indexes.md).
- A record of before 2026-12-26 has no `status`: it is read as `received` and found by the filter `status=received`. No migration is needed.
- `returns.withdrawalId`: the declaration a return settles.
- **Completion is worked out when somebody looks**: the list, the count, one declaration and the customer's status complete the accepted declarations whose return is completed or whose cancelled order has nothing paid left. No job runs for it.
- There is no call that deletes a declaration. Closing a customer account does not touch them: they are kept with the records of the orders.

## 6. Going live

1. Deploy the API. Declarations that exist stay as they are and count as `received`.
2. `npm run db:indexes` on the server creates the index by status ([deployment](../architecture/deployment.md#5-commands-for-the-server)).
3. Check that the company details have an email address (`company.email`): the heads-up to the shop goes there.
4. Publish the withdrawal instruction (legal page `withdrawal`): the emails point to it for the costs of a return.
5. Release the website (the form on the API, the status page, the button on the order page), then the panel.

## 7. Not built

- No automatic decision: a late declaration is not rejected by itself, and no product is marked as excepted from withdrawal.
- No refund by the withdrawal itself, and no reminder when `refundDueOn` comes near.
- No compensation for a loss of value (§ 357a BGB) as a figure of its own.
- No public holidays in the dates.
- No upload, and no choice of single products in the public form: the goods are a free text there. The admin picks the units when opening the return.
- A guest follows a declaration with the link of the emails; the guest order page shows none.

## 8. Code map

<!-- docs:files src/modules/withdrawals -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/withdrawals/admin-withdrawals.controller.ts` | Controller | Declarations of withdrawal, as customers sent them from the shop. |
| `src/modules/withdrawals/store-withdrawals.controller.ts` | Controller | "Withdraw from contract" in the shop. |
| `src/modules/withdrawals/withdrawal-notifications.service.ts` | Service | The emails about a declaration of withdrawal, queued with the notifications module. |
| `src/modules/withdrawals/withdrawal-rules.spec.ts` | Unit tests | 9 tests |
| `src/modules/withdrawals/withdrawal-rules.ts` | Rules and helpers | The dates the law attaches to a withdrawal from a distance contract (§§ 355 to 357 BGB), worked out for the admin who decides and for the customer who waits. |
| `src/modules/withdrawals/withdrawal.schema.ts` | Schema | A customer declares to withdraw from a contract ("Vertrag widerrufen"). |
| `src/modules/withdrawals/withdrawal.view.ts` | View | A declaration of withdrawal, as the admin panel shows it. |
| `src/modules/withdrawals/withdrawals.module.ts` | Module | "Withdraw from contract". |
| `src/modules/withdrawals/withdrawals.service.ts` | Service | Declarations of withdrawal. |
| `src/modules/withdrawals/dto/withdrawal.dto.ts` | Requests | Request bodies and query parameters of the withdrawal routes, with their validation. |

<!-- docs:end -->
