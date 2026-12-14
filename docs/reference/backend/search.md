# Product search

What a customer types into the search field of the shop, and what the shop answers: the right products in the right order, also for a slip, another spelling, another name of the thing or a pack size; and, while the customer types, search terms, categories, brands and the first products.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-12-14 |
| **Code** | `src/modules/search` (the rules: `src/modules/search/engine`); the list of products is `src/modules/storefront` and `src/modules/catalog` |
| **Collections** | `searchSynonyms` (reads `products`, `categories`) |
| **Permissions** | `catalog.read`, `catalog.manage` (synonym groups) |
| **Admin panel** | Not started: the page "Search synonyms" ([prompt](../integration/prompts/admin-panel-search-synonyms.md)). Nothing else changes for the panel |
| **Retail website** | Not started: the search field and the results page ([prompt](../integration/prompts/retail-website-search.md)). The shop works as before until then |
| **Tests** | `src/modules/search/engine/search-engine.spec.ts`, `test/search.e2e-spec.ts`, `test/catalog.e2e-spec.ts` |

## 1. What changed, in short

- `GET /v1/store/products?q=…` and `GET /v1/store/products/facets?q=…` understand more: slips, sounds, other names, parts of words, pack sizes. The answer has the same shape as before, plus one field, `search`.
- A search without `sort` shows **the best answer first**. Before, it showed the admin's order.
- New: `GET /v1/store/search/suggest`, one call for the dropdown of the search field.
- New: the admin keeps own groups of names ("synonyms") under `/v1/admin/search/synonyms`.
- **Unchanged:** the search of the admin panel (`GET /v1/admin/products?q=`), every other route, the product data. Nothing was written to a product; no migration is needed.

## 2. How it works

The API keeps an index of the catalogue in its memory: every word of every product the shop offers. A search is answered from that index in a few milliseconds; the products of the answer are then read from the database as every list reads them, with the conditions of the shop.

- **No other service and no new package.** No search server, no extra cost.
- **Always the whole catalogue.** The index is built from the products as they are; nothing in the code names a product, a brand or a search.
- **In step with the catalogue.** The API asks the database what changed at most every `SEARCH_INDEX_REFRESH_SECONDS` (default 10) and reads only the products that changed. A new, changed, deactivated or deleted product, a changed category and a changed synonym group show in the search within that time. A change of stock alone updates the product in place; a change of words builds the index again (well under a second for some thousand products). Every 30 minutes everything is read anew.
- **Never something the shop does not offer.** The products of an answer come from the database with the usual conditions (active, an enabled pack size, not in a hidden category). An index that is some seconds old can therefore not show a product that was just taken out.
- **Fast.** Measured on 2026-12-13 with a copy of the catalogue (4,191 products, 1,694 offered): the index holds about 18,600 words and is built in 0.35 to 0.45 seconds; a search takes 1 to 10 milliseconds. Answers are kept per index for the 500 most recent searches.
- **Several instances of the API** each keep their own index; nothing is shared between them.

## 3. What is searched

| Information | Counts as |
| --- | --- |
| Product name, English and German | Name |
| Article numbers (SKU) and barcodes (GTIN) of every enabled pack size | Article number |
| Brand | Brand |
| Subtitle, both languages | Subtitle |
| Search keywords of the product (the field in the panel) | Keyword |
| The category of the product and every category above it, both languages | Category |
| Tags | Tag |
| The pack sizes the shop offers | Pack size |
| Short description, description, highlights, uses, both languages | Description |

Not searched: ingredients, allergens, nutrition and the other food information (a search for "milk" must not list everything that contains milk), prices, buying prices, anything the shop does not show.

## 4. How a search is read

| The customer types | The search understands | Example |
| --- | --- | --- |
| Capitals, punctuation, any word order | The same search | `RICE, basmati - DAAWAT!` = `daawat basmati rice` |
| Umlauts in any spelling | `ü` = `ue` = `u`, `ß` = `ss` | `musli`, `muesli`, `müsli` |
| The beginning of a word | The word | `poh` finds Poha, `hald` finds Haldiram's |
| A slip: a letter missing, wrong, extra, or two swapped | The word that is meant. One slip in a word of 4 or 5 letters, two from 6 letters; the first letter must be right | `basmti` finds Basmati |
| Another spelling that sounds the same | The word | `magi` = Maggi, `tuwar` = `toor` = `tur`, `zeera` = `jeera`, `dhal` = `dal` |
| The beginning of a word in another spelling | The word | `ashir` finds Aashirvaad |
| Another name of the thing, in English, German or an Indian language written in Latin letters | Products that carry any name of the group (section 7) | `chickpeas`, `kichererbsen`, `garbanzo` find Chana |
| Singular or plural | The same word | `lentils` = `lentil` |
| A part of a longer word (4 letters or more) | The word, far down in the order | `mehl` finds Weizenmehl |
| A pack size, written in any way | The size, not a word: `500g` = `500 g` = `0,5 kg`; units g, kg, ml, cl, l, pieces (`pcs`, `stk`, `stück`, …) | `rice 5kg daawat` |
| A whole or partial article number | The product | `rf-00042` |

