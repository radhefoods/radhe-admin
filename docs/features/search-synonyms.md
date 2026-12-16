# Search synonyms

**Status:** Implemented (met only the mock API so far; not seen in a browser)
**API reference:** section 38 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/search.md`](../reference/backend/search.md), sections 7 and 9

The search of the shop treats some names as one thing: a search for "chickpeas" also finds the products named "chana" or "Kichererbsen". Such names are a group. 127 groups come with the API (the built-in ones); the admin adds own groups on this page. Nothing else of the panel changed with the new search of the shop: the product search of the panel (`GET /v1/admin/products?q=`) works as before.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/catalogue/search-synonyms` | `src/app/(panel)/catalogue/search-synonyms/page.tsx` | `SynonymsView` | A filter field, "Your groups" as a table, "Built-in groups" as a closed list |

Navigation: "Search synonyms" in the Catalogue group, after Categories. A group is added and changed in a dialog; there are no further pages.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `catalog.read` | The page and its one query |
| `catalog.manage` | Every write: add, edit, the switch, delete |

Without `catalog.read` the page shows the permission notice and asks nothing. With `catalog.read` only: both lists are shown, "Add group" stays visible and disabled with a hint, the switches are disabled, and the column with "Edit" and "Delete" is not there. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

1. **Read the page.** The introduction says what a group does and that spellings which sound the same need no group; a hint names the field "Search keywords" of a product as the place for a single product. "Your groups" lists the groups of the admin in the order the API answers them (the newest first): the names as chips, the note or "No note", the switch "Active". Empty, it says "No groups yet. The built-in groups below are always active."
2. **Add a group** ("Add group", `SynonymDialog`):
   - **Names**: Enter or a comma adds what was typed as a chip; a name may be several words. A counter shows "N of 20"; with 20 names the field takes no more. A pasted text with commas becomes several names.
   - **Note**: optional, up to 200 characters.
   - **Active**: on by default.
3. **Edit a group** ("Edit" in its row): the same form. Only what changed is sent; "Nothing changed" closes the dialog without a request. An emptied note is sent as an empty text, which removes it.
4. **Switch a group on or off** with the switch in its row. Switched off, it stays in the list and the search does not use it.
5. **Delete a group** ("Delete" in its row), after a confirmation that names its names.
6. **Read the built-in groups.** The list is closed at first; the button "Show 127 built-in groups" (the number is the length of `builtIn` in the answer) opens it, "Hide the built-in groups" closes it. Each group is a row of chips. Nothing in it can be changed: they have no id.
7. **Filter both lists** by a name, in the browser: a group stays when one of its names contains the typed text. While a text is in the filter the built-in list is open and its header says "N of 127 with this name".

After a group is added or saved, the message says "The shop finds by it within about ten seconds." (or that it is switched off); after it is switched off, "The shop stops finding by it within about ten seconds."

## Rules and calculations

| Field | Rule (`SEARCH_SYNONYM_RULES`, `synonym-schema.ts`) |
| ----- | -------------------------------------------------- |
| Names | 2 to 20 names, each 2 to 60 characters |
| Note | Up to 200 characters |

- The form checks the count and the lengths and shows one sentence for them at the names: "A group needs 2 to 20 names of 2 to 60 characters." The same sentence is shown when the API answers `VALIDATION_FAILED` for `terms`.
- The API keeps the names trimmed, in lower case, with single spaces and each once. The form sends what was typed and the list shows what the API answers; the panel does not rewrite the names. The form does not take the same name twice (capitals ignored).
- Whether a name has a letter or a digit, and whether two spellings are one name, is the API's to judge (`SEARCH_SYNONYM_INVALID`). The form shows its reason at the names: "'{term}' has no letter or digit." with `details.term`, "A group needs at least two different names." without.
- **The hint on built-in names.** When a typed name stands in a built-in group (compared in lower case, trimmed, with single spaces), a line under the names says "'{name}' is already in a built-in group with: …" and lists the other names of that group. It is a hint: the group can still be saved.
- "About ten seconds" is the wording of the brief for `SEARCH_INDEX_REFRESH_SECONDS` of the API; the panel does not check the shop.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/search/synonyms` | Both lists: `items` and `builtIn` | `api.searchSynonyms.list` |
| `POST /v1/admin/search/synonyms` | Add a group: `{ terms, note?, isActive }` | `api.searchSynonyms.create` |
| `PATCH /v1/admin/search/synonyms/{id}` | Edit (what changed), the switch (`{ isActive }`) | `api.searchSynonyms.update` |
| `DELETE /v1/admin/search/synonyms/{id}` | Delete | `api.searchSynonyms.remove` |

Query key: `queryKeys.searchSynonyms.list()`. Every write invalidates `queryKeys.searchSynonyms.all`; the answer of an update is put into the cached list at once.

| Error | What the admin sees |
| ----- | ------------------- |
| `400 VALIDATION_FAILED` for `terms` | At the names: "A group needs 2 to 20 names of 2 to 60 characters." |
| `400 SEARCH_SYNONYM_INVALID` | At the names: "'{term}' has no letter or digit.", or "A group needs at least two different names." |
| `404 SEARCH_SYNONYM_NOT_FOUND` | "This group no longer exists." as a toast; the list is loaded again, and an open form or confirmation closes |
| `403 ADMIN_PERMISSION_DENIED` | The panel's sentence for a missing permission |

Both codes are in the list of known codes (`src/lib/api/errors.ts`) with their sentences in `src/lib/api/error-text.ts`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/search-synonyms/synonyms-view.tsx` | `SynonymsView`: the filter, the table, the built-in list, the delete confirmation |
| `src/features/search-synonyms/synonym-dialog.tsx` | The form for adding and editing, the hint on built-in names |
| `src/features/search-synonyms/synonym-schema.ts` | Schema, defaults, input and patch builders, the filter and the built-in lookup |
| `src/features/search-synonyms/queries.ts` | The query and the mutations |
| `src/features/catalogue/tag-list-field.tsx` | The chip input (shared with the tags and search keywords of a product) |
| `src/lib/api/endpoints/search.ts`, `src/lib/api/types/search.ts` | Endpoint functions and types |
| `src/features/search-synonyms/synonym-flows.test.tsx` | Component tests, and the rules of the mock API |
| `mocks/modules/search.ts` | The mock API: two groups of the admin, 13 of the built-in groups |

## Not built, limits and known gaps

- Not seen in a browser and never met the real API. The five checks of the brief that need the shop (a product found by the other name within ten seconds, no longer found after switching off) were not made.
- No browser spec; the page is in the list of `e2e/accessibility.spec.ts`, which was not run.
- The mock API holds 13 built-in groups, not 127, and reads "a letter or digit" with a simpler rule than the API.
- The table is not paged: the API answers every group in one call.
- `createdAt` and `updatedAt` of a group are not shown.
- No German interface; the panel is English.
