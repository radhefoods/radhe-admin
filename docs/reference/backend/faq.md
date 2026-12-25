# FAQ (questions and answers)

Questions and answers the admin keeps: in English and German, under optional headings (groups), in the admin's order, published or not. The shop shows the published ones.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-10-24 |
| **Code** | `src/modules/faq` |
| **Collections** | `faqGroups`, `faqs` |
| **Permissions** | `content.read`, `content.manage` |
| **Admin panel** | Built |
| **Retail website** | Built |
| **Tests** | `test/faq.e2e-spec.ts` |

## 1. The model

| Collection | Record | Fields |
| --- | --- | --- |
| `faqGroups` | A heading: "Orders", "Delivery", "Returns" | `name { en, de? }`, `sortOrder` (0 first), `isVisible` (default true; a hidden group hides its questions in the shop) |
| `faqs` | One question with its answer | `question { en, de? }` (≤300 chars each), `answer { en, de? }` (≤20 000 chars each, plain text or Markdown, as the legal texts), `groupId` (a group, or `null`), `sortOrder` (position within its group, 0 first), `isPublished` (default false), `publishedAt` (when it was first published) |

Rules:

- English is required for the question and the answer; German falls back to English in the shop until it is filled in.
- A new group goes last among the groups; a new question goes last in its group; a question moved to another group goes last there.
- The order of the groups is set with one complete list. The order of the questions of a group is set with a list that may be partial: the named questions come first, the rest keeps its order (the same rule as the product order of a category).
- A group with questions cannot be deleted; move or delete the questions first.
- The shop sees only published questions of visible groups. Questions without a group come after the groups.

## 2. Admin API

<!-- docs:routes /v1/admin/faq-groups /v1/admin/faqs -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/faq-groups` | Admin: `content.read` | All groups in display order, with their question counts |
| POST | `/v1/admin/faq-groups` | Admin: `content.manage` | Create a group; it goes last in the order |
| PUT | `/v1/admin/faq-groups/order` | Admin: `content.manage` | Set the order of all groups |
| GET | `/v1/admin/faq-groups/{id}` | Admin: `content.read` | One group |
| PATCH | `/v1/admin/faq-groups/{id}` | Admin: `content.manage` | Rename a group or switch its visibility |
| DELETE | `/v1/admin/faq-groups/{id}` | Admin: `content.manage` | Delete an empty group |
| GET | `/v1/admin/faqs` | Admin: `content.read` | The questions, in display order within their groups |
| POST | `/v1/admin/faqs` | Admin: `content.manage` | Create a question; it goes last in its group |
| PUT | `/v1/admin/faqs/order` | Admin: `content.manage` | Set the order of the questions of a group |
| GET | `/v1/admin/faqs/{id}` | Admin: `content.read` | One question |
| PATCH | `/v1/admin/faqs/{id}` | Admin: `content.manage` | Change a question, its answer, group or published switch |
| DELETE | `/v1/admin/faqs/{id}` | Admin: `content.manage` | Delete a question |

<!-- docs:end -->

**Permissions:** `content.read` to see, `content.manage` to change (shared with the blog). All routes need a signed-in admin.

### The group object

```json
{
  "id": "66f3…",
  "name": { "en": "Orders", "de": "Bestellungen" },
  "isVisible": true,
  "sortOrder": 0,
  "faqCount": 4,
  "publishedCount": 3,
  "createdAt": "2026-10-24T09:00:00.000Z",
  "updatedAt": "2026-10-24T09:00:00.000Z"
}
```

`faqCount` and `publishedCount` come with the list only.

### The FAQ object

```json
{
  "id": "66f4…",
  "question": { "en": "Can I cancel my order?", "de": "Kann ich meine Bestellung stornieren?" },
  "answer": { "en": "Yes, until we start preparing it. Open the order in your account and choose *Cancel order*.", "de": "Ja, bis wir mit der Vorbereitung beginnen. …" },
  "groupId": "66f3…",
  "group": { "id": "66f3…", "name": { "en": "Orders", "de": "Bestellungen" } },
  "sortOrder": 0,
  "isPublished": true,
  "publishedAt": "2026-10-24T09:05:00.000Z",
  "createdAt": "2026-10-24T09:00:00.000Z",
  "updatedAt": "2026-10-24T09:05:00.000Z"
}
```

### Groups

| Endpoint | Body | Answer |
| --- | --- | --- |
| `GET /v1/admin/faq-groups` | | `{ items: [group…], ungrouped: { total, published } }` in display order |
| `POST /v1/admin/faq-groups` | `{ name: { en, de? }, isVisible? }` | `201 { group }`, last in the order |
| `GET /v1/admin/faq-groups/{id}` | | `{ group }` |
| `PATCH /v1/admin/faq-groups/{id}` | `{ name?, isVisible? }` | `{ group }` |
| `PUT /v1/admin/faq-groups/order` | `{ orderedIds: [every group exactly once] }` | `{ items }` in the new order |
| `DELETE /v1/admin/faq-groups/{id}` | | `204`; `409 FAQ_GROUP_HAS_FAQS` (`details.faqs`) while it has questions |

Errors: `404 FAQ_GROUP_NOT_FOUND`, `400 FAQ_GROUP_ORDER_INVALID` (`details.expected`: the ids the list must contain), `400 VALIDATION_FAILED`.

### Questions

| Endpoint | Body | Answer |
| --- | --- | --- |
| `GET /v1/admin/faqs` | query `groupId`, `ungrouped=true`, `isPublished` | `{ items: [faq…] }`: grouped questions first, groups in display order, then the ones without a group; within a group by position |
| `POST /v1/admin/faqs` | `{ question: { en, de? }, answer: { en, de? }, groupId?: id \| null, isPublished? }` | `201 { faq }`, last in its group |
| `GET /v1/admin/faqs/{id}` | | `{ faq }` |
| `PATCH /v1/admin/faqs/{id}` | any of the fields of the creation; `groupId: null` takes the question out of its group | `{ faq }`; a moved question goes last in the new group |
| `PUT /v1/admin/faqs/order` | `{ groupId?: id \| null, orderedIds: [ids of that group, partial allowed] }` | `{ items }`: the complete list of the group in its new order |
| `DELETE /v1/admin/faqs/{id}` | | `204` |

Publishing is the `isPublished` switch of `PATCH`. The first time it is switched on, `publishedAt` is set.

Errors: `404 FAQ_NOT_FOUND`, `404 FAQ_GROUP_NOT_FOUND` (unknown `groupId`), `400 FAQ_ORDER_INVALID` (`details.unknown`: ids that are not questions of that group, `details.expected`: the ids that are), `400 VALIDATION_FAILED` (English missing, text too long, more than 500 ids).

Example of a partial reorder: the group has A 0, B 1, C 2, D 3. `{ "groupId": "…", "orderedIds": ["C"] }` gives C 0, A 1, B 2, D 3.

## 3. Public API

<!-- docs:routes /v1/store/faqs -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/faqs` | Public | The published questions, under their headings |

