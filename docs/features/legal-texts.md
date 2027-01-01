# Legal texts

**Status:** Implemented
**API reference:** section 6 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/legal-pages.md`](../reference/backend/legal-pages.md)

The seven legal pages of the shop, each written in versions: imprint, terms and conditions, privacy policy, right of withdrawal, since 2026-12-24 the statutory liability for defects (type `guarantee`) and the accessibility statement, and since 2026-12-31 the cookie policy. Until 2027-01-01 there were two more, the shipping information (`shipping`) and the refund policy (`refund`): see "The two pages that were removed" below. A version is a draft until it is published and can never change afterwards; a correction is a new version. Customers accept the terms and the privacy policy at checkout, so both must be published before anyone can order. The other five inform.

Since 2026-12-31 the legal texts written for the shop can be published from the panel with one button: see [Prepared legal texts](#prepared-legal-texts).

Since 2026-12-26 every version has a `state` in the history of its text: **Draft**, **Active** (the published version that applies now, one per type at most) or **Archived** (published once and replaced: never changed, never deleted). Publishing a version archives the one before. The panel shows the history, opens every version read-only, compares two versions with the API's comparison, downloads a version as a file, and shows on an order which versions it refers to (brief: `docs/integration/prompts/admin-panel-compliance-2026-12-26.md` in `radhe-api`).

| `type` | Name in the panel (`LEGAL_TYPE`) | Accepted at checkout | Default address (en / de) |
| ------ | -------------------------------- | -------------------- | ------------------------- |
| `imprint` | Imprint | no | `imprint` / `impressum` |
| `terms` | Terms and conditions | yes | `terms` / `agb` |
| `privacy` | Privacy policy | yes | `privacy` / `datenschutz` |
| `withdrawal` | Right of withdrawal | no | `withdrawal` / `widerruf` |
| `guarantee` | Statutory liability for defects | no | `guarantee` / `garantie` |
| `accessibility` | Accessibility statement | no | `accessibility` / `barrierefreiheit` |
| `cookies` | Cookie policy | no | `cookies` / `cookies` |

**The two pages that were removed (2027-01-01).** The owner had the shipping information and the refund policy removed: German law asks for neither as a page of its own, and no text was ever published for either (brief: `docs/integration/prompts/admin-panel-legal-pages-removed-2027-01-01.md` in `radhe-api`). The API has seven types and answers `400` for `shipping` and `refund` wherever a type is named; a version of one of them that was written before stays in its database, is in no answer and answers `404 LEGAL_DOCUMENT_NOT_FOUND` by its id. The panel names neither page any more (`LEGAL_TYPES`, `LEGAL_TYPE`, `LegalType`), calls nothing to clean up, and shows seven cards because the API answers seven. An order of before that day may still name one of them in `consent.applicable`: its page shows "shipping, version 1", by the key, as for every name the panel has no label for (`legalTypeMeta`). The link of such an entry leads to "This legal text does not exist", because the API answers no version of these pages. No such order exists in the shop.

The guarantee and the accessibility statement (brief: `docs/integration/prompts/admin-panel-youtube-withdrawals-legal-pages.md` in `radhe-api`) behave as every page that informs: versions, drafts, publishing, the address and the search-engine fields. Both start without a version (`current: null`, `draft: null`, `versions: 0`); the API holds no text for them, the admin writes it. The panel draws its cards from what `GET /legal-documents/pages` answers, so the two needed only their names: the type (`LegalType`), `LEGAL_TYPES` and `LEGAL_TYPE` in `legal.ts`. The copy of the backend document in this repository is older and names eight.

On 2026-12-31 (brief: `docs/integration/prompts/admin-panel-legal-texts-2026-12-31.md` in `radhe-api`, its two points for this screen):

- **`cookies`**, the cookie policy, is the last type in every list (the ninth when it was added, the seventh since 2027-01-01). It informs, is never accepted at checkout and has one address for both languages. It is the policy, not the banner: the banner is set in the box "Cookie consent" of the [shop settings](shop-settings.md).
- **`guarantee` is named "Statutory liability for defects"** in the panel. The page informs about the customer's statutory rights for defective goods (Gesetzliche Gewährleistung); it is not a guarantee of the shop, which gives none. The key `guarantee` and the address stay the API's.
- A first version starts with `defaultTitle` of `LEGAL_TYPE`: English only for seven types, English and German for `guarantee` ("Statutory liability for defects (legal guarantee)" / "Gesetzliche Gewährleistung (Mängelhaftung)") and `cookies` ("Cookie policy" / "Cookie-Richtlinie").

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/settings/legal` | `src/app/(panel)/settings/legal/page.tsx` | `LegalView` | The block "Prepared legal texts" while something is left to publish; the seven pages, each with what is published and drafted, its links and its versions |
| `/settings/legal/[id]` | `src/app/(panel)/settings/legal/[id]/page.tsx` | `LegalDocumentView` | One version: the editor of a draft, or the published text |