Rules:

- **Every word must be found** in the product, in any of the fields of section 3. Small words ("and", "the", "mit", "für") and units are not required.
- A pack size is a wish, not a condition: products that offer the size come first and are shown as that size; a product without it still answers, after them. A search that is only a pack size (`500g`) lists the products that have it.
- The first eight words of a search are read; `q` is 2 to 80 characters.
- Characters with a meaning in patterns (`.*`, brackets) are plain text.

## 5. The order of the answers

A search without `sort`, or with `sort=recommended` or `sort=relevance`, puts the best answer first. Products are sorted into groups by their **weakest** required word; a product of a later group never stands before one of an earlier group.

| Group | The product answers the search with |
| --- | --- |
| 1 | Its whole name: the search is the name of the product |
| 2 | Whole words in its name, brand or article number (also brand + product + pack size) |
| 3 | The beginning of a word, or a word that sounds the same, in name or brand |
| 4 | Subtitle, category or pack size |
| 5 | Search keywords, tags, or another name of the thing (synonym) |
| 6 | A part of a longer word |
| 7 | A word with a slip, or a beginning in another spelling |
| 8 | Its descriptions only |

Within a group, in this order:

1. Products that offer the pack size the search names.
2. **Products that can be ordered now.** A sold-out product is never hidden; it stands after those of its group that can be ordered.
3. How well the words fit: where they were found, how much of the name they cover, whether the category fits too.
4. The order of the shop: the categories in navigation order, the admin's position, the newest first.

A product is listed once, whatever number of its words, fields or pack sizes fit.

With any other `sort` (`newest`, `price_asc`, `price_desc`, `discount`, `name`) the search decides which products are listed, and the sort decides the order.

## 6. Corrections and other searches

Every answer to a search carries `search`:

```json
{
  "query": "Basmti",
  "correction": { "query": "basmati", "applied": true },
  "alternatives": [],
  "packSize": null
}
```

| Field | Meaning |
| --- | --- |
| `query` | The search as it was typed (trimmed) |
| `correction` | `null`, or the search with its slips put right, in lower case |
| `correction.applied` | `true`: the typed words find nothing of their own and the products shown are those of `correction.query`: "Showing results for **basmati**". `false`: the typed words find products of their own, and another spelling finds far more: "Did you mean **flour**?", a link that searches for `correction.query` |
| `alternatives` | Only when nothing is found: up to three shorter searches that find something, each with `total`, the most products first. `basmati noodles` → `[{ "query": "basmati", "total": 18 }, { "query": "noodles", "total": 41 }]`. Empty when nothing similar exists |
| `packSize` | `null`, or the pack size the search names: `{ "key": "5kg", "label": "5 kg" }`. `key` has the form of the `packSize` filter |

When a correction is offered:

- A word the shop does not know at all, and a known word sounds the same or is one or two slips away: `applied: true`.
- A word that stands only in descriptions, or in very few products, while a word that sounds the same names at least five products and four times as many: `applied: false`. `flower` (in the description of a rose water) → "Did you mean flour?".
- A word the shop knows, the beginning of one, or a name from a synonym group is never corrected.

## 7. Other names of a thing (synonyms)

A search for one name of a group also finds the products that carry another name of it: `chickpeas`, `chana`, `chole`, `kichererbsen`, `garbanzo`.

- **Built in:** 127 groups in `src/modules/search/engine/synonyms.ts`: pulses, grains and flours, spices, vegetables, fruits and herbs, nuts and dried fruit, the pantry, snacks, sweets and drinks, in English, German and Indian names in Latin letters. They are vocabulary: none names a product or a brand. A developer changes them.
- **Of the admin:** groups kept in the panel (section 9), counted exactly like the built-in ones. For a name the built-in list lacks, or a word customers of this shop use.
- A name may be several words (`lady finger`, `black pepper`).
- Spellings that only differ in sound need no group (`jeera`, `jira`, `zeera`): the search hears them as one word.
- A product found by another name stands in group 5: after the products that carry the typed word itself.
- For **one** product, the field "Search keywords" of the product is the right place, not a group.