<!-- docs:end -->

### `GET /v1/store/faqs`

**Authentication:** none. `?locale=en|de` (else `Accept-Language`). `Cache-Control: public, max-age=300`.

```json
{
  "groups": [
    {
      "id": "66f3…",
      "name": "Bestellungen",
      "items": [
        { "id": "66f4…", "question": "Kann ich meine Bestellung stornieren?", "answer": "Ja, bis wir mit der Vorbereitung beginnen. …" },
        { "id": "66f5…", "question": "Kann ich meine Bestellung verfolgen?", "answer": "Ja: …" }
      ]
    },
    {
      "id": "66f6…",
      "name": "Lieferung",
      "items": [ { "id": "66f7…", "question": "Wie lange dauert die Lieferung?", "answer": "2 bis 4 Werktage." } ]
    },
    {
      "id": null,
      "name": null,
      "items": [ { "id": "66f8…", "question": "Habt ihr ein Geschäft in Frankfurt?", "answer": "Noch nicht." } ]
    }
  ]
}
```

- Only visible groups with at least one published question, in the admin's order; within a group the published questions in the admin's order.
- Published questions without a group come as a last entry whose `id` and `name` are `null`. There is at most one such entry; leave it out when there is none.
- `answer` is plain text or Markdown: render it with the renderer the shop uses for the legal texts.
- `groups: []` means nothing is published: the FAQ page shows nothing, or is left out of the navigation.

## 4. Admin panel

