# Order reviews

A customer reviews a **delivered order as a whole**, once, with stars and words; the admin reads the review; the shop then shows it among what customers say. Reviews are **not** about products: nothing is rated on a product card or a product page, and no product carries a rating. Since 2026-12-28 these are the only reviews of the shop: the Trustpilot integration was removed.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-11-02; 2026-12-28: the public list shows no date and no answer of Radhe Foods |
| **Code** | `src/modules/reviews` |
| **Collection** | `reviews` |
| **Permissions** | `reviews.read`, `reviews.manage` |
| **Admin panel** | Built; to follow: the answer is no longer called public ([prompt](../integration/prompts/admin-panel-changes-2026-12-28.md)) |
| **Retail website** | Built; to follow: no date and no "Reply from Radhe" in the public list ([prompt](../integration/prompts/retail-website-changes-2026-12-28.md)) |
| **Tests** | `test/reviews.e2e-spec.ts` |
| **Removed** | Reviews of single products and the feedback block of an order (2026-11-01, never in production); the Trustpilot integration (2026-12-28) |

## 1. Rules

- One review per order, for an order whose status is `delivered`. Unpaid, cancelled, confirmed, processing and dispatched orders cannot be reviewed; delivered orders are paid orders by construction.
- The review has two fields, both required: **"Your order"**, 1 to 5 stars, and **"Tell us about your experience"**, 10 to 2000 characters. Nothing else: no title, no delivery stars.
- Written once. The customer can neither change nor delete the review; only the admin deletes.
- Only the order's owner can review it: another customer's order answers `404 ORDER_NOT_FOUND`. Guests have no session and cannot review.
- Every review waits for the admin (`pending`). The admin publishes it (`published`, shown in the shop) or rejects it with a note the customer sees (`rejected`). The admin may answer a review and may delete it.
- **What everyone sees of a published review** (the owner's decision of 2026-12-28): the name of the customer, the stars, the text and the mark "Verified order". **No date and no answer of Radhe Foods.** Nothing of a record was deleted for this: the dates and the answers are kept, and the admin sees them as before.
- **The answer of the admin** is shown to the author of the review, in the account and on the order, and in the panel. It is never in the public list.
- The author is shown as the first name and the initial of the last name: "Priya S.". Closing the account deletes the person's reviews.

## 2. Store API

<!-- docs:routes /v1/store/reviews /v1/store/orders/:orderNumber/review /v1/store/me/reviews -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/reviews` | Public | The published order reviews, newest first, with the summary |
| GET | `/v1/store/orders/{orderNumber}/review` | Customer | The review of an order, and whether one can be written now |
| POST | `/v1/store/orders/{orderNumber}/review` | Customer | Review a delivered order |
| GET | `/v1/store/me/reviews` | Customer | Own reviews, newest first, with their status |
| GET | `/v1/store/me/reviews/reviewable` | Customer | Delivered orders the customer has not reviewed yet |

<!-- docs:end -->

| Endpoint | Auth | Answer |
| --- | --- | --- |
| `GET /v1/store/reviews?page=&limit=&rating=` | none | `{ items: [ public review ], page, limit, total, totalPages, summary: { average, count, distribution: { "1": 0, …, "5": 3 } } }`: the published reviews, newest first. `limit` up to 50, default 10. `rating` narrows to one number of stars; `summary` always counts all published reviews. 60 calls per minute per IP |
| `GET /v1/store/orders/{orderNumber}/review` | customer | `{ review: own review \| null, canReview }`. `canReview` is true for a delivered order without a review |
| `POST /v1/store/orders/{orderNumber}/review` | customer | Body `{ rating: 1–5, text: "…", locale? }`. `201 { review }`, status `pending`. `409 REVIEW_NOT_POSSIBLE` while the order is not delivered, `409 REVIEW_ALREADY_WRITTEN` for the second attempt, `400 VALIDATION_FAILED` without stars or words |
| `GET /v1/store/me/reviews` | customer | `{ items: [ own review ] }`, newest first, whatever the status |
| `GET /v1/store/me/reviews/reviewable` | customer | `{ items: [ order summary ] }`: the delivered orders without a review, newest delivery first, as `GET /v1/store/orders` lists them (`orderNumber`, `status`, `itemCount`, `preview[]`, totals, dates). Up to 50 |

`locale` defaults to the `Accept-Language` header, as everywhere.

**Public review** (what everyone sees):

```json
{
  "id": "672f…",
  "rating": 4,
  "text": "Everything arrived fresh and well packed.",
  "locale": "en",
  "authorName": "Anna S.",
  "verifiedPurchase": true
}
```

`verifiedPurchase` is always true: every review belongs to a delivered order. Until 2026-12-28 the public review also carried `writtenAt`, `publishedAt` and `reply`; they are gone from it. The list is still sorted newest first.

**Own review** (the customer's, from the order and the account): the public review plus `writtenAt`, `publishedAt`, `reply` (`{ text, at }`, or `null` without an answer), `orderNumber`, `status` (`pending`, `published`, `rejected`) and `rejectionNote` (the admin's note when rejected, else `null`).

The order detail (`GET /v1/store/orders/{orderNumber}`) does **not** carry the review. Read it with the review endpoint of the order.

## 3. Errors

| Code | Status | When |
| --- | --- | --- |
| `REVIEW_NOT_POSSIBLE` | 409 | The order is not delivered (`details.status` says what it is) |
| `REVIEW_ALREADY_WRITTEN` | 409 | The order has its review |
| `ORDER_NOT_FOUND` | 404 | Not the customer's order, or an order that was given up unpaid |
| `VALIDATION_FAILED` | 400 | Stars missing or out of 1 to 5, words missing or shorter than 10 characters |
| `REVIEW_NOT_FOUND` | 404 | Admin routes |

## 4. Retail website

**The review form** lives on the order detail of a delivered order. Read `GET /v1/store/orders/{orderNumber}/review` with the order:

- `canReview: true`: show the form. "Your order" with five stars (required) and "Tell us about your experience" as a text area (required, 10 to 2000 characters, count shown). Submit with `POST …/review`. On `201` show the review in place of the form with "Thank you. Your review will be shown once Radhe Foods has read it." On `409 REVIEW_ALREADY_WRITTEN` reload the review.
- `review` present: show the stars, the text, the date and a status badge: `pending` "Waiting for approval", `published` "Published", `rejected` "Not published" with `rejectionNote`, and the answer of Radhe Foods when `reply` is set. No edit, no delete.
- Not delivered and no review: show nothing about reviews.

**The account** gets a "Reviews" page: "Orders you can review" from `GET /v1/store/me/reviews/reviewable` (the order summary with a "Write a review" link to the order detail) and "Your reviews" from `GET /v1/store/me/reviews` with the status badge and the note. The sidebar needs no new count.

**"What our customers say"**: a section (home page, or a page of its own) from `GET /v1/store/reviews`: `summary.average` with the count ("4.6 of 5 from 128 orders"), the distribution bars if wanted, then the reviews with stars, the text, the author and a "Verified order" mark. **No date and no answer of Radhe Foods** (2026-12-28): the public review carries neither. Page with `page`; filter by `rating` if the section offers it. Show the section only while `summary.count > 0`.

**Texts** in English and German as the shop has them. Suggested German: "Ihre Bestellung", "Erzählen Sie uns von Ihrer Erfahrung", "Bewertung absenden", "Vielen Dank. Ihre Bewertung wird angezeigt, sobald Radhe Foods sie gelesen hat.", "Wartet auf Freigabe", "Veröffentlicht", "Nicht veröffentlicht", "Das sagen unsere Kunden", "Verifizierte Bestellung".

## 5. Admin API

<!-- docs:routes /v1/admin/reviews -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/reviews` | Admin: `reviews.read` | Order reviews, newest first |
| GET | `/v1/admin/reviews/count` | Admin: `reviews.read` | How many reviews match the filters |
| GET | `/v1/admin/reviews/{id}` | Admin: `reviews.read` | One review |
| POST | `/v1/admin/reviews/{id}/approve` | Admin: `reviews.manage` | Publish a review |
| POST | `/v1/admin/reviews/{id}/reject` | Admin: `reviews.manage` | Reject a review, with a word to the customer |
| POST | `/v1/admin/reviews/{id}/reply` | Admin: `reviews.manage` | Answer a review |
| DELETE | `/v1/admin/reviews/{id}/reply` | Admin: `reviews.manage` | Take the answer off a review |
| DELETE | `/v1/admin/reviews/{id}` | Admin: `reviews.manage` | Delete a review |

<!-- docs:end -->

| Endpoint | Body / query | Answer |
| --- | --- | --- |
| `GET /v1/admin/reviews` | `status`, `customerId`, `orderNumber`, `rating`, `limit`, `cursor`, `sort` (`createdAt`, `status`, `rating`) | `{ items, nextCursor }` |
| `GET /v1/admin/reviews/count` | the same filters | `{ total }` |
| `GET /v1/admin/reviews/{id}` | | `{ review }` |
| `POST /v1/admin/reviews/{id}/approve` | | `{ review }`, `published`; approving twice changes nothing |
| `POST /v1/admin/reviews/{id}/reject` | `{ note }` (shown to the customer) | `{ review }`, `rejected`; a published review is taken off the shop |
| `POST /v1/admin/reviews/{id}/reply` | `{ text }` | `{ review }`, the answer the author sees in the account; not shown in the public list; answering again replaces it |
| `DELETE /v1/admin/reviews/{id}/reply` | | `{ review }` |
| `DELETE /v1/admin/reviews/{id}` | | `204`. The customer may review the order again afterwards |

**The review:** `id`, `orderId`, `orderNumber`, `customerId`, `customer` (`{ id, name, email, deleted }`; "Deleted account" for a closed account), `rating`, `text`, `locale`, `authorName`, `status`, `publishedAt`, `moderation { adminId, admin, at, note } | null`, `reply { text, adminId, admin, at } | null`, `writtenAt`, `updatedAt`.

**Permissions:** `reviews.read` to look, `reviews.manage` to decide, answer and delete. The attention overview (`GET /v1/admin/attention`) carries `reviews: { pending }`.

## 6. Admin panel

- **Reviews page** (sidebar entry, `reviews.read`): the list with the `status` filter (`pending` first by default), columns order (link to the order), customer (link), stars, text (clamped), author name, written at, status badge. `rating` and `orderNumber` filters if the page has room.
- **Review detail**: the full text, the order and the customer, the history (`moderation`, `reply`), and the actions by status: Approve, Reject (note required, the customer sees it), Reply (seen by the customer in the account, not public since 2026-12-28; editable, removable), Delete (confirmation).
- **Order detail**: a "Review" box from `GET /v1/admin/reviews?orderNumber={orderNumber}`: the stars, the text, the status, a link to the review. Delivered orders without a review show nothing.
- **Customer detail**: a "Reviews" tab from `GET /v1/admin/reviews?customerId={id}`.
- **Start page**: the attention card for `reviews.pending` stays.
- **Products**: nothing. No rating, no reviews tab.

## 7. Data and connections

- `reviews`: one record per reviewed order (`orderId` is unique), with the customer, rating, text, language, the author name as shown, the status, the moderation and the admin's reply.
- A published review can earn the customer loyalty coins, once per order, when the admin switched that on ([rewards](rewards.md)).
- Closing an account deletes the person's reviews.
- The start page of the panel counts the reviews that wait (`reviews.pending`, [dashboard](dashboard.md)).
- **Trustpilot was removed on 2026-12-28** (the owner's decision): the module, its routes (`/v1/store/trustpilot`, `/v1/admin/trustpilot/…`), its setting, its job and its four environment variables. It was never switched on in the live shop, so no invitation was ever sent and nothing was shown. The collections `trustpilotInvitations` and `trustpilotSnapshots` were empty there and are no longer used; they can be dropped. Values of `TRUSTPILOT_*` that are still set on a server are ignored.

## 8. Code map

<!-- docs:files src/modules/reviews -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/reviews/admin-reviews.controller.ts` | Controller | Order reviews are read by the admin before the shop shows them. |
| `src/modules/reviews/review-view.service.ts` | Service | Turns the records into what the API answers. |
| `src/modules/reviews/review.schema.ts` | Schema | What the admin answered to a review. |
| `src/modules/reviews/reviews.module.ts` | Module | Order reviews. |
| `src/modules/reviews/reviews.service.ts` | Service | Order reviews. |
| `src/modules/reviews/store-reviews.controller.ts` | Controller | What customers say about their orders. |
| `src/modules/reviews/dto/review.dto.ts` | Requests | Request bodies and query parameters, with their validation. |

<!-- docs:end -->