## 8. Shop API

### 8.1 `GET /v1/store/products` and `GET /v1/store/products/facets`

Listed in [catalogue.md](catalogue.md); the fields are in [store-api.md](../api/store-api.md), section 7. What a search changes:

| | |
| --- | --- |
| `q` | 2 to 80 characters, read as in section 4 |
| `sort` | New value `relevance`: the best answer first. It is what a search without `sort` (or with `recommended`) does already. Without `q` it means `recommended` |
| Answer | The same page as before, plus `search` (section 6). Without `q` there is no `search` field |
| Selected pack size | A product that offers the pack size of the search is shown as that size (`variantId`, `slug`, `displayName`, `pricing`, `ordering`, `image`), as with the `packSize` filter. A `packSize` filter, when sent, decides instead |
| Pack-size views | `variants_by_product` and `variants_by_size`: a product that offers the named size shows only the card of that size; the other products show all their cards |
| `page`, `limit`, `total` | As before; the order is the same on every page |
| Filters | `category`, `brand`, `tag`, `packSize`, `orderable`, prices, … narrow a search as they narrow any list |
| Facets | `GET /v1/store/products/facets?q=…` counts the products of the same search. It has no `search` field |

```text
GET /v1/store/products?q=Rice%205kg%20Daawat&view=product&limit=24
```

```json
{
  "items": [
    { "id": "66f3…", "variantId": "66f5…", "name": "Daawat Basmati Rice", "displayName": "Daawat Basmati Rice (5 kg)", "…": "the product entry of the list, unchanged" },
    { "id": "66f6…", "variantId": "66f7…", "name": "Daawat Sona Masoori Rice", "displayName": "Daawat Sona Masoori Rice (1 kg)", "…": "" }
  ],
  "page": 1,
  "limit": 24,
  "total": 2,
  "totalPages": 1,
  "view": "product",
  "search": {
    "query": "Rice 5kg Daawat",
    "correction": null,
    "alternatives": [],
    "packSize": { "key": "5kg", "label": "5 kg" }
  }
}
```

### 8.2 `GET /v1/store/search/suggest`