- A page **FAQ** under the content or settings area (where the legal texts live), permission `content.read`; every write disabled without `content.manage`.
- The page lists the groups as sections in order, each with its questions in order, then "Without group". Each question shows its English question, a published badge, and the German question under it when present.
- Reordering with the drag handle pattern already used for categories and banners: the groups among themselves (send the complete list), the questions within a group (send the group's complete list to `PUT /v1/admin/faqs/order`).
- A form for a question: question and answer in two language tabs (English required), group select (with "No group"), published switch. Save with `POST` or `PATCH`; the answer carries the saved record.
- Groups: add, rename, hide or show, delete (disabled while `faqCount` > 0, with a hint).
- On `FAQ_ORDER_INVALID`, reload the list: the group changed in the meantime.

## 5. Retail website

- A page `/faq` (and `/de/faq` or however the shop routes languages) that reads `GET /v1/store/faqs?locale=…` and renders each group as a heading with its questions as an accordion or a list, in the order given. Ungrouped questions without a heading, or under a generic one.
- Anchors: `#faq-<id>` on every question, so a link can open one.
- SEO: the page emits `FAQPage` structured data (`mainEntity: Question[]` with `acceptedAnswer`) built from the same answer, the answers as plain text.
- Cache the answer as the shop caches the settings (the API allows five minutes); a change in the panel shows within that time.
- Render `answer` as Markdown with the existing renderer; no raw HTML.

## 6. The questions the shop started with

On 2026-12-25 the FAQ of the shop was filled for the first time: 7 groups with 35 questions, each in English and German, all published. They were written into `faqGroups` and `faqs` directly, in the shape `POST /v1/admin/faqs` stores; from then on they are ordinary records the admin changes, hides or deletes in the panel.

| Group | Questions | What they cover |
| --- | ---: | --- |
| Orders | 7 | How to order, guest or account, no minimum order value, the cart reserves nothing, cancelling and changing an order, a missing confirmation |
| Payment | 7 | Card and PayPal through Stripe, security, a failed payment and the 72 hours, VAT, the invoice, discount codes, refunds |
| Delivery | 4 | Germany only, the delivery fee, the delivery time, tracking |
| Returns and complaints | 5 | The right of withdrawal and its exceptions, asking for a return, who pays the way back, a damaged or wrong product, when the money comes back |
| Products and availability | 4 | What the shop sells, where ingredients and allergens stand, pack sizes, the back-in-stock email |
| Customer account | 7 | Sign-up, a forgotten password, the profile, the wishlist, reviews, the newsletter, deleting the account |
| Contact | 1 | Email address, phone number, hours |

Every answer says what the shop does at that date: the rules are those of the feature documents, the legal statements follow the published Terms and Conditions, and nothing was written that the shop does not do (no coins while the rewards are off, no carrier by name, no pick-up, nothing about shelf life or the origin of products).

**Six answers repeat a figure of the settings or of the code. The API does not keep them in step: when the figure changes, the answer must be changed in the panel.**

| Answer | Figure | Where it comes from |
| --- | --- | --- |
| "Is there a minimum order value?", "How much does delivery cost?" | Free from 39.99 €; 6.99 € up to 20.00 € of goods, 4.99 € above; 30 kg per parcel | The setting `shipping` ([shipping](shipping/README.md)) |
| "How long does delivery take?" | 2 to 4 working days | The setting `delivery.estimate` |
| "How do I request a return?", "A product arrived damaged, is wrong or is missing" | 14 days after the delivery; five photos | The return policy (`windowDays`, `issueWindowDays`); `MAX_ISSUE_IMAGES` of the problem reports |
| "Can I cancel my order?" | Until the order is dispatched | The setting `order_policy.customerCancellation` |
| "Which payment methods can I use?" | Card and PayPal | `PAYMENT_METHOD_TYPES` in `src/modules/payments/stripe-live.gateway.ts` |
| "How can I reach Radhe Foods?" | Email address, phone number, Monday to Friday 9:00 to 17:00 | The company details and the setting `footer` |

Also fixed in the code and named in an answer: the 72 hours an unpaid order waits, the six-digit sign-up code and its 15 minutes, the 60 minutes of a password link, the 8 characters of a password.

## 7. Code map

<!-- docs:files src/modules/faq -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/faq/admin-faq.controller.ts` | Controller | 12 routes under `/v1/admin/faq-groups`, `/v1/admin/faqs`. |
| `src/modules/faq/faq-group.schema.ts` | Schema | A heading under which questions are gathered on the FAQ page. |
| `src/modules/faq/faq.module.ts` | Module | Questions and answers the admin keeps, shown on the FAQ page of the shop. |
| `src/modules/faq/faq.schema.ts` | Schema | One question with its answer, in both languages. |
| `src/modules/faq/faq.service.ts` | Service |  |
| `src/modules/faq/store-faq.controller.ts` | Controller | The FAQ page of the shop. |
| `src/modules/faq/dto/faq.dto.ts` | Requests | The question. |

<!-- docs:end -->
