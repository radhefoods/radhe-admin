# Reviews

**Status:** Implemented
**API reference:** section 28 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/order-reviews.md`](../reference/backend/order-reviews.md)

A customer of the retail shop reviews a delivered order as a whole, once, with 1 to 5 stars and a text. Every review waits here until an admin publishes it, so that the shop shows it among what customers say, or rejects it with a note the customer reads. The admin may answer a review and may delete it; since 2026-12-28 the answer is not public: its author sees it in the account, the shop does not show it. The reasons are in [`DECISIONS.md`](../../DECISIONS.md) ("Order reviews (2 November 2026)").

**What exists and what does not:**

- **Order reviews:** built, as described here.
- **Product reviews:** do not exist. The API replaced them with order reviews before they reached production; no product carries a rating and the product pages of the panel show nothing about reviews. Section 8 of `reference/backend/customer-accounts.md` still describes them and is superseded by `reference/backend/order-reviews.md`.
- **Trustpilot:** there is no Trustpilot integration. One was built on 29 November 2026 and removed on 28 December 2026 with the API's; order reviews are the only review system.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/reviews` | `src/app/(panel)/reviews/page.tsx` | `ReviewsView` | The reviews, starting on those that wait, with filters, sort and "load more". |
| `/reviews/[id]` | `src/app/(panel)/reviews/[id]/page.tsx` | `ReviewView` | One review: the stars and text, the decisions, the answer, the order and the customer. |

The addresses are `routes.reviews` and `routes.review(id)` in `src/lib/routes.ts`. "Reviews" is an entry of the "Customers" group in `src/components/shell/nav.ts` and carries the count of pending reviews (`attention.reviews.pending`).

A review also appears in two other places:

- the **order page** shows the one review of the order in a box with the stars, the text, the status and a link (`OrderReviewCard` in `src/features/orders/order-view.tsx`), only with `reviews.read` and only when a review exists;
- the **customer page** has a Reviews tab (see [customers](customers.md)).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `reviews.read` | The list, the review page, the box on the order page, the tab on the customer page. |
| `reviews.manage` | Publish, reject, answer, remove the answer, delete. |

Both pages are wrapped in `RequirePermission permission="reviews.read"`. Without `reviews.manage` every action button stays visible, disabled, with a hint; the answer is shown as text instead of a field. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Find a review

The status filter starts on "Pending"; "All" shows every review. The list also filters by rating (1 to 5 stars), finds the review of an order by its number (typed as `RF-1084`, `1084` or `#1084`; anything else reads "This is not an order number" and no request is sent) and accepts `?customerId=` from the customer page. Sorts: newest or oldest first, lowest or highest rating first, by status. The list is paged by cursor (25 per request) with "Load more" and a total from `GET /reviews/count`.

Columns: order (a link to the order), customer, stars, the text clamped to two lines (a link to the review), author name, written, status.

### Publish

"Publish" on a pending review, "Publish after all" on a rejected one. The confirmation says that the shop shows the review with the stars, the words, the author's name and the month, and that the customer is not told.

### Reject

"Reject" on a pending review, "Take off the shop" on a published one. A note to the customer is required (at most 1,000 characters, `REVIEW_NOTE_MAX`); the customer reads it in their account next to the review. A rejected review shows who rejected it, when, and the note.

### Reply

The card "Your answer" is a small form on the page: the answer (at most 2,000 characters, `REVIEW_REPLY_MAX`). Its description says who sees it: "The customer sees this answer in their account. It is not shown publicly in the shop." (until 2026-12-28 the shop showed the answer under the review, and the card was called "Your public answer"). "Save the answer" becomes "Replace the answer" once one exists: answering again replaces what was there. "Remove the answer" asks first. A failure is shown under the field.

### Delete

"Delete" asks the admin to type `DELETE`. The review disappears from the shop and from the customer's account, and the customer may review the order again. Afterwards the panel returns to the list. The dialog points out that rejecting with a note keeps the review on record instead.

## Rules and calculations

- Which decisions a status offers (`reviewActions`): publish what is not published, reject what is not rejected. Answering and deleting are always offered. The API decides in the end.
- A review is never edited in the panel, and the customer cannot rewrite it.
- The author name is the API's ("Priya S.": first name and the initial of the last name).
- Publishing a review may earn the customer coins, and rejecting or deleting it afterwards takes them back, when the rule is on. See [discounts and rewards](../business-logic/discounts-and-rewards.md#earning-rules).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/reviews` | The list, the customer tab, the box on the order page (`orderNumber`) | `api.reviews.list` |
| `GET /v1/admin/reviews/count` | The total under the list | `api.reviews.count` |
| `GET /v1/admin/reviews/{id}` | The review page | `api.reviews.get` |
| `POST …/{id}/approve` | Publish | `api.reviews.approve` |
| `POST …/{id}/reject` | Reject, with `{ note }` | `api.reviews.reject` |
| `POST …/{id}/reply`, `DELETE …/{id}/reply` | Answer, remove the answer | `api.reviews.reply`, `removeReply` |
| `DELETE …/{id}` | Delete | `api.reviews.remove` |

The functions are in `src/lib/api/endpoints/accounts.ts` (`reviewsApi`). Query keys: `queryKeys.reviews.list`, `count` and `detail`. Every write (`useReviewActions`) replaces the cached review with the API's answer and carries `meta.invalidates = invalidation.review`: the review lists, the start page (`attention`) and everything under `rewards`. `REVIEW_NOT_FOUND` on the page reads "This review does not exist"; a refused decision is shown in its dialog.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/reviews/reviews-view.tsx` | The list. |
| `src/features/reviews/review-view.tsx` | The review page: the decision dialogs and the answer card. |
| `src/features/reviews/review-columns.tsx` | `reviewColumns` (shared with the customer page) and `ReviewCard` for phones. |
| `src/features/reviews/rules.ts` | The limits, `reviewActions`, `reviewTitle`. |
| `src/features/reviews/queries.ts` | Reads, `useOrderReview`, the five writes. |
| `src/components/domain/stars.tsx` | The stars. |
| `src/lib/api/endpoints/accounts.ts`, `src/lib/api/types/reviews.ts` | Endpoint functions and types. |
| `src/features/reviews/review-flows.test.tsx` | Component tests. |
| `e2e/accounts.spec.ts` | Browser tests (publishing a review; a viewer changes nothing). |
| `mocks/modules/accounts.ts` | The mock API. |

## Not built, limits and known gaps

- No product reviews and no ratings on products (see the top of this document).
- No Trustpilot or any other outside review service: no import, no export, no invitation emails, no widget.
- No bulk decisions: reviews are published or rejected one at a time, from the page of the review.
- No search in the text of reviews; the API finds a review by order number, customer, status and rating only.
- No email to the customer when a review is published or rejected; the backend specification says there are no new emails for reviews.