<!-- docs:routes /v1/store/search -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/search/suggest` | Public | What the search field shows while the customer types |

<!-- docs:end -->

One call for the dropdown of the search field, while the customer types. No sign-in.

| Query | Type | Meaning |
| --- | --- | --- |
| `q` | string, 2 to 80 characters, **required** | What was typed so far |
| `locale` | `en` \| `de` | The language of names and labels; left out, the language of the request |
| `limit` | 0 to 12, default 6 | Products to answer |
| `terms` | 0 to 10, default 5 | Search terms to answer at most |
| `categories` | 0 to 10, default 4 | Categories to answer at most |
| `brands` | 0 to 10, default 4 | Brands to answer at most |

The numbers are upper limits. **A kind with nothing relevant answers an empty list**; no brand or category is added to fill a row. `0` leaves a kind out.

```text
GET /v1/store/search/suggest?q=Poh&locale=en&limit=8&terms=6&categories=4&brands=4
```

```json
{
  "search": { "query": "Poh", "correction": null, "alternatives": [], "packSize": null },
  "terms": [
    { "text": "poha", "highlight": [[0, 3]] },
    { "text": "thin poha", "highlight": [[5, 8]] }
  ],
  "categories": [
    {
      "id": "66f0…",
      "slug": "poha-mamra-vermicelli",
      "name": "Poha, Mamra & Vermicelli",
      "parent": { "id": "66ef…", "slug": "snacks", "name": "Snacks" },
      "level": 2,
      "productCount": 31,
      "matchCount": 12,
      "highlight": [[0, 3]]
    }
  ],
  "brands": [],
  "products": {
    "items": [
      {
        "id": "66f3…",
        "variantId": "66f4…",
        "slug": "annam-thick-poha-1kg",
        "name": "Annam Thick Poha",
        "displayName": "Annam Thick Poha (1 kg)",
        "brand": "Annam",
        "…": "every field of a product entry of the list (pricing, ordering, image, variants, …)",
        "highlight": { "name": [[12, 15]], "brand": [] }
      }
    ],
    "total": 14
  }
}
```

| Field | Meaning |
| --- | --- |
| `search` | As in section 6 |
| `terms[]` | Searches the typed letters may become, the most common first: words and phrases from product names and search keywords that hold every typed word. In the language of `locale`. Choosing one searches for `text` |
| `categories[]` | Categories the search is about: named by the typed words, or holding a large share of the products found. `slug` opens the category page. `parent` is the category above it or `null`; `level` is 1 for a top category. `productCount`: products the shop offers in it and below it. `matchCount`: how many of the products found are among them |
| `brands[]` | Brands the search is about: named by the typed words, or carried by a large share of the products found. `name` goes into the `brand` filter of the list. `productCount`: how many of the products found carry it |
| `products.items[]` | The first `limit` products in the order of section 5, each the product entry of `GET /v1/store/products` (view `product`), shown as the pack size the search names where the product offers it |
| `products.total` | Every product the search finds: the number of the results page ("Show all 14 results") |
| `highlight` | The parts of a text that answer the search, as pairs `[start, end)` of character positions (`text.slice(start, end)`), in order, never overlapping. On a term: of `text`. On a category: of `name`. On a brand: of `name`. On a product: `highlight.name` of `name` (it fits `displayName` too, which begins with the name) and `highlight.brand` of `brand`. The beginning of a word is marked as far as it was typed; a word found by its sound or with a slip is marked whole; a product found by another name or by its description has no marks |

Errors: `400 VALIDATION_FAILED` (`q` missing, shorter than 2 or longer than 80 characters; a number outside its range; an unknown `locale` or parameter). `429` when the address sent more than the limit of the API (`THROTTLE_LIMIT_PER_MINUTE`, 120 a minute for all routes together).

## 9. Admin API: synonym groups

<!-- docs:routes /v1/admin/search -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/search/synonyms` | Admin: `catalog.read` | The synonym groups of the admin, and the built-in ones |
| POST | `/v1/admin/search/synonyms` | Admin: `catalog.manage` | Add a synonym group |
| PATCH | `/v1/admin/search/synonyms/{id}` | Admin: `catalog.manage` | Change a synonym group, or switch it on or off |
| DELETE | `/v1/admin/search/synonyms/{id}` | Admin: `catalog.manage` | Delete a synonym group |

<!-- docs:end -->

**Permissions:** `catalog.read` to see, `catalog.manage` to change. All routes need a signed-in admin.

| Call | Body | Answer |
| --- | --- | --- |
| `GET /v1/admin/search/synonyms` | | `{ items, builtIn }`: `items` are the groups of the admin, the newest first; `builtIn` are the groups of the API, `[{ terms }]`, for reading only |
| `POST /v1/admin/search/synonyms` | `{ terms, note?, isActive? }` | `201 { synonym }` |
| `PATCH /v1/admin/search/synonyms/{id}` | any of `terms`, `note` (an empty text removes it), `isActive` | `{ synonym }` |
| `DELETE /v1/admin/search/synonyms/{id}` | | `204` |

```json
{
  "id": "6760…",
  "terms": ["brinjal", "eggplant", "aubergine"],
  "note": "Customers ask for it by all three names",
  "isActive": true,
  "createdAt": "2026-12-14T09:00:00.000Z",
  "updatedAt": "2026-12-14T09:00:00.000Z"
}
```

Rules:

- `terms`: 2 to 20 names, each 2 to 60 characters. A name may be several words. They are kept trimmed, in lower case, with single spaces, and each once (`Poha` and `poha ` are one name).
- `note`: up to 200 characters, for the admin only.
- `isActive: false` keeps the group in the list and switches it off for the search.
- A change counts in the shop within `SEARCH_INDEX_REFRESH_SECONDS` (10 seconds unless set otherwise).
- A group works in every direction: each name finds the products of every other name.

Errors: `400 VALIDATION_FAILED` (fewer than 2 or more than 20 names, a name too short or too long); `400 SEARCH_SYNONYM_INVALID` (a name without a letter or digit, `details.term`; or fewer than two different names are left); `404 SEARCH_SYNONYM_NOT_FOUND`.

## 10. What the shop does

The [prompt for the retail website](../integration/prompts/retail-website-search.md) is the brief. The rules behind it:

