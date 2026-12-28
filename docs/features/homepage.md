# Homepage

**Status:** Implemented (met only the mock API so far; no browser spec)
**API reference:** section 42 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/homepage.md`](../reference/backend/homepage.md)

The admin arranges the homepage of the shop as **sections**: a heading with products, categories or brands under it. A section is picked by hand or follows the catalogue by itself (bestsellers, deals, new arrivals, featured products, one category, the main or all categories). Sections have an order, a switch, a period and a **display layout** (one row that scrolls sideways, or a grid of all items), and one switch decides whether the shop shows them at all or keeps its built-in homepage. This page is the builder: the list dragged into order, the form of a section, the entries of a manual section, and a preview of what the shop would show. The briefs are `docs/integration/prompts/admin-panel-homepage-management.md` and, for the display layout (2026-12-20), `admin-panel-homepage-layout-and-footer.md` in `radhe-api`.

The page is modelled on [banners](banners.md): the same list with handle, switch, period and status badge, the same permissions. Nothing of the catalogue is written here.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/catalogue/homepage` | `src/app/(panel)/catalogue/homepage/page.tsx` | `HomepageView` | The switch of the page, and two tabs: "Sections" and "Preview". |

The address is `routes.homepage` in `src/lib/routes.ts`. "Homepage" follows "Banners" in the Catalogue group of `src/components/shell/nav.ts`. The tab is kept in the address (`?tab=preview`). The form of a section and its entries are dialogs; there is no page per section.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `catalog.read` | The page, the list, the form (read only), the entries of a section, the preview. |
| `catalog.manage` | The switch of the page, "New section", the switch of a section, edit, the order, delete, and every change of the entries. |

The page is wrapped in `RequirePermission permission="catalog.read"`. Without `catalog.manage`: the two kinds of switch are disabled, "New section" and "Save changes" stay visible, disabled, with a hint (`ActionButton`), the row menu and the drag handles are not rendered, the fields of the form are disabled, and the entry board shows its rows without "Add", the move menu and "Remove". No new permission was added. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### The switch of the page

A card "Show these sections in the shop" with the sentence of the brief: "On: the shop shows these sections. Off: the shop shows its built-in homepage." (`SWITCH_TEXT` in `rules.ts`).

- **Switching on asks first** (`ConfirmDialog`): the same sentence, and how many sections are live ("4 of 7", counted from the `status` the API answered). With none live it says that the shop keeps its built-in homepage until one is. Then `PUT /homepage/status` with `{ enabled: true }`.
- **Switching off** sends `{ enabled: false }` at once.
- While `enabled` is `false` the page shows the notice **"The homepage is switched off"**, and the preview says "Customers do not see this yet".

### The list of sections

From `GET /homepage`, in display order, as rows of a sortable list (`SortableList`, as the banners).

| Part of a row | From |
| ------------- | ---- |
| Heading | `title.en`; the German one under it, quieter; the period under that when `startsAt` or `endsAt` is set (`periodText` of the banners). Pressing the heading opens the form. |
| Content | Type, source and layout in words ("Products · Bestsellers · Horizontal Scroll"; for a category source the name of the category). The layout is `LAYOUT_LABEL` of `displayLayout`; the line wraps rather than cut it off. A manual section: "5 entries picked, up to 6 shown" (`itemCount`, `maxItems`), and pressing the count opens the entries. An automatic one: "Follows the catalogue, up to 8 shown". |
| Status | `status` as a badge: Live, Scheduled, Expired, Inactive (kind `homepageSection` in `src/lib/status/index.ts`). |
| Switch | `isActive`; a change is `PATCH …/sections/{id}` with `{ isActive }`. The toast says what the shop does with the section now. |
| Menu | "Edit", "Entries" (manual sections only), "Move up", "Move down", "Delete". |

- **Order:** dragging a row by its handle (pointer, touch, or Space and the arrow keys) or "Move up"/"Move down". After a drop the list follows at once and `PUT /homepage/sections/order` is sent with every id.
- **Delete** asks first, with the status and the content of the section, then `DELETE …/sections/{id}`.
- Under the list: "7 sections of 100, 4 live."
- **Empty:** "No section yet" with "Create the first section".
- "New section" is disabled with a hint once the homepage holds 100 sections.

### The form of a section

A dialog (`SectionDialog`), for "New section" and "Edit". A click next to it does not close it while something is typed.