Navigation: "Legal texts" in the Settings group. It is not a tab of the [shop settings](shop-settings.md).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `legal.read` | Both pages and their queries; the block "Prepared legal texts" with its list and "Read" |
| `legal.manage` | "New version", "Page settings", editing, publishing and deleting a draft; "Publish all" of the prepared texts |

Without `legal.read` the pages show the permission notice and ask nothing. With `legal.read` only: "New version" and "Page settings" stay visible and disabled with a hint, and a draft opens as read-only text instead of the editor. The buttons in the checkout warning and "Publish all" of the prepared texts are shown only with `legal.manage`. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Prepared legal texts

The legal texts written for the shop are files of the API: seven pages (`imprint`, `withdrawal`, `guarantee`, `privacy`, `terms`, `accessibility`, `cookies`), each in German and English, with their titles and summaries of changes. Every page the shop has is among them. The block **Prepared legal texts** (`PreparedLegalTexts`, `prepared-texts.tsx`) stands above the filter and the cards of the pages and is loaded with `GET …/prepared` when the screen opens (brief: `docs/integration/prompts/admin-panel-publish-prepared-legal-texts-2026-12-31.md` in `radhe-api`). The panel holds none of these texts and changes none.

- **Nothing left to publish** (`toPublish: 0` and `ready: true`): the block is not shown at all, and there is no empty state.
- **Otherwise** the block shows its heading, one sentence on what publishing does, and the seven pages as a table in the order they are published. A row has the panel's name of the type with the German title under it, a status, and **Read**:

  | `outcome` | `currentVersion` | Status |
  | --------- | ---------------- | ------ |
  | `would_publish` | `null` | New: first version |
  | `would_publish` | N | New version (replaces version N) |
  | `unchanged` | N | Live already (version N), in the muted style |

- **Read** opens a dialog loaded with `GET …/prepared/{type}`: both titles, the summary of changes (`note`), and the text behind a switch German / English (German first), rendered by `MarkdownText` as a version is. Nothing can be edited there. The text is read from the API each time the dialog opens and is not kept after it closes (`gcTime: 0`).
- **Publish all (N)**, with N = `toPublish`, is shown only with `legal.manage`. It opens a confirmation ("Publish N legal texts?") that says that each page gets a new version customers see at once, that customers accept the new terms and privacy policy at checkout from then on, that a published version cannot be changed or deleted, and that the live versions are archived. "Cancel" sends nothing. **Publish now** sends `POST …/prepared/publish` once, without a body, and cannot be pressed twice while the call runs. The call is never made without this confirmation and never by itself.
- **After the answer**: the toast "N legal texts published." (N = `published`), and everything of the screen is read again (`queryKeys.legal.all`): the cards show the new versions as active, the histories show the earlier versions as archived, and the block goes away and stays away. When the answer says that nothing was published (somebody else did it meanwhile), the toast says so instead.
- **Not ready** (`ready: false`): the block shows the warning "The prepared texts cannot be published yet:" with the lines of `problems` as a list, and no button. The sentence that the texts are ready is left out then. The pages can still be read.
- **`409 LEGAL_TEXTS_NOT_READY`** on publishing: the confirmation closes and the block shows the same warning with `error.details.problems`, without the button, until the block is read again. Nothing was published. Any other error stays in the confirmation with the panel's usual error message.
- If `GET …/prepared` fails, a notice with "Try again" stands in place of the block; the cards of the pages are not affected.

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
| `GET /v1/admin/legal-documents/pages` | The seven pages, `requiredTypes` | `api.legal.pages` |
| `GET /v1/admin/legal-documents` | Every version without its text: the history. With `state` for the filter | `api.legal.list` |
| `GET /v1/admin/legal-documents/compare?from=&to=` | Two versions of one type, line by line and per language | `api.legal.compare` |
| `GET …/{id}/download?locale=` | One version in one language as a Markdown file | `api.legal.download` |
| `GET /v1/admin/legal-documents/{id}` | One version with its text; the other side of a comparison; the source of a new version | `api.legal.get` |
| `POST /v1/admin/legal-documents` | A new draft | `api.legal.create` |
| `PATCH /v1/admin/legal-documents/{id}` | Save a draft | `api.legal.update` |
| `POST …/{id}/publish` | Publish | `api.legal.publish` |
| `DELETE …/{id}` | Delete a draft | `api.legal.remove` |
| `PUT /v1/admin/legal-documents/pages/{type}` | Address and search-engine texts | `api.legal.setPage` |
| `GET /v1/admin/legal-documents/prepared` | What publishing the prepared texts would do: `ready`, `problems`, `toPublish`, the seven `pages` | `api.legal.prepared` |
| `GET /v1/admin/legal-documents/prepared/{type}` | One prepared page with its texts, to read | `api.legal.preparedText` |
| `POST /v1/admin/legal-documents/prepared/publish` | Publish every prepared page that is not live already; no body | `api.legal.publishPrepared` |

