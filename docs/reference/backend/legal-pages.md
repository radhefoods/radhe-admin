# Legal pages: imprint, shipping, refunds, terms, privacy, withdrawal, guarantee, accessibility

The eight legal pages of the shop are written, versioned and published in the admin panel, under **Settings → Legal texts**. Publishing a new version archives the one before without changing it; every version can be read, compared and downloaded for good. Two of the pages, the terms and the privacy policy, are accepted by the customer at checkout, and the order records the versions that were accepted and the versions of the other pages that were in force.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | `terms` and `privacy`: the first version of the shop; six pages with addresses and SEO fields: 2026-11-11; `guarantee` and `accessibility`: 2026-12-24; the version history (states, valid from / until, compare, download, the versions in force on an order): 2026-12-26 |
| **Code** | `src/modules/legal` |
| **Collections** | `legalDocuments`, `legalPages` |
| **Permissions** | `legal.read`, `legal.manage` |
| **Admin panel** | Built for the six pages of 2026-11-11. Not started: `guarantee` and `accessibility` (2026-12-24), where the panel names the types itself ([prompt](../integration/prompts/admin-panel-youtube-withdrawals-legal-pages.md)); the version history with compare and download (2026-12-26, [prompt](../integration/prompts/admin-panel-compliance-2026-12-26.md)) |
| **Retail website** | Built for the six pages of 2026-11-11. The guarantee and the accessibility statement were files of the website until 2026-12-24: reading them from the API is the website's to follow |
| **Tests** | `test/legal-pages.e2e-spec.ts`, `test/checkout-setup.e2e-spec.ts` |

The API contains no legal text. Every word is typed by the admin; a page without a published version does not exist for customers.

## The eight pages

| `type` | Page | Accepted at checkout | Default address (en / de) |
| --- | --- | --- | --- |
| `imprint` | Imprint (Impressum) | no | `imprint` / `impressum` |
| `shipping` | Shipping information (Versandinformationen) | no | `shipping` / `versand` |
| `refund` | Refund policy (Rückerstattungsrichtlinie) | no | `refund-policy` / `rueckerstattung` |
| `terms` | Terms and conditions (AGB) | **yes** | `terms` / `agb` |
| `privacy` | Privacy policy (Datenschutzerklärung) | **yes** | `privacy` / `datenschutz` |
| `withdrawal` | Right of withdrawal (Widerrufsbelehrung) | no | `withdrawal` / `widerruf` |
| `guarantee` | Guarantee (Garantie) | no | `guarantee` / `garantie` |
| `accessibility` | Accessibility statement (Erklärung zur Barrierefreiheit) | no | `accessibility` / `barrierefreiheit` |

The API answers the types in this order (`types`). The default addresses of `terms`, `privacy`, `imprint` and `withdrawal` are the ones the website already uses.

`guarantee` and `accessibility` were added on 2026-12-24, so that these two texts are written in the panel as the others and no longer kept as files of the website. They behave as every informing page: the same versions, drafts and publishing, the same address and search-engine fields, the same public calls, and no part in the consent of the checkout. Nothing is migrated: both start without a version, so the shop is answered `404 LEGAL_DOCUMENT_NOT_FOUND` for them until the admin has written and published the text. Their default addresses are chosen here; if the website serves these pages under other addresses, set those on the page (`PUT …/pages/{type}`).

## How it works

**Versions.** Each type has its own versions, numbered 1, 2, 3 … A version is a `draft` until it is published. A `published` version can never be changed or deleted: a correction is a new version. The version that applies is the published one with the highest number. Earlier published versions stay readable for good, with the date each was published: the version that applied on a given day is the latest one published by then.

**The version history** (since 2026-12-26). Every version has a `state`:

| `state` | Means | `validFrom` | `validUntil` |
| --- | --- | --- | --- |
| `draft` | Not published yet. Can be changed and deleted | `null` | `null` |
| `active` | The published version that applies now. One per type at most | The moment it was published | `null` |
| `archived` | Published once, replaced by a later version. **Never changed, never deleted** | The moment it was published | The moment the next version was published |

