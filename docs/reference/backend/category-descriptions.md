# Category descriptions (the long, formatted text of a category)

A long text for every category and sub-category, written by the admin in a rich text editor, in English and German. The shop shows it on the page of the category, below the product list and its page numbers and above the footer, as text a search engine and an answer engine can read.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-12-24 |
| **Code** | `src/modules/catalog/categories` (`rich-description.ts`, the schema, the service, the request body), `src/modules/catalog/catalog-query.service.ts`, `src/modules/storefront/storefront.service.ts` |
| **Collection** | `categories`: the fields `richDescription` and `richDescriptionLocales` |
| **Permissions** | `catalog.read` to read, `catalog.manage` to write; the route of the shop is public |
| **Admin panel** | Not started: the action "Description" of a category with an editor per language ([prompt](../integration/prompts/admin-panel-category-description.md)) |
| **Retail website** | Not started: the text below the product list of a category page ([prompt](../integration/prompts/retail-website-category-description.md)) |
| **Tests** | `test/category-description.e2e-spec.ts`, `src/modules/catalog/categories/rich-description.spec.ts` |

Everything else about categories is in [catalogue](catalogue.md).

## 1. Two descriptions, apart from each other

| | `description` | `richDescription` |
| --- | --- | --- |
| What it is | The short description | The long description |
| Format | Plain text, at most 20,000 characters | HTML from the editor, at most 50,000 characters per language |
| Since | The first version of the shop | 2026-12-24 |
| A language that is missing | The shop gets the other language | The shop gets `null` |
| Answered in lists and trees | Yes | No, for one category only |
| Changed by `PATCH` | Replaced as a whole | Language by language |

Nothing about `description` changed. A request that changes one of them leaves the other as it is.

## 2. Rules

- **Every category and sub-category has its own**, at each of the three levels. A sub-category does not take the text of its parent.
- **One text per language** (`en`, `de`). Each is written, changed and removed on its own.
- **The text is HTML.** The API cleans it before it stores it (section 3) and once more when the shop reads it. The shop puts the answer into the page as it is.
- **Nothing is refused for its formatting.** What is not allowed is removed, and the answer of the request shows the text as it was stored.
- **Empty is none.** A text without a visible character, such as the `<p></p>` of an empty editor, removes the description of that language.
- **No English in place of German.** The shop gets the text in the language of the page, or `null`. A long text in the other language is never shown instead.
- **Answered for one category only.** Lists and trees carry no text; the list of the panel says per language whether there is one (`hasRichDescription`).
- **A hidden category** is answered `404` by the shop as before, with or without a description.
- **A category made before has none.** Nothing was migrated, and no other field, picture, position or product of a category is touched by writing or removing a description.

## 3. The HTML that is stored

What stays:

| Formatting | HTML that stays |
| --- | --- |
| Headings | `h2`, `h3`, `h4`. `h1` becomes `h2` (the page has its own `h1`); `h5` and `h6` become `h4` |
| Paragraphs, line breaks, lines, quotes | `p`, `br`, `hr`, `blockquote` |
| Bold, italic, underline, strikethrough, subscript, superscript | `strong`, `em`, `u`, `s`, `sub`, `sup`. `b`, `i`, `strike` and `del` are turned into them |
| Bullet points and numbered lists | `ul`, `ol` (with `start`), `li` |
| Hyperlinks | `a` with `href` and `target="_blank"` |
| Tables | `table`, `caption`, `thead`, `tbody`, `tfoot`, `tr`, `th` (`colspan`, `rowspan`, `scope`), `td` (`colspan`, `rowspan`) |
| Alignment of text | `style="text-align:left"`, `center`, `right` or `justify` on `p`, `h2` to `h4`, `th` and `td` |

Links:

- The address may be `http://…`, `https://…`, `mailto:…`, `tel:…`, a path of the shop such as `/en/category/rice`, or `#…`.
- An address with another scheme (`javascript:`, `data:`, `vbscript:`) or without one (`//host/…`) is refused: the link goes, its text stays.
- `rel` is written by the API and never taken from the request: `rel="noopener noreferrer"` for a link with `target="_blank"`, none otherwise. No link is marked `nofollow`.

What is removed:

- Every other element: `script`, `style`, `iframe`, `img`, `form`, `div`, `span`, `font` and the rest. The text inside a removed element stays, except inside `script`, `style`, `iframe`, `textarea`, `svg` and their like.
- Every other attribute: classes, ids, event handlers (`onclick`), `data-…`, widths.
- Every other style: colours, sizes, fonts, positions.
- `colspan`, `rowspan` and `start` that are not a whole number from 1 to 999.

Pictures are not part of a description: the picture of a category stays the one of the action "Picture".

Cleaning what is clean already changes nothing, so a text that is saved again is stored as it was.

## 4. Admin API

Section 7 of [admin-api.md](../api/admin-api.md) has the whole category object and every field of the requests.

### What a category answers

```json
{
  "id": "66f0…",
  "name": { "en": "Rice", "de": "Reis" },
  "description": { "en": "Rice of every kind." },
  "hasRichDescription": { "en": true, "de": false },
  "richDescription": {
    "en": "<h2>Basmati rice</h2><p>Long grain, <strong>aged</strong> for two years.</p>",
    "de": null
  }
}
```

| Field | In | Meaning |
| --- | --- | --- |
| `hasRichDescription` | Every answer with a category | `{ en, de }`: whether a long description is written in that language |
| `richDescription` | `GET /v1/admin/categories/{id}`, and the answers of `POST`, `PATCH` and the three picture calls | `{ en, de }` with the stored HTML, `null` for a language without one. `null` as a whole when the category has none |