| Field | Shown | Sent as |
| ----- | ----- | ------- |
| Heading, English and German | always; English is required, 160 characters at most | `title { en, de? }` |
| What it shows | when creating only; afterwards as text, "Fixed since the section was created." | `type` |
| Where the content comes from | always; only the sources of the type (`SECTION_SOURCES`) | `source` |
| Category | source "One category" | `categoryId` |
| Days of sales counted | source "Bestsellers"; 1 to 365 | `salesPeriodDays` |
| Most entries shown | always; 1 to 100 | `maxItems` |
| Display layout | always, for every type and source; two choices (below) | `displayLayout` |
| Show the Bestseller tag on these products (since 2026-12-27) | products only; switched on and locked for the source "Bestsellers" | `bestsellerTag` |
| Leave out what cannot be ordered | products only | `hideSoldOut` |
| Offer "See all", and its address | the address only while "See all" is on | `showSeeAll`, `seeAllUrl` |
| Switched on | always | `isActive` |
| Start, End | always, optional; date-time fields | `startsAt`, `endsAt` as ISO |

Under the source stands what the section shows, in a sentence (`sourceText`): for a manual one what is picked, for an automatic one "Follows the catalogue: the products reduced now, the largest reduction first." and that it has no entry list.

**Display layout** is a pair of radio buttons (`DISPLAY_LAYOUTS`, the words in `LAYOUT_LABEL` and `LAYOUT_TEXT` of `rules.ts`):

| Choice | `displayLayout` | What the form says |
| ------ | --------------- | ------------------ |
| Horizontal Scroll | `horizontal_scroll` | "One row with arrows; moves one card per click." Preselected for a new section. |
| Full Grid | `full_grid` | "All items at once in several rows, without arrows." |

An existing section shows its stored value. Only the layout changes with it: the entries, their order, the most shown, the switch, the period and "See all" work the same in both. A section the API answers without a layout, or with one the panel does not know, is read as Horizontal Scroll (`layoutOf`), which is what the shop does.

**The Bestseller tag** (`bestsellerTag`, since 2026-12-27) is a switch of a products section: with it the shop marks the products of the section as bestsellers. A categories or brands section has no such switch and never sends the field (`true` there answers `400 HOMEPAGE_SECTION_INVALID`). For the source "Bestsellers" the switch is shown on and locked, with "Always on for the source “Bestsellers”.": the shop marks such a section whatever the switch says. The stored switch is not touched by that; it is the admin's again when the section gets another source. A section from before the field reads as off (`bestsellerTagOf`).

**The hint under "Offer “See all”"** (reworded 2026-12-27): "The shop shows “View all” on every Horizontal Scroll section by itself and never on a Full Grid. Switch this on only to give “View all” an address of your own."

- **Create** sends `POST /homepage/sections` with the fields of the chosen type and source only (`toSectionInput`), always with `displayLayout`, and for a products section with `bestsellerTag`. A section picked by hand goes on to its entries at once.
- **Edit** sends `PATCH …/sections/{id}` with **only what changed** (`toSectionPatch`), never `type`. An emptied address or date is sent as `null`. Nothing changed: no request.
- Changing the type in the form while creating puts the source back to "Picked by hand" when it no longer fits.

### The entries of a manual section

A dialog (`EntriesDialog`), from "Entries" in the row menu or the count in the row; read with `GET …/sections/{id}` (`entries`).

- **Add:** one button per type.
  - Products: a search over `GET /v1/admin/products` (from 2 characters, 8 results, as the product picker of the announcements). Each product offers "The product" (the pack size that stands for it) and each of its pack sizes; both can be in one section.
  - Categories: the list of `GET /v1/admin/categories`, searched in the browser, sub-categories indented, hidden ones marked.
  - Brands: the list of `GET /homepage/brands`.
  - What is in the section already is ticked and cannot be picked twice.