- **Publishing a new version archives the one before**: the earlier version gets `validUntil` and `supersededBy` (the id and number of the version that replaced it), and nothing else of it is touched: not its text, not its title, not who published it and when.
- Each version carries: the name of the document (`title`) and its number (`version`), the complete text per language (`content`, `languages`), when it was created (`createdAt`), `validFrom`, `validUntil`, who created it, who changed it last (`modifiedByAdmin`) and who published it, the summary of changes (`note`), and its `state`.
- `status` stays what it was (`draft`, `published`), so nothing that reads it breaks. `state` is worked out from the history of the type each time, so it is right for versions that were published before this existed; `validUntil` is stored at the moment of publication from then on.
- **A draft that a later version overtook cannot be published** (`409 LEGAL_VERSION_SUPERSEDED`): version 3 must not become "active" after version 4 was. Start a new draft from its text instead.
- Any two versions of one type can be compared line by line, and every version can be downloaded as a file with its record at the top.
- **Each order keeps the exact versions**: the two the customer accepted (`consent.documents`: `terms`, `privacy`) and the versions of every other legal page that were in force at that moment (`consent.applicable`: the withdrawal instruction, shipping, refunds and the rest). These point to versions that can never change, so what a customer was shown on the day of the purchase can always be read again.

**Two languages.** Every version has a title (`en` required, `de` optional) and a text (`en` and `de`, each optional). A version can be published with the text in **one** language; the shop then shows that text to readers of the other language and says which language it is (`contentLanguage`).

**The text.** Plain text or Markdown, up to 300,000 characters per language. The API stores and answers it exactly as typed and never interprets it. Whoever shows it renders Markdown and **must not render HTML it contains**.

**The page.** Each type has one page in the shop: an address per language (`slug`) and a title and description for search engines (`seo`). These belong to the page, not to a version. Changing them applies at once, to whatever version is shown, and does **not** create a version. A new version keeps them.

**Checkout.** Only `terms` and `privacy` are accepted at checkout. Their versions are sent with the order and recorded on it, and no order can be placed until both are published. The other four pages inform: nobody is asked to accept them, publishing or changing them never interrupts a checkout, and a missing one never blocks an order.

## Admin API

