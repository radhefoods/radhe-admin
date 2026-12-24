# Legal texts

**Status:** Implemented
**API reference:** section 6 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/legal-pages.md`](../reference/backend/legal-pages.md)

The eight legal pages of the shop, each written in versions: imprint, shipping information, refund policy, terms and conditions, privacy policy, right of withdrawal, and since 2026-12-24 the guarantee and the accessibility statement. A version is a draft until it is published and can never change afterwards; a correction is a new version. Customers accept the terms and the privacy policy at checkout, so both must be published before anyone can order. The other six inform.

| `type` | Name in the panel (`LEGAL_TYPE`) | Accepted at checkout | Default address (en / de) |
| ------ | -------------------------------- | -------------------- | ------------------------- |
| `imprint` | Imprint | no | `imprint` / `impressum` |
| `shipping` | Shipping information | no | `shipping` / `versand` |
| `refund` | Refund policy | no | `refund-policy` / `rueckerstattung` |
| `terms` | Terms and conditions | yes | `terms` / `agb` |
| `privacy` | Privacy policy | yes | `privacy` / `datenschutz` |
| `withdrawal` | Right of withdrawal | no | `withdrawal` / `widerruf` |
| `guarantee` | Guarantee | no | `guarantee` / `garantie` |
| `accessibility` | Accessibility statement | no | `accessibility` / `barrierefreiheit` |

The guarantee and the accessibility statement (brief: `docs/integration/prompts/admin-panel-youtube-withdrawals-legal-pages.md` in `radhe-api`) behave as every page that informs: versions, drafts, publishing, the address and the search-engine fields. Both start without a version (`current: null`, `draft: null`, `versions: 0`); the API holds no text for them, the admin writes it. The panel draws its cards from what `GET /legal-documents/pages` answers, so the two needed only their names: the type (`LegalType`), `LEGAL_TYPES` and `LEGAL_TYPE` in `legal.ts`. The copy of the backend document in this repository is older and names six.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/settings/legal` | `src/app/(panel)/settings/legal/page.tsx` | `LegalView` | The eight pages, each with what is published and drafted, its links and its versions |
| `/settings/legal/[id]` | `src/app/(panel)/settings/legal/[id]/page.tsx` | `LegalDocumentView` | One version: the editor of a draft, or the published text |

Navigation: "Legal texts" in the Settings group. It is not a tab of the [shop settings](shop-settings.md).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `legal.read` | Both pages and their queries |
| `legal.manage` | "New version", "Page settings", editing, publishing and deleting a draft |

Without `legal.read` the pages show the permission notice and ask nothing. With `legal.read` only: "New version" and "Page settings" stay visible and disabled with a hint, and a draft opens as read-only text instead of the editor. The buttons in the checkout warning are shown only with `legal.manage`. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### The overview

One section per type, in the order the API answers them. Each shows:

- the badge "Accepted at checkout" for the types with `requiresConsent`;
- **Published**: the current version with its date and who published it, or "Not published";
- **Draft**: a link to the newest draft, or "No draft";
- **Search engines**: whether the page has a title or description of its own;
- the **English link** and the **German link** of the page in the shop, clickable once a version is published;
- the versions as a table: version and title, status with "Current", published (when, by whom), created, note, last change.

While a type of `requiredTypes` has no published version, a red notice says "Checkout is refused", with a button to open its draft or to start one.

### Start a version

"New version" opens `NewVersionDialog`: the next number, the version its text starts from (always the latest of the type, draft or published), and an optional note for the team. When the latest version is still a draft the dialog points to it first. Creating reads the latest version, sends its title and text as a new draft and opens the editor. The first version of a type starts empty with a default English title.

### Write a draft

The editor (`DraftEditor`) has the title in both languages, the note, and three tabs:

- **Write**: the text in English and German as Markdown, in a monospaced field;
- **Preview**: both languages rendered next to each other (`MarkdownText`: GitHub-flavoured Markdown, raw HTML dropped);
- **Changes since version N**: `LegalCompare` against any other version of the type, per language, as one text with the changes marked or side by side, following what is typed.

"Save the draft" sends only what changed. A language whose text is emptied is left out; an emptied note is sent as `null`. Unsaved changes ask before the page is left. "Delete the draft" asks first and returns to the overview.

### Publish

"Publish" is blocked while changes are unsaved or no language has text. The confirmation names the type, the version, the version it replaces and the languages, and says that a published version can never change. After publishing the page shows the version as read-only. If another admin published the version while it was open with typed changes, the editor says so and nothing can be saved.

### Read a published version

The facts of the version (titles, dates, who created and published it, the note), then the tabs **Text** and **Changes**. "New version" starts the next draft from here.

### Page settings

