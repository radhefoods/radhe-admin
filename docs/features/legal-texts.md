# Legal texts

**Status:** Implemented
**API reference:** section 6 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/legal-pages.md`](../reference/backend/legal-pages.md)

The eight legal pages of the shop, each written in versions: imprint, shipping information, refund policy, terms and conditions, privacy policy, right of withdrawal, and since 2026-12-24 the guarantee and the accessibility statement. A version is a draft until it is published and can never change afterwards; a correction is a new version. Customers accept the terms and the privacy policy at checkout, so both must be published before anyone can order. The other six inform.

Since 2026-12-26 every version has a `state` in the history of its text: **Draft**, **Active** (the published version that applies now, one per type at most) or **Archived** (published once and replaced: never changed, never deleted). Publishing a version archives the one before. The panel shows the history, opens every version read-only, compares two versions with the API's comparison, downloads a version as a file, and shows on an order which versions it refers to (brief: `docs/integration/prompts/admin-panel-compliance-2026-12-26.md` in `radhe-api`).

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
- **Versions**: how many versions the type has and how many of them are archived (`versions`, `archivedVersions`);
- the **history** as a table, newest first: version and title, the state badge, created (when, by whom), valid from (with who published), valid until ("Still in force" for the active version; for an archived one the moment the next version was published and "replaced by version N"), modified by (`modifiedByAdmin`), the summary of changes (`note`), and the buttons of the row.

A row offers **Compare with version N** (the version before it; the first version of a type says that there is nothing to compare with) and a **download** button per language. The filter **State** above the sections (Draft, Active, Archived; `?state=` in the address) asks the API for the versions in that state; a section without such a version says so. What a page says about itself, what a new version starts from and what a version is compared with never follow the filter.

While a type of `requiredTypes` has no published version, a red notice says "Checkout is refused", with a button to open its draft or to start one.

### Start a version

"New version" opens `NewVersionDialog`: the next number, the version its text starts from (always the latest of the type, draft or published), and the optional summary of changes (`note`). When the latest version is still a draft the dialog points to it first. Creating reads the latest version, sends its title and text as a new draft and opens the editor. The first version of a type starts empty with a default English title.

### Write a draft

The editor (`DraftEditor`) has the title in both languages, the field **Summary of changes** (`note`), and three tabs:

- **Write**: the text in English and German as Markdown, in a monospaced field;
- **Preview**: both languages rendered next to each other (`MarkdownText`: GitHub-flavoured Markdown, raw HTML dropped);
- **Changes since version N**: `LegalCompare` against any other version of the type, per language, as one text with the changes marked or side by side, following what is typed. This one is worked out in the browser, because the API compares saved versions only.

"Save the draft" sends only what changed. A language whose text is emptied is left out; an emptied note is sent as `null`. Unsaved changes ask before the page is left. "Delete the draft" asks first and returns to the overview.

### Publish

"Publish" is blocked while changes are unsaved or no language has text. The confirmation names the type, the version, the active version it replaces and the languages, says "The current version N will be archived and stays unchanged." when there is one, and that a published version can never change. It asks for the **summary of changes** with what the draft has; a summary changed there is saved to the draft first (`PATCH` with `note`), then the version is published. After publishing the page shows the version as read-only. If another admin published the version while it was open with typed changes, the editor says so and nothing can be saved.

**A draft that a later version overtook** cannot be published (`409 LEGAL_VERSION_SUPERSEDED`): version 3 must not become active after version 4 was. The editor knows it from the history, shows "A newer version is already published" and blocks "Publish"; the same notice appears when the API refuses the publication because a version was published while the confirmation was open. Its button **Create a new draft from this text** sends the saved title, text and summary of this draft as a new version (`POST`) and opens it. The overtaken draft stays until it is deleted.

### Read a version

Every version opens read-only, whatever its state; a draft opens as the editor for whoever may manage legal texts. An active or an archived version has no way to be edited or deleted. The page shows the state badge, the titles, created and by whom, valid from, valid until ("Still in force", or the moment it ended with a link to the version that replaced it), modified by, published by, the languages it has a text in (`languages`), a **download** button per language, and the summary of changes; then the tabs **Text** and **Changes**. "New version" starts the next draft from here.

### Compare two versions

`VersionChanges` (`version-changes.tsx`) shows what `GET …/compare?from=&to=` answers; the panel works nothing out. The earlier version is always sent as `from`. It names both versions with their state and dates, says when nothing changed, and per language (a switch that says "changed" or "no change") shows the title of both versions and the text line by line as a table with header cells: a removed line is red with "−" and the word "Removed", an added line green with "+" and "Added", an unchanged line plain, each with its line number in the version that has it. The counts of added, removed and unchanged lines stand above the table. Long unchanged passages are folded to "Show N unchanged lines"; three lines next to a change always stay. A language that one of the two versions has no text in is said in a notice.

It is used in two places: the tab **Changes** of a read-only version, with a list to choose the other version (the version before it first), and the dialog a row of the history opens.

### Download a version

`GET …/{id}/download?locale=` answers a Markdown file with the record of the version in a comment at its top; the panel saves it under the name the API gives it (`terms-v2-de.md`). On the page of a version the buttons are the languages the version is written in. In the history both languages are offered, because the list does not say which a version has: asking for a language without a text answers `404`, and the panel says "… has no German text".

### The legal texts of an order

The card **Legal texts of this order** on the [order page](orders.md) shows `consent`: the versions the customer accepted at checkout (`documents`: terms, privacy policy) with the time, and the versions of the other legal pages that were in force at that moment (`applicable`), each as "Type, version N" leading to that version for a role with `legal.read`. An order of before 2026-12-26 has no `applicable`: the card says that none is recorded and that the history shows which version was valid on that day.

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

The API numbers the versions, decides which is active and which are archived (`state`, `validFrom`, `validUntil`, `supersededBy`), which types are required, and refuses a change to a published version. The comparison of two saved versions is the API's (`GET …/compare`): line endings and spaces at the end of a line are no change. Only the comparison that follows the typing in the editor of a draft is made in the browser (`diff.ts`, the `diff` package): lines find the passages, words show the change inside a rewritten passage.

| `state` | Badge | Valid from | Valid until |
| ------- | ----- | ---------- | ----------- |
| `draft` | Draft | "Not published" | — |
| `active` | Active | `validFrom` | "Still in force" |
| `archived` | Archived | `validFrom` | `validUntil`, "replaced by version N" (`supersededBy`) |

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/legal-documents/pages` | The eight pages, `requiredTypes` | `api.legal.pages` |
| `GET /v1/admin/legal-documents` | Every version without its text: the history. With `state` for the filter | `api.legal.list` |
| `GET /v1/admin/legal-documents/compare?from=&to=` | Two versions of one type, line by line and per language | `api.legal.compare` |
| `GET …/{id}/download?locale=` | One version in one language as a Markdown file | `api.legal.download` |
| `GET /v1/admin/legal-documents/{id}` | One version with its text; the other side of a comparison; the source of a new version | `api.legal.get` |
| `POST /v1/admin/legal-documents` | A new draft | `api.legal.create` |
| `PATCH /v1/admin/legal-documents/{id}` | Save a draft | `api.legal.update` |
| `POST …/{id}/publish` | Publish | `api.legal.publish` |
| `DELETE …/{id}` | Delete a draft | `api.legal.remove` |
| `PUT /v1/admin/legal-documents/pages/{type}` | Address and search-engine texts | `api.legal.setPage` |