<!-- docs:routes /v1/admin/legal-documents -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/legal-documents` | Admin: `legal.read` | All versions, newest first, without the texts |
| GET | `/v1/admin/legal-documents/pages` | Admin: `legal.read` | The legal pages, each with what is published and drafted |
| PUT | `/v1/admin/legal-documents/pages/{type}` | Admin: `legal.manage` | Set the address and the search-engine texts of a legal page |
| GET | `/v1/admin/legal-documents/compare` | Admin: `legal.read` | Compare two versions of one legal text |
| GET | `/v1/admin/legal-documents/{id}` | Admin: `legal.read` | One version with its text |
| GET | `/v1/admin/legal-documents/{id}/download` | Admin: `legal.read` | Download one version as a file |
| POST | `/v1/admin/legal-documents` | Admin: `legal.manage` | Create a new version as a draft |
| PATCH | `/v1/admin/legal-documents/{id}` | Admin: `legal.manage` | Change a draft |
| POST | `/v1/admin/legal-documents/{id}/publish` | Admin: `legal.manage` | Publish a version |
| DELETE | `/v1/admin/legal-documents/{id}` | Admin: `legal.manage` | Delete a draft |

<!-- docs:end -->

All calls use the admin session. Reading needs `legal.read`, writing `legal.manage` (both exist already).

| Call | Permission | What it does |
| --- | --- | --- |
| `GET /v1/admin/legal-documents/pages` | `legal.read` | The overview: the eight pages |
| `PUT /v1/admin/legal-documents/pages/{type}` | `legal.manage` | Address and search-engine texts of one page |
| `GET /v1/admin/legal-documents` | `legal.read` | Every version without its text: the history |
| `GET /v1/admin/legal-documents/{id}` | `legal.read` | One version with its text |
| `POST /v1/admin/legal-documents` | `legal.manage` | A new version, as a draft |
| `PATCH /v1/admin/legal-documents/{id}` | `legal.manage` | Change a draft |
| `POST /v1/admin/legal-documents/{id}/publish` | `legal.manage` | Publish a draft |
| `DELETE /v1/admin/legal-documents/{id}` | `legal.manage` | Delete a draft |

### The document object (one version)

```json
{
  "id": "66f1a2b3c4d5e6f7a8b9c0b4",
  "type": "imprint",
  "version": 2,
  "status": "published",
  "title": { "en": "Imprint", "de": "Impressum" },
  "content": { "en": "…markdown…", "de": "…markdown…" },
  "note": "New address",
  "publishedAt": "2026-11-11T10:05:00.000Z",
  "publishedByAdmin": { "id": "66f1…", "name": "Asha Patel" },
  "createdByAdmin": { "id": "66f1…", "name": "Asha Patel" },
  "createdAt": "2026-11-11T10:00:00.000Z",
  "updatedAt": "2026-11-11T10:05:00.000Z"
}
```

- `content` is only in the answers for one version; the lists leave it out.
- `note` is internal: the summary of changes against the version before. `null` when there is none.
- Since 2026-12-26 every document also has `state` (`draft`, `active`, `archived`), `validFrom`, `validUntil`, `supersededBy` (`{ id, version } | null`), `modifiedByAdmin` (`{ id, name } | null`: who changed it last before it was published) and, where `content` is answered, `languages` (the languages the version has a text in, for example `["en", "de"]`).
- A page object (`GET …/pages`) also has `archivedVersions`: how many versions of the type are archived.
- `publishedAt` and `publishedByAdmin` are `null` on a draft. `publishedByAdmin` and `createdByAdmin` are `{ id, name }`, or `null` when the admin no longer exists.
- In lists every document also has `isCurrent`: true for the published version that applies now.

### The page object (one per type)

```json
{
  "type": "shipping",
  "requiresConsent": false,
  "slug": { "en": "shipping", "de": "versandinformationen" },
  "defaultSlug": { "en": "shipping", "de": "versand" },
  "seo": {
    "title": { "en": "Shipping | Radhe Foods", "de": "Versand | Radhe Foods" },
    "description": { "de": "So liefern wir." }
  },
  "current": {
    "id": "…",
    "type": "shipping",
    "version": 3,
    "status": "published",
    "…": ""
  },
  "draft": null,
  "versions": 4,
  "updatedAt": "2026-11-11T10:00:00.000Z"
}
```

| Field | Meaning |
| --- | --- |
| `requiresConsent` | True for `terms` and `privacy`. |
| `slug` | The address that applies now, in both languages: what the admin set, else the default. |
| `defaultSlug` | The address the page has when the admin sets none. |
| `seo.title` | `{ en?, de? }` or `null`. Without it the shop uses the title of the text. |
| `seo.description` | `{ en?, de? }` or `null`. |
| `current` | The published version that applies now, without `content`. `null`: nothing is published. |
| `draft` | The newest draft, without `content`. `null`: there is no draft. |
| `versions` | How many versions the type has, drafts included. |
| `updatedAt` | When the page (address, search-engine texts) was last changed. `null`: never. |

### `GET /v1/admin/legal-documents/pages`

Answers `{ "items": [ page × 8 ], "requiredTypes": ["terms", "privacy"] }`, always eight entries in the order of the table at the top, also for a type nobody has written yet (`current: null`, `draft: null`, `versions: 0`).

### `PUT /v1/admin/legal-documents/pages/{type}`

Sets the page **as a whole**. What is left out or `null` goes back to the default, so send everything the page should keep.

```json
{
  "slug": { "en": "shipping", "de": "versandinformationen" },
  "seo": {
    "title": { "en": "Shipping | Radhe Foods", "de": "Versand | Radhe Foods" },
    "description": { "en": "How we deliver.", "de": "So liefern wir." }
  }
}
```

| Field | Validation |
| --- | --- |
| `slug.en`, `slug.de` | Optional. Lower-case letters, digits and single hyphens (`^[a-z0-9]+(-[a-z0-9]+)*$`), at most 120 characters. A language left out has the default. |
| `seo.title.en`, `.de` | Optional, at most 300 characters each. |
| `seo.description.en`, `.de` | Optional, at most 300 characters each. |

Answers `{ "page": { … } }`.

Errors: `400 VALIDATION_FAILED` (a field breaks a rule, or the body has an unknown field), `400 BAD_REQUEST` (`type` is not one of the eight), `409 LEGAL_SLUG_TAKEN` when an address is the type or the address of **another** legal page, in either language; `details: { "slug": "agb", "type": "terms" }` names the page that has it.

An address change takes effect at once: the old address stops working, the type (`/v1/store/legal/shipping`) always works.

### `GET /v1/admin/legal-documents`

Query: `type` (one of the eight, optional), `status` (`draft` or `published`, optional), `state` (`draft`, `active` or `archived`, optional).

```json
{
  "items": [
    {
      "id": "…",
      "type": "imprint",
      "version": 2,
      "status": "published",
      "isCurrent": true,
      "…": ""
    },
    {
      "id": "…",
      "type": "imprint",
      "version": 1,
      "status": "published",
      "isCurrent": false,
      "…": ""
    }
  ],
  "types": ["imprint", "shipping", "refund", "terms", "privacy", "withdrawal", "guarantee", "accessibility"],
  "requiredTypes": ["terms", "privacy"]
}
```

Sorted by type, then newest version first. Never contains `content`. Filters: `type`, `status`, `state`. The answer also carries `types`, the names of the eight types.

### `GET /v1/admin/legal-documents/compare?from={id}&to={id}`

Two versions of the same type; `from` is read as the earlier one.

```json
{
  "type": "terms",
  "changed": true,
  "from": { "id": "…", "version": 1, "state": "archived", "validFrom": "…", "validUntil": "…", "…": "" },
  "to": { "id": "…", "version": 2, "state": "active", "validFrom": "…", "validUntil": null, "…": "" },
  "title": {
    "en": { "from": "Terms", "to": "Terms and Conditions", "changed": true },
    "de": { "from": "AGB", "to": "AGB", "changed": false }
  },
  "content": {
    "en": {
      "changed": true,
      "added": 2,
      "removed": 1,
      "unchanged": 40,
      "lines": [
        { "op": "equal", "text": "## 1. Scope", "fromLine": 1, "toLine": 1 },
        { "op": "removed", "text": "Delivery within 5 days.", "fromLine": 2, "toLine": null },
        { "op": "added", "text": "Delivery within 3 days.", "fromLine": null, "toLine": 2 }
      ]
    },
    "de": { "changed": false, "added": 0, "removed": 0, "unchanged": 38, "lines": [] }
  }
}
```

- `from` and `to` are the two documents without their texts. `lines` holds every line of both texts in reading order, each marked `equal`, `removed` (only in `from`) or `added` (only in `to`).
- Spaces at the end of a line and the kind of line ending are no change.
- `400 LEGAL_COMPARE_MISMATCH` for versions of two different types; `404 LEGAL_DOCUMENT_NOT_FOUND`.

### `GET /v1/admin/legal-documents/{id}/download?locale=`

A Markdown file for the records, `Content-Disposition: attachment`, named `<type>-v<version>-<language>.md` (`terms-v2-de.md`; `terms-v2-en-de.md` without `locale`). It begins with a comment block: Document, Version, Status, Language, Created, Valid from, Valid until, Replaced by, Modified by, Published by, Summary of changes, Record (the id). Below it is the text exactly as it was stored. Works for every version: draft, active and archived. `404 LEGAL_DOCUMENT_NOT_FOUND` when the version has no text in the language asked for.

### `POST /v1/admin/legal-documents`

```json
{
  "type": "imprint",
  "title": { "en": "Imprint", "de": "Impressum" },
  "content": { "en": "…", "de": "…" },
  "note": "What changed"
}
```

| Field | Required | Validation |
| --- | --- | --- |
| `type` | yes | One of the eight types. |
| `title` | yes | `en` 1 to 160 characters; `de` optional, at most 160. |
| `content` | yes | An object. `en`, `de` optional, at most 300,000 characters each. May be `{}`. |
| `note` | no | At most 1,000 characters. |

Answers `201` with `{ "document": { … } }`, `status: "draft"`, and the next version number of its type. Texts are trimmed; an empty string counts as not sent.

### `GET /v1/admin/legal-documents/{id}`

`{ "document": { …with content… } }` for any version: a draft, the current one, an earlier one. `404 LEGAL_DOCUMENT_NOT_FOUND`.

### `PATCH /v1/admin/legal-documents/{id}`

Drafts only. `{ "title"?, "content"?, "note"?: string | null }`. `title` and `content` each replace the whole object (send both languages); `note: null` removes the note. `409 LEGAL_DOCUMENT_PUBLISHED` for a published version.

### `POST /v1/admin/legal-documents/{id}/publish`

No body. Answers the document with `status: "published"`, `state: "active"`, `publishedAt` and `publishedByAdmin`. The version that applied until now becomes `archived` with `validUntil` = this moment. Publishing a published version again changes nothing and answers it as it is. `400 VALIDATION_FAILED` when the version has no text in either language. `409 LEGAL_VERSION_SUPERSEDED` (`details: { current, version }`) for a draft whose number is lower than the published version of its type.

### `DELETE /v1/admin/legal-documents/{id}`

Drafts only: `204`. `409 LEGAL_DOCUMENT_PUBLISHED` for a published version. A deleted draft's number is not used again.

## Workflows

1. **The overview.** `GET …/pages`. One card per entry of the answer (eight). Each shows the published version (number, date, by whom), whether a draft exists, and the address.
2. **Write the first version.** `POST` with the type → a draft. Edit with `PATCH`.
3. **Preview.** `GET …/{id}` and render `content` as Markdown in the language chosen, without rendering HTML. The panel's editor already has this preview.
4. **Publish.** `POST …/{id}/publish`, after a confirmation that says a published version cannot be changed. From this moment the shop shows it.
5. **Change a published text.** Read the current version with `GET …/{id}`, create a new draft with its title and text (`POST`), edit, publish. The old version stays in the history.
6. **Bring an earlier version back.** The same, starting from the earlier version: it becomes a new version with a new number. Nothing is ever "unpublished".
7. **History.** `GET /v1/admin/legal-documents?type=imprint`: every version with its state (Draft, Active, Archived), created, valid from, valid until, who changed and who published it, and the summary of changes. Open any of them with `GET …/{id}` (read only for a published one), **compare** two with `GET …/compare` (removed lines red, added lines green, per language), **download** one with `GET …/{id}/download`. The form of a draft has a field "Summary of changes" (`note`), asked for before publishing.
8. **Address and search engines.** `PUT …/pages/{type}` with the whole page. No version is created.

## Public API (the website)

<!-- docs:routes /v1/store/legal -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/legal` | Public | The legal texts that apply now, without the texts themselves |
| GET | `/v1/store/legal/{key}` | Public | One legal text, in its current version or an earlier one |