1. **The dropdown calls `GET /v1/store/search/suggest`**, one request per pause in typing, in place of the list call and the facets call it sends today. It shows `terms`, `categories`, `brands` and `products.items` as they come, in the order they come. The shop no longer works out terms, categories or brands in the browser.
2. **Ask for as many entries as the dropdown shows** (`limit`, `terms`, `categories`, `brands`). A section with an empty list is not rendered: no heading, no placeholder.
3. **Wait and cancel.** Call after a pause of 150 to 250 ms, from 2 characters on; cancel the request that is still running when a new one starts (`AbortController`), and ignore an answer that is not for the text now in the field.
4. **The field belongs to the customer.** The text in the field changes only when the customer types, clears it or chooses an entry. An answer of the API, a correction or the address of the page never writes into the field while it has the focus.
5. **Mark the matches** with `highlight` (a `<mark>` or the bold style the shop has). Do not search the text for the typed letters in the browser: a word found by its sound has no letters in common with them.
6. **Corrections.** `correction.applied: true`: a line "Showing results for **basmati**" above the products. `applied: false`: a line "Did you mean **flour**?" whose link searches for `correction.query`. `alternatives` when nothing is found: "No results for "…". Try: basmati (18), noodles (41)".
7. **The results page** calls `GET /v1/store/products?q=…` as before, without `sort` (the best answer first), and shows the same lines from `search`. A sort chosen by the customer is sent as before; "Relevance" is `sort=relevance`.
8. **Keyboard and screen readers:** the pattern of a combobox with a list (`role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`; arrow keys move through all entries of all sections, Enter opens the entry or searches, Escape closes and keeps the text).

### Testing in the shop

| Type | Expect |
| --- | --- |
| `Basmti` | Basmati rice; "Showing results for basmati" |
| `Ashir` | Aashirvaad products; the brand Aashirvaad |
| `Magi` | Maggi products first |
| `Chickpeas`, `Kichererbsen` | Chana and chickpea products |
| `Tuwar Dal` | Toor Dal; "Showing results for toor dal" |
| `Hald` | Haldiram's products; the brand Haldiram's |
| `Rice 5kg Daawat` | Daawat rice, those with 5 kg first and shown as 5 kg |
| `Poh` | The term "poha", poha products, the poha category |
| `Flower` | "Did you mean flour?" |
| `basmati chips` | No results, with other searches to try |
| `xyzqq` | No results, no suggestion |
| Typing fast, deleting, typing again | No letter disappears; the list always fits the text in the field |

## 11. What the admin panel does

The [prompt for the admin panel](../integration/prompts/admin-panel-search-synonyms.md) is the brief: one page "Search synonyms" under the catalogue, with the groups of the admin (add, change, switch on or off, delete) and the built-in groups to read. The product search of the panel (`GET /v1/admin/products?q=`) is unchanged: it finds by the beginning of words, as before.

## 12. Configuration and going live

| | |
| --- | --- |
| `SEARCH_INDEX_REFRESH_SECONDS` | Default 10, 0 to 600. How long the search answers from its index before it asks the database what changed. 0 asks at every search (the tests use it) |
| New index | `products { updatedAt: -1 }`: run `npm run db:indexes` once in production, where indexes are not created at start |
| Memory | The index and the texts it is built from live in the memory of the API: some megabytes for some thousand products (an estimate; not measured on the server) |

## 13. Code map

<!-- docs:files src/modules/search -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/search/admin-search.controller.ts` | Controller | The names the search of the shop treats as one. |
| `src/modules/search/search-index.service.ts` | Service | Keeps the index of the search in memory and in step with the catalogue. |
| `src/modules/search/search-synonym.schema.ts` | Schema | Names for one thing that the admin added to the search. |
| `src/modules/search/search-synonyms.service.ts` | Service | The synonym groups the admin keeps for the search of the shop. |
| `src/modules/search/search.module.ts` | Module | The search of the shop. |
| `src/modules/search/search.service.ts` | Service | The search of the shop. |
| `src/modules/search/dto/search.dto.ts` | Requests | The query of `GET /store/search/suggest`. |
| `src/modules/search/engine/search-engine.spec.ts` | Unit tests | 34 tests |
| `src/modules/search/engine/search-engine.ts` | Rules and helpers | What a search finds and in which order. |
| `src/modules/search/engine/search-index.ts` | Rules and helpers | The catalogue as the search reads it. |
| `src/modules/search/engine/synonyms.ts` | Rules and helpers | The names one food goes by, in English, German and the Indian names as they are written in Latin letters. |
| `src/modules/search/engine/text.ts` | Rules and helpers | How the search reads text. |

<!-- docs:end -->