- **Order:** drag by the handle, or "Move up"/"Move down" in the row's menu.
- **Remove:** the button at the end of a row.
- **Every add, remove and move sends the whole list in its order** with `PUT …/sections/{id}/items`. The answer is written to the cache, so the rows show at once what the shop makes of them.
- A row shows the `issue` of the API as a quiet note ("Sold out", "Not active", "Deleted", "Beyond the limit", …; `ISSUE_TEXT` in `rules.ts`). A row with `shown: false` is dimmed and carries "Not shown". Under the list: "5 of 9 entries would be shown in the shop now."
- **An entry the catalogue no longer has** (`issue` `deleted` or `pack_size_deleted`, or named by a refusal `reason: "unknown"`): the API takes no list that names it. The board shows a warning with "Remove it" / "Remove them", which sends the list without these entries, and the other controls wait until then.
- At 100 entries "Add" is disabled with a note.
- A section whose source is not "Picked by hand" any more keeps its entries; the board says that they are not read at the moment.

### An automatic section

It has no entry list and no "Entries" in its menu. The form says what it shows, and the preview shows what it holds now.

### Preview

The tab "Preview" reads `GET /homepage/preview` when it is opened and renders the sections in order: each with its heading, type, source and layout, where "See all" leads (the address, or the list behind the section), and its cards, laid out as `displayLayout` of the answer says:

| Layout | In the preview |
| ------ | -------------- |
| Horizontal Scroll | One row of cards of one width that scrolls sideways (`ScrollRow`), with an arrow at each end that moves it by one card. An arrow is disabled where the row cannot move further. The row takes the keyboard focus, so the arrow keys scroll it. |
| Full Grid | Every card at once in a grid, as many rows as they need. No arrows. |

The same items are shown in either: the limit and the order are the API's.

| Card | Shows |
| ---- | ----- |
| Product | Picture, name, pack size and brand, price; the regular price struck through and the reduction in percent when `pricing.onSale`; "Sold out" or "Not available" when `ordering.canOrder` is `false`. |
| Category | Picture, name, number of products. |
| Brand | Picture, name, number of products. |

- **Language:** "English" / "German" (`locale`).
- **"Only what is live":** `scope=live`, what customers would get now.
- A section that is not live carries its `status` badge and a dashed border. An empty one says "Nothing to show. The shop leaves a section out while it is empty."
- "Read again" asks the API again. The preview is not kept: every opening reads it anew, and every change of a section marks it stale.

## Rules and calculations