<!-- docs:end -->

No authentication. `locale` (`en` or `de`) as a query parameter, else `Accept-Language`, else `en`.

### `GET /v1/store/legal`

Every page that has a published version, in the version that applies, without the texts.

```json
{
  "items": [
    {
      "type": "imprint",
      "version": 2,
      "title": "Impressum",
      "publishedAt": "2026-11-11T10:05:00.000Z",
      "slug": "impressum",
      "slugs": { "en": "imprint", "de": "impressum" },
      "requiresConsent": false
    }
  ]
}
```

A type that is not published is not in the list.

### `GET /v1/store/legal/{key}`

`key` is the type (`terms`) or the address of the page in either language (`agb`).

```json
{
  "document": {
    "type": "imprint",
    "version": 2,
    "title": "Impressum",
    "publishedAt": "2026-11-11T10:05:00.000Z",
    "slug": "impressum",
    "slugs": { "en": "imprint", "de": "impressum" },
    "requiresConsent": false,
    "content": "…markdown or plain text…",
    "contentLanguage": "de",
    "seo": { "title": "Impressum", "description": null }
  }
}
```

- `content` is in the language asked for when there is one, else in the other; `contentLanguage` says which.
- `seo.title` is never empty (the admin's, else the title of the text); `seo.description` may be `null`.
- `404 LEGAL_DOCUMENT_NOT_FOUND` when the page has no published version or `key` names no page. (An unknown type answered `400` before.)
- Since 2026-12-26 the document also has `isCurrent`, `validFrom` and `validUntil`.
- **`?version=N`** answers an earlier **published** version of the page instead of the current one (`isCurrent: false`, `validUntil` set): the link from an order to "the terms you accepted". A draft, or a number that does not exist, answers `404 LEGAL_DOCUMENT_NOT_FOUND`.

Drafts are for admins only.

## Checkout

`POST /v1/store/checkout` and the guest checkout take `consent.versions` with `terms` and `privacy` only; the versions of the other pages are not sent: the API records by itself which were in force (`consent.applicable`). The customer's order answers `acceptedTerms.applicable[{ type, version }]`, the admin's `consent.applicable[{ type, version, documentId }]`; with `GET /v1/store/legal/{type}?version=N` the website shows each text as it was. any other key is refused (`400 VALIDATION_FAILED`). `409 LEGAL_DOCUMENTS_MISSING` names `terms` or `privacy` when one is not published; `409 LEGAL_VERSION_CHANGED` comes only when one of those two was republished. The order keeps `consent.documents` with the type, version and id of the two texts accepted.

## Errors

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_FAILED` | A field breaks a rule; publishing a version without any text. |
| 400 | `BAD_REQUEST` | `pages/{type}` with a type that does not exist. |
| 401 | `UNAUTHENTICATED` | No admin session. |
| 403 | `FORBIDDEN` | The permission is missing. |
| 404 | `LEGAL_DOCUMENT_NOT_FOUND` | No such version; in the shop, no published version or no such page. |
| 409 | `LEGAL_DOCUMENT_PUBLISHED` | Changing or deleting a published version. |
| 409 | `LEGAL_VERSION_SUPERSEDED` | Publishing a draft that a later published version overtook. |
| 400 | `LEGAL_COMPARE_MISMATCH` | Comparing versions of two different legal texts. |
| 409 | `LEGAL_SLUG_TAKEN` | The address belongs to another legal page. |
| 409 | `LEGAL_DOCUMENTS_MISSING` | Checkout while `terms` or `privacy` is not published. |
| 409 | `LEGAL_VERSION_CHANGED` | Checkout with an old version of `terms` or `privacy`. |

## Data

- `legalDocuments`: one record per version of a type: `type`, `version` (per type, from a counter), translated title and content, `status`, `publishedAt`, who created, changed and published it, and since 2026-12-26 `validUntil` and `supersededBy`, written once when the next version is published. Unique per `(type, version)`. No migration: the state and the dates of older versions are worked out from the history.
- `legalPages`: at most one small record per type, created when the admin first changes an address or a search-engine text. Until then the page has the default address of the table above.
- `orders.consent.documents[]`: the type, version and id of every text the customer accepted, next to the time, the IP address and the browser.
- `orders.consent.applicable[]`: the type, version and id of every other legal page that was published at that moment. Orders of before 2026-12-26 have none; which version applied on their day can still be read from the history (`validFrom`, `validUntil`).
- **The accessibility statement** follows this system like every page: type `accessibility`, written as a draft, published, versioned. A text prepared on 2026-12-26 from an audit of the shop is in [`docs/integration/legal-texts/`](../integration/legal-texts/accessibility-statement.de.md) (German, the binding one) and [English](../integration/legal-texts/accessibility-statement.en.md), saved in the shop as a draft on 2026-12-27 on the owner's request, to be reviewed and published by the owner ([accessibility](accessibility.md)). The footer of the website links the page already.

## Not part of this

- The cookie page of the website is not one of the eight and stays where it is.
- A version cannot be scheduled for a future date, and cannot be withdrawn once published; publish a new version instead.
- The order does not record which version of the six informing pages applied when it was placed. It follows from the history: the latest version published before the order.

## Code map

<!-- docs:files src/modules/legal -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/legal/legal-diff.spec.ts` | Unit tests | 6 tests |
| `src/modules/legal/legal-diff.ts` | Rules and helpers | What changed between two versions of a legal text, line by line. |
| `src/modules/legal/legal-document.schema.ts` | Schema | One version of a legal text. |
| `src/modules/legal/legal-download.ts` | Rules and helpers | One version of a legal text as a file for the records. |
| `src/modules/legal/legal-page.schema.ts` | Schema | Every legal text has one page in the shop. |
| `src/modules/legal/legal.controller.ts` | Controller | 12 routes under `/v1/admin/legal-documents`, `/v1/store/legal`. |
| `src/modules/legal/legal.module.ts` | Module | The legal texts in their versions, the pages the shop shows them on, and what customers accept at checkout. |
| `src/modules/legal/legal.service.ts` | Service | What the admin sets for the page of a legal text. |
| `src/modules/legal/dto/legal.dto.ts` | Requests | The text itself, as plain text or Markdown. |

<!-- docs:end -->