"Page settings" opens `PageSettingsDialog` for a type: the address (slug) per language, the title and the description for search engines per language, and the two resulting links as they are typed. An empty field means the default (the default address is the placeholder). "Back to the defaults" empties all six fields. Saving replaces the page as a whole, applies at once and creates no version; the dialog warns that links to an old address stop working.

### Links to the shop

`legalPageUrl` builds `<NEXT_PUBLIC_SHOP_URL>/en/legal/<slug>` and `<NEXT_PUBLIC_SHOP_URL>/de/rechtliches/<slug>` (`LEGAL_SECTION` in `legal.ts`). The two path words are fixed in the panel and follow the routing of the website; the slug is the API's.

## Rules and calculations

| Field | Rule |
| ----- | ---- |
| Title | English required, 160 characters per language (`TITLE_MAX`) |
| Text | 300,000 characters per language (`CONTENT_MAX`); one language is enough to publish, and the panel says that readers of the other language will see that text |
| Note | 1,000 characters (`NOTE_MAX`) |
| Address | Lower-case letters, digits and single hyphens, 120 characters (`PAGE_RULES`) |
| SEO title, SEO description | 300 characters each |

The API numbers the versions, decides which is current and which types are required, and refuses a change to a published version. The comparison is made in the browser (`diff.ts`, the `diff` package): lines find the passages, words show the change inside a rewritten passage; line endings never count as a change.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/legal-documents/pages` | The eight pages, `requiredTypes` | `api.legal.pages` |
| `GET /v1/admin/legal-documents` | Every version without its text | `api.legal.list` |
| `GET /v1/admin/legal-documents/{id}` | One version with its text; the other side of a comparison; the source of a new version | `api.legal.get` |
| `POST /v1/admin/legal-documents` | A new draft | `api.legal.create` |
| `PATCH /v1/admin/legal-documents/{id}` | Save a draft | `api.legal.update` |
| `POST …/{id}/publish` | Publish | `api.legal.publish` |
| `DELETE …/{id}` | Delete a draft | `api.legal.remove` |
| `PUT /v1/admin/legal-documents/pages/{type}` | Address and search-engine texts | `api.legal.setPage` |

Query keys: `queryKeys.legal.pages()`, `.list()`, `.detail(id)`. Create, save and publish invalidate `queryKeys.legal.all`; a delete invalidates the list and the pages only (the open draft must not be asked for again); the page settings invalidate the pages. Errors: `LEGAL_SLUG_TAKEN` is shown at the address field of the language concerned and names the page that has the address; `VALIDATION_FAILED` on publish is explained as the missing text; `LEGAL_DOCUMENT_NOT_FOUND` shows "This legal text does not exist"; `LEGAL_DOCUMENT_PUBLISHED` has its sentence in `src/lib/api/error-text.ts`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/legal/legal-view.tsx` | The overview: `TypeSection`, `PageLink`, the checkout warning |
| `src/features/legal/legal-document-view.tsx` | `DraftEditor`, `ReadOnlyDocument`, `draftSchema`, `toDraftPatch` |
| `src/features/legal/new-version-dialog.tsx` | Starting a version |
| `src/features/legal/page-settings-dialog.tsx` | Address and search-engine texts |
| `src/features/legal/legal-compare.tsx`, `diff.ts` | The comparison of two versions |
| `src/features/legal/markdown.tsx` | `MarkdownText`, also used by the FAQ and the blog |
| `src/features/legal/segmented.tsx` | `Segmented`, a small switch also used by analytics and the blog |
| `src/features/legal/legal.ts` | Types and their names, limits, `legalPageUrl`, the page schema and its builders |
| `src/features/legal/queries.ts` | Queries and mutations |
| `src/lib/api/endpoints/shop.ts` (`legalApi`), `src/lib/api/types/legal.ts` | Endpoint functions and types |
| `src/features/legal/legal-flows.test.tsx`, `diff.test.ts` | Component and unit tests |
| `mocks/modules/shop.ts` | The mock API |

The decision record is "Six legal pages (11 November 2026)" in [`DECISIONS.md`](../../DECISIONS.md).

## Not built, limits and known gaps

- A new version always starts from the **latest** version of the type. Bringing an earlier version back (workflow 6 of the backend specification) has no button: the admin opens the earlier version, copies its text and pastes it into a new draft.
- A version cannot be scheduled or withdrawn; the API offers neither.
- The panel shows no list of which orders accepted which version.
- The preview is the panel's renderer, not the shop's page. The links assume the website's paths `/en/legal/` and `/de/rechtliches/`; if the website changes them, `LEGAL_SECTION` must follow.
- The cookie page of the website is not one of the eight and is not managed here.
- The guarantee and the accessibility statement met only the mock API. The website kept both as files until 2026-12-24; whether it reads them from the API is the website's to follow, so a text published here may not show there yet.
- No browser test of its own; the overview is part of `e2e/accessibility.spec.ts` and `e2e/phone.spec.ts`.