- Limits, from the API (`HOMEPAGE_RULES` in `src/lib/api/types/homepage.ts`): 100 sections, 100 entries per section, heading 160 characters, address 2,000 characters, most entries shown 1 to 100 (default 8), days of sales 1 to 365 (default 30).
- The display layout is `horizontal_scroll` or `full_grid` (`DISPLAY_LAYOUTS`), `horizontal_scroll` by default. How a layout looks in the shop (the number of columns, the width of a card, the movement of the row) is the website's; the panel stores the choice. See [`reference/backend/homepage.md`](../reference/backend/homepage.md), section 1.4.
- The address of "See all" is a path with one leading slash or an `https://` address, without spaces; `//host` and `/\host` are refused before sending (`LINK` in `section-schema.ts`).
- The end must come after the start; checked before sending and again by the API (`HOMEPAGE_SCHEDULE_INVALID`).
- **Dates are German time (Europe/Berlin)**, as everywhere in the panel (`BerlinDateTimeField`), and sent as ISO with the offset of that day.
- Two entries are the same when they name the same product and the same pack size, the same category, or the same brand (`itemKey`), as the API rules.
- **The panel computes nothing about the shop.** Status, `shown`, `issue`, prices, reductions, counts and the cards of the preview are the API's answers. The only counting is of rows it was given ("4 of 7 live", "5 of 9 shown").
- What the shop does with a hidden category, a draft product, a sold-out pack size or the limit is decided by the API; see [`reference/backend/homepage.md`](../reference/backend/homepage.md), sections 1 and 3.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/homepage` | The switch and the list | `api.homepage.overview` |
| `PUT /v1/admin/homepage/status` | The switch of the page | `api.homepage.setStatus` |
| `GET /v1/admin/homepage/preview` | The preview (`locale`, `scope`) | `api.homepage.preview` |
| `GET /v1/admin/homepage/brands` | The choices of a brands section | `api.homepage.brands` |
| `POST /v1/admin/homepage/sections` | A new section | `api.homepage.create` |
| `PUT /v1/admin/homepage/sections/order` | The order, every id | `api.homepage.reorder` |
| `GET /v1/admin/homepage/sections/{id}` | A section with its entries | `api.homepage.get` |
| `PATCH /v1/admin/homepage/sections/{id}` | The form, the switch of a row | `api.homepage.update` |
| `PUT /v1/admin/homepage/sections/{id}/items` | The entries, whole list | `api.homepage.setItems` |
| `DELETE /v1/admin/homepage/sections/{id}` | Delete | `api.homepage.remove` |
| `GET /v1/admin/products`, `GET /v1/admin/categories` | The pickers, and the name of a section's category | `api.products.list`, `api.categories.list` |

Query keys (`queryKeys.homepage`): `overview()`, `section(id)`, `preview(query)`, `brands()`. The answer of a write to a section is written into the list and the section cache (`keepSection`); every write also marks the list and the previews stale. The order is optimistic: the list follows at once and is put back when the call fails.

| Error | Shown |
| ----- | ----- |
| `HOMEPAGE_SECTION_NOT_FOUND` | A toast; the list is loaded again; an open form closes. |
| `HOMEPAGE_ORDER_INVALID` | A toast "The sections changed in the meantime. The list was loaded again."; the list is loaded again and not put back. |
| `HOMEPAGE_SCHEDULE_INVALID` | At the field "End". |
| `HOMEPAGE_SECTION_INVALID` | At "Category" when the details name `categoryId`, else at the source. |
| `HOMEPAGE_ITEMS_INVALID` | A toast by `details.reason` (`duplicate`, `unknown`, `wrong_kind`); the entries are loaded again; for `unknown` the named entries are marked for removal. |
| `HOMEPAGE_SECTION_LIMIT_REACHED` | In the form; the button is disabled before that. |
| `VALIDATION_FAILED` | In the form, as everywhere. |

The sentences are in `src/lib/api/error-text.ts`, the codes and their details in `src/lib/api/errors.ts`.

## Source files

| File | Role |
| ---- | ---- |
| `src/app/(panel)/catalogue/homepage/page.tsx` | The route. |
| `src/features/homepage/homepage-view.tsx` | The page: switch, tabs, list, delete. |
| `src/features/homepage/section-dialog.tsx` | The form of a section, with "Display layout". |
| `src/features/homepage/section-schema.ts` | The rules of the form, `toSectionInput`, `toSectionPatch`, `sectionErrorField`. |
| `src/features/homepage/entries-dialog.tsx` | The entry board and its three pickers. |
| `src/features/homepage/homepage-preview.tsx` | The preview, its cards, and the two layouts (`ScrollRow`, the grid). |
| `src/features/homepage/rules.ts` | The words: types, sources, layouts (`LAYOUT_LABEL`, `LAYOUT_TEXT`, `layoutOf`), "Follows the catalogue: …", issue notes, `itemKey`. |
| `src/features/homepage/queries.ts` | Queries and mutations. |
| `src/features/homepage/homepage-flows.test.tsx`, `section-schema.test.ts` | The workflows end to end against the mock, and the rules. |
| `src/lib/api/types/homepage.ts`, `src/lib/api/endpoints/homepage.ts` | Types and calls. |
| `mocks/modules/homepage.ts` | The ten routes, the rules of the backend, and seven demo sections (two of them as a full grid). |
| Reused | `src/features/catalogue/sortable.tsx` (drag and drop), `src/features/announcements/queries.ts` (`useProductChoices`), `src/features/banners/banner-schema.ts` (`periodText`), `src/features/catalogue/queries.ts` (`useCategories`). |

## Not built, limits and known gaps

- **Not seen in a browser and not run against the real API.** No Playwright spec; the page is in the list of `e2e/accessibility.spec.ts`.
- The entries are picked in a dialog, not on a page of their own, and the preview is a tab, not a side-by-side pane: at the panel's usual width a list and a preview next to each other would both be cramped.
- The preview cards are the panel's own small cards in the panel's look. They show what the API answered; they are not the shop's design. The same holds for the two layouts: the preview shows a row or a grid, not the shop's columns, card widths or arrows.
- The display layout was tested against the mock only. The arrows of the row were not tried in a browser: a test has no layout, so there both are disabled.
- The dates are German time, not the time of the admin's computer as the brief says ("local time"): the panel uses German time for every date an admin types.
- A brand of a manual section that no product names any more cannot be told from one the shop does not offer until the API refuses the list (`reason: "unknown"`); then it is marked for removal.
- No pictures are uploaded here: a section has none. Cards show the pictures of the catalogue.