The items of `GET /v1/admin/categories`, and a category inside another answer (a homepage section), have **no** `richDescription` field.

### Writing

`POST /v1/admin/categories` and `PATCH /v1/admin/categories/{id}` take `richDescription`. Permission `catalog.manage`.

| Request body | Effect |
| --- | --- |
| `{ "richDescription": { "en": "<h2>…</h2>", "de": "<h2>…</h2>" } }` | Writes both languages |
| `{ "richDescription": { "de": "<p>…</p>" } }` | Writes German, leaves English |
| `{ "richDescription": { "en": null } }` | Removes English, leaves German. `""` and HTML without visible text do the same |
| `{ "richDescription": null }` | Removes the description in both languages |
| No `richDescription` | Leaves it untouched, whatever else the request changes |

- Each text: a string of at most 50,000 characters, or `null`.
- The answer is the category with the text as stored. Put it back into the editor after saving.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `VALIDATION_FAILED` | 400 | A text over 50,000 characters; a value that is neither a string nor `null`; `richDescription` that is neither an object nor `null` |
| `CATEGORY_NOT_FOUND` | 404 | |
| `ADMIN_PERMISSION_DENIED` | 403 | Writing without `catalog.manage` |

## 5. Store API

`GET /v1/store/categories/{slug}` (public, `?locale=en|de`) answers the category with one more field:

```json
{
  "category": {
    "id": "66f1…",
    "slug": "basmati",
    "name": "Basmati",
    "description": null,
    "richDescription": "<h2>Basmati rice</h2><p style=\"text-align:center\">Long grain, <strong>aged</strong> for two years.</p><ul><li>Fragrant</li></ul>",
    "breadcrumbs": [],
    "children": []
  }
}
```

- `richDescription` is the HTML in the language of the request, or `null`: the category has no long description in that language.
- The HTML contains nothing but what section 3 lists. It may be put into the page without cleaning it again.
- No other call carries it: not the sub-categories in `children`, not the tree of `GET /v1/store/categories`, not the categories of a homepage section, not a product.

## 6. What the admin panel builds

- **The action "Description"** in the action menu of a category, next to Edit, Picture and Product order, for main categories and sub-categories alike.
- **Two editors**, one for English and one for German, filled from `GET /v1/admin/categories/{id}` (the list has no text).
- **The toolbar**: paragraph, heading 2, 3 and 4; bold, italic, underline, strikethrough; bullet list and numbered list; align left, centre, right, justify; link (add, change, remove, "open in a new tab"); table (insert, add and remove rows and columns, header row, merge and split cells); quote; line; undo and redo; clear formatting.
- **The editor writes HTML** with the elements of section 3. An editor that writes Markdown does not fit: the API takes HTML only.
- **Save** sends `PATCH /v1/admin/categories/{id}` with `richDescription` and the languages that changed, then shows the text the answer carries.
- **Remove**, per language (`null` for it) and for the whole description (`richDescription: null`), after a confirmation.
- **Which categories have one**: `hasRichDescription` of the list, as a small mark per language.
- **A hint under the German editor** when it is empty and English is not: the German shop shows no description then.
- An admin with `catalog.read` only sees the text and cannot change it.

## 7. What the retail website builds

- **Where**: on the page of a category, below the product list and its page numbers, directly above the footer.
- **When**: `richDescription` of `GET /v1/store/categories/{slug}` is not `null`. With `null` nothing of the section is rendered: no heading, no box, no space.
- **Language**: the call is made with the language of the page, so the answer is the text of that language.
- **Rendered on the server**, in the first HTML of the page, with the text in full. Nothing of it is loaded by the browser afterwards or left out of the HTML behind "Read more".
- **The first page only**: page 2 and the pages after it of the same category do not render it, so the text is not repeated across the pages of one category.
- **Headings**: the text starts at `h2`; the `h1` of the page stays the name of the category.
- **Formatting**: headings, paragraphs, bold, italic, underline, strikethrough, lists, links, tables, quotes, lines and the alignment (`style="text-align:…"`) look as the admin set them, in the typography and the Liquid Glass / Glassmorphism theme of the shop. The HTML has no classes: the section styles the elements inside it.
- **Small screens**: a table wider than the screen scrolls sideways inside the section; the page itself never scrolls sideways. Long words and addresses wrap.
- **Links**: as they are. A link with `target="_blank"` opens a new tab.

## 8. Security

- The HTML is cleaned with an allow-list by the package `sanitize-html` (`rich-description.ts`): what is not listed in section 3 does not pass. This is the only place that decides.
- It is cleaned when it is written, so the database holds no other HTML, and once more when the shop reads it, so the answer is clean whatever wrote to the database.
- Only an admin with `catalog.manage` writes it. The request is limited to 50,000 characters per language.
- The text is public once it is saved on a visible category: it holds nothing internal.

## 9. Code map

| File | What it does |
| --- | --- |
| `src/modules/catalog/categories/rich-description.ts` | The allow-list and `cleanRichDescription` |
| `src/modules/catalog/categories/category.schema.ts` | `richDescription` (not read unless asked for) and `richDescriptionLocales` |
| `src/modules/catalog/categories/dto/category.dto.ts` | `RichDescriptionDto`, `richDescription` of the create and change requests |
| `src/modules/catalog/categories/categories.service.ts` | Writes the languages a request names; `richDescriptionOf` reads the text of one category |
| `src/modules/catalog/catalog-view.service.ts` | `hasRichDescription` of the admin category |
| `src/modules/catalog/catalog-query.service.ts` | `richDescription` of one admin category |
| `src/modules/storefront/storefront.service.ts` | `richDescription` of `GET /v1/store/categories/{slug}` |