Query keys: `queryKeys.legal.pages()`, `.list(state)`, `.lists` (every list), `.detail(id)`, `.compare(from, to)`. Create, save and publish invalidate `queryKeys.legal.all`; a delete invalidates the lists and the pages only (the open draft must not be asked for again); the page settings invalidate the pages. Errors: `LEGAL_SLUG_TAKEN` is shown at the address field of the language concerned and names the page that has the address; `VALIDATION_FAILED` on publish is explained as the missing text; `LEGAL_VERSION_SUPERSEDED` on publish shows the notice with "Create a new draft from this text"; `LEGAL_DOCUMENT_NOT_FOUND` shows "This legal text does not exist", and on a download that the version has no text in that language; `LEGAL_COMPARE_MISMATCH` and `LEGAL_DOCUMENT_PUBLISHED` have their sentences in `src/lib/api/error-text.ts`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/legal/legal-view.tsx` | The overview: `TypeSection`, `PageLink`, the checkout warning |
| `src/features/legal/legal-document-view.tsx` | `DraftEditor`, `ReadOnlyDocument`, `draftSchema`, `toDraftPatch` |
| `src/features/legal/new-version-dialog.tsx` | Starting a version |
| `src/features/legal/page-settings-dialog.tsx` | Address and search-engine texts |
| `src/features/legal/version-changes.tsx` | `VersionChanges`, `VersionCompare`, `CompareDialog`: the comparison the API answers |
| `src/features/legal/legal-compare.tsx`, `diff.ts` | The comparison in the editor of a draft, following what is typed |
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
- The history rows do not name the **languages** of a version: `GET /legal-documents` answers no `languages` (only one version with its text and the comparison do). The page of a version shows them; the rows offer both downloads.
- The panel shows no list of which orders refer to a version; an order shows its versions.
- The accessibility statement of the shop is a draft (version 1, 27 Dec 2026) for the owner to review and publish. The panel treats it as every draft.
- The preview is the panel's renderer, not the shop's page. The links assume the website's paths `/en/legal/` and `/de/rechtliches/`; if the website changes them, `LEGAL_SECTION` must follow.
- The cookie page of the website is not one of the eight and is not managed here.
- The guarantee and the accessibility statement met only the mock API. The website kept both as files until 2026-12-24; whether it reads them from the API is the website's to follow, so a text published here may not show there yet.
- No browser test of its own; the overview is part of `e2e/accessibility.spec.ts` and `e2e/phone.spec.ts`.