Query keys: `queryKeys.legal.pages()`, `.list(state)`, `.lists` (every list), `.detail(id)`, `.compare(from, to)`, `.prepared()`, `.preparedText(type)`. Create, save, publish and publishing the prepared texts invalidate `queryKeys.legal.all`, so the block of the prepared texts also follows a version published by hand; a delete invalidates the lists and the pages only (the open draft must not be asked for again); the page settings invalidate the pages. Errors: `LEGAL_SLUG_TAKEN` is shown at the address field of the language concerned and names the page that has the address; `VALIDATION_FAILED` on publish is explained as the missing text; `LEGAL_VERSION_SUPERSEDED` on publish shows the notice with "Create a new draft from this text"; `LEGAL_DOCUMENT_NOT_FOUND` shows "This legal text does not exist", and on a download that the version has no text in that language; `LEGAL_TEXTS_NOT_READY` closes the confirmation of the prepared texts and shows its `details.problems` in the block; `LEGAL_COMPARE_MISMATCH` and `LEGAL_DOCUMENT_PUBLISHED` have their sentences in `src/lib/api/error-text.ts`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/legal/legal-view.tsx` | The overview: `TypeSection`, `PageLink`, the checkout warning |
| `src/features/legal/legal-document-view.tsx` | `DraftEditor`, `ReadOnlyDocument`, `draftSchema`, `toDraftPatch` |
| `src/features/legal/prepared-texts.tsx` | `PreparedLegalTexts`: the block of the prepared texts, its dialog to read one and its confirmation |
| `src/features/legal/new-version-dialog.tsx` | Starting a version |
| `src/features/legal/page-settings-dialog.tsx` | Address and search-engine texts |
| `src/features/legal/version-changes.tsx` | `VersionChanges`, `VersionCompare`, `CompareDialog`: the comparison the API answers |
| `src/features/legal/legal-compare.tsx`, `diff.ts` | The comparison in the editor of a draft, following what is typed |
| `src/features/legal/markdown.tsx` | `MarkdownText`, also used by the FAQ and the blog |
| `src/features/legal/segmented.tsx` | `Segmented`, a small switch also used by analytics and the blog |
| `src/features/legal/legal.ts` | Types and their names, limits, `legalPageUrl`, the page schema and its builders |
| `src/features/legal/queries.ts` | Queries and mutations |
| `src/lib/api/endpoints/shop.ts` (`legalApi`), `src/lib/api/types/legal.ts` | Endpoint functions and types |
| `src/features/legal/legal-flows.test.tsx`, `prepared-texts.test.tsx`, `diff.test.ts` | Component and unit tests |
| `mocks/modules/shop.ts`, `mocks/legal-prepared.ts` | The mock API; the placeholder texts its prepared pages answer |

The decision record is "Six legal pages (11 November 2026)" in [`DECISIONS.md`](../../DECISIONS.md).

## Not built, limits and known gaps

- **A page the panel has no name for.** The API decides which pages there are. A page of a newer API, which this version of the panel does not know, is shown by its key (`legalTypeMeta` in `src/features/legal/legal.ts`), with the same card, dialogs and history as every other page. A build from before 2026-12-31 fails as a whole in that case ("This page ran into a problem"): the build that knew eight pages does so as soon as the API answers `cookies`. Test: `src/features/legal/unknown-page.test.tsx`.
- A new version always starts from the **latest** version of the type. Bringing an earlier version back (workflow 6 of the backend specification) has no button: the admin opens the earlier version, copies its text and pastes it into a new draft.
- A version cannot be scheduled or withdrawn; the API offers neither.
- The history rows do not name the **languages** of a version: `GET /legal-documents` answers no `languages` (only one version with its text and the comparison do). The page of a version shows them; the rows offer both downloads.
- The panel shows no list of which orders refer to a version; an order shows its versions.
- The accessibility statement of the shop is a draft (version 1, 27 Dec 2026) for the owner to review and publish. The panel treats it as every draft.
- The preview is the panel's renderer, not the shop's page. The links assume the website's paths `/en/legal/` and `/de/rechtliches/`; if the website changes them, `LEGAL_SECTION` must follow.
- The mock API answers short placeholder texts for the seven prepared pages (`mocks/legal-prepared.ts`), each marked as a placeholder of the demo: the real texts are files of `radhe-api` and are not copied into this repository. `db.legalPreparedProblems` of the mock makes it answer `ready: false` and refuse to publish, for the tests.
- The block of the prepared texts met only the mock API. Its status sentences and the two dialogs are English, as the whole panel; the German texts of the brief are not used because the panel is not translated.
- For a single text the counts read "Publish 1 legal text?" and "1 legal text published.", not "1 legal texts".
- The cookie policy, the statutory liability for defects and the accessibility statement met only the mock API. The website kept them as files (the cookie policy until 2026-12-31, the other two until 2026-12-24); whether it reads them from the API is the website's to follow, so a text published here may not show there yet.
- No browser test of its own; the overview is part of `e2e/accessibility.spec.ts` and `e2e/phone.spec.ts`.
