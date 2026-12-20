# Homepage management (sections)

The homepage of the shop as the admin arranges it: any number of sections of products, categories or brands, each picked by hand or following the catalogue by itself, in an order the admin sets, with a switch and an optional period per section and one switch for the whole page.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-12-19; the display layout of a section since 2026-12-20 |
| **Code** | `src/modules/homepage` |
| **Collection** | `homepageSections`; the switch is the setting `homepage` |
| **Permissions** | `catalog.read`, `catalog.manage` |
| **Admin panel** | Built ([prompt](../integration/prompts/admin-panel-homepage-management.md)); the display layout is to follow ([prompt](../integration/prompts/admin-panel-homepage-layout-and-footer.md)) |
| **Retail website** | Built ([prompt](../integration/prompts/retail-website-homepage-sections.md)); the display layout is to follow ([prompt](../integration/prompts/retail-website-homepage-layout-and-footer.md)) |
| **Tests** | `test/homepage.e2e-spec.ts`, `src/modules/homepage/homepage-rules.spec.ts` |

## 1. The model

### 1.1 The switch of the page

The setting `homepage.enabled` decides what the shop shows. It starts **off**.

| `enabled` | The shop shows |
| --- | --- |
| `false` (the start) | Its built-in homepage, whatever the sections say. The admin arranges and previews the new page meanwhile; no customer sees it |
| `true` | The live sections. While none is live or has anything to show, again the built-in homepage |

So the homepage the shop has today stays until the new one is ready, and switching off brings it back at any time.

### 1.2 A section

| Field | Meaning |
| --- | --- |
| `title` | The heading, `{ en, de? }`. English is required; German falls back to English |
| `type` | What the section shows: `products`, `categories` or `brands`. Fixed when the section is created |
| `source` | Where the content comes from: `manual` (what the admin picked) or a source that follows the catalogue (section 1.3) |
| `items` | What the admin picked, in the admin's order. Read while `source` is `manual`; kept while it is not, so that switching back loses nothing |
| `categoryId` | The category of the source `category` |
| `salesPeriodDays` | The days of sales the source `bestsellers` counts, 1 to 365, default 30 |
| `maxItems` | The most entries the shop shows, 1 to 100, default 8 |
| `displayLayout` | How the shop lays the entries out: `horizontal_scroll` (default) or `full_grid` (section 1.4) |
| `hideSoldOut` | `true`: products that cannot be ordered at the moment are left out. `false` (default): they are shown as every list of the shop shows them, marked as sold out |
| `showSeeAll`, `seeAllUrl` | Whether the section offers "See all", and where it leads: a path of the shop (`/categories/rice`) or an `https://` address. Without an address: the list behind the section (section 4.2) |
| `isActive` | The switch of the section. A new section starts switched off unless the request says otherwise |
| `sortOrder` | The place on the page, 0 first |
| `startsAt`, `endsAt` | Optional period (ISO 8601 instants, compared in UTC); outside it the section is not shown |
| `status` | Computed for the admin: `live`, `inactive`, `scheduled` (start in the future), `expired` (end in the past) |

An entry of `items` names one thing and copies nothing:

| Type of the section | An entry | Shown as |
| --- | --- | --- |
| `products` | `{ productId }` | The product as the pack size that stands for it (the smallest one in stock), which follows the stock |
| `products` | `{ productId, variantId }` | The product as exactly that pack size |
| `categories` | `{ categoryId }` | The category, at any level of the tree |
| `brands` | `{ brand }` | The brand, by the name the products carry |

Names, prices, discounts, pictures and stock are read from the catalogue every time the page is put together. Nothing of them is stored with a section.

At most 100 sections can be kept and 100 entries per section: guards against a runaway list, not business rules.

### 1.3 Sources

| Type | `source` | The section shows | Order |
| --- | --- | --- | --- |
| `products` | `manual` | The picked products and pack sizes | The admin's |
| `products` | `bestsellers` | The products that sold most units in the last `salesPeriodDays` days. An order counts from the moment it was paid, and not when it was cancelled | Most units first |
| `products` | `deals` | The products with a reduced pack size, each as its most reduced pack size | Largest reduction first |
| `products` | `new_arrivals` | The products added last | Newest first |
| `products` | `featured` | The products marked as featured (`isFeatured`) | The shop's (categories in display order, then positions) |
| `products` | `category` | The products of `categoryId` and its sub-categories, exactly as the page of the category lists them, in the view of the category (by default one card per pack size, in rounds) | The shop's |
| `categories` | `manual` | The picked categories | The admin's |
| `categories` | `main` | Every main category the shop shows that holds a product | The shop's |
| `categories` | `all` | Every category the shop shows that holds a product, sub-categories after their parent | The shop's |
| `brands` | `manual` | The picked brands | The admin's |

A source that does not fit the type is refused with `400 HOMEPAGE_SECTION_INVALID`.

### 1.4 The display layout

Each section carries `displayLayout`, chosen by the admin for that section alone. Every type (products, categories, brands) and every source takes both values.

| `displayLayout` | Name in the panel | The shop shows |
| --- | --- | --- |
| `horizontal_scroll` (default) | Horizontal Scroll | One row that moves sideways: an arrow moves it by **one card** per click, it scrolls smoothly and follows a finger on a touch screen |
| `full_grid` | Full Grid | Every item of the section at once, in a grid of as many rows as they need, that follows the width of the screen. No sideways scrolling and no arrows. Cards of one size, with the same spacing and alignment in every row |

- **Only the layout changes.** Which items a section shows, their order and their number (`maxItems`) are decided as before and are the same in both layouts: a grid shows the same items the row would. `hideSoldOut`, "See all", the switch, the period and the place on the page work as before.
- **A section stored before 2026-12-20 carries no layout and is `horizontal_scroll`**, which is how the shop showed every section until then. Nothing is written to such a section: the value is filled in when it is read.
- **How it looks is the shop's.** The API stores the choice and answers it; the number of columns, the width of a card and the movement of the row are the website's design.
- A request with another value answers `400 VALIDATION_FAILED`.

The examples of the brief map like this: Top Categories → `categories` + `manual`; Bestsellers → `products` + `manual` or `bestsellers`; Deals & Offers → `products` + `manual` or `deals`; See All Categories → `categories` + `all`; New Arrivals → `products` + `manual` or `new_arrivals`; Featured Brands → `brands` + `manual`; Trending, Recommended and any custom section → `manual`. The sources `featured` and `category` rebuild the two product rows of the built-in homepage ("Popular right now" and one row per category).

## 2. What the shop shows of a section

The rules are those of every list of the shop; the homepage adds none of its own.

| Case | What happens |
| --- | --- |
| A product was deleted, is not `active`, has no pack size switched on, or sits in a hidden category | Left out. The entry stays stored and the panel is told why (`issue`, section 3.3) |
| A picked pack size was deleted or switched off | Left out. The other pack sizes of the product are not shown in its place |
| A product or pack size is sold out, or switched to "not available" | Shown with `ordering.canOrder: false` and the reason, as in the product lists. Left out when the section has `hideSoldOut` |
| The purchase check holds a product back (see [catalogue](catalogue.md)) | As sold out: shown as not for sale, or left out with `hideSoldOut` |
| A category is hidden, or below a hidden one, or deleted | Left out |
| A picked category holds no product | Shown: the admin chose it. The sources `main` and `all` leave empty categories out |
| The shop offers no product of a brand | Left out |
| Two entries would show the same pack size | Shown once, at the first place |
| More entries than `maxItems` can be shown | The first `maxItems` that can be shown; an entry that is left out for another reason does not use up a place |
| A section has nothing to show | Left out of the shop's answer: the page never shows an empty heading |
| The section is switched off, not yet started or over | Left out |

**Worked example, a manual section with `maxItems: 3`.** Picked in this order: A (active), B (draft), C (sold out), D (active), E (active). With `hideSoldOut: false` the shop shows A, C, D: B is not offered, C counts, E is over the limit. With `hideSoldOut: true` it shows A, D, E.

**Worked example, bestsellers.** In the last 30 days the paid orders held 5 packs of chevdo, 3 of thepla, and 1 + 4 of basmati rice, the 4 in an order paid ten days ago. With `salesPeriodDays: 30` the order is basmati (5), chevdo (5), thepla (3); with `7` it is chevdo (5), thepla (3), basmati (1). Units of all pack sizes of a product count together, and the card shows the pack size that stands for the product. While nothing was sold in the period the section has nothing to show.

**Brands have no picture.** A brand is a text on a product. The answer carries, as `image`, a picture of one product of the brand (the first in the shop's order that has one), or `null`. A logo per brand would need brands as records of their own, which the catalogue does not have.

## 3. Admin API

<!-- docs:routes /v1/admin/homepage -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/homepage` | Admin: `catalog.read` | The switch of the homepage and all its sections in display order |
| PUT | `/v1/admin/homepage/status` | Admin: `catalog.manage` | Switch the homepage of the shop on or off |
| GET | `/v1/admin/homepage/preview` | Admin: `catalog.read` | The homepage as the shop would show it |
| GET | `/v1/admin/homepage/brands` | Admin: `catalog.read` | The brands of the catalogue |
| POST | `/v1/admin/homepage/sections` | Admin: `catalog.manage` | Create a section |
| PUT | `/v1/admin/homepage/sections/order` | Admin: `catalog.manage` | Set the order of all sections |
| GET | `/v1/admin/homepage/sections/{id}` | Admin: `catalog.read` | One section with its entries |
| PATCH | `/v1/admin/homepage/sections/{id}` | Admin: `catalog.manage` | Change title, source, limit, "See all", switch or period of a section |
| PUT | `/v1/admin/homepage/sections/{id}/items` | Admin: `catalog.manage` | Set the entries of a section and their order |
| DELETE | `/v1/admin/homepage/sections/{id}` | Admin: `catalog.manage` | Delete a section |

<!-- docs:end -->

All under `/v1/admin/homepage`, admin session required. Reading needs `catalog.read`, writing `catalog.manage`: the permissions of the banners, so every role that manages the catalogue manages the homepage and no role has to be changed.

Products and categories to pick from are read with the calls the panel has: `GET /v1/admin/products` (search, with `variants` per product) and `GET /v1/admin/categories`. Brands come from `GET /v1/admin/homepage/brands`.

### 3.1 The section object

```json
{
  "id": "6764…",
  "title": { "en": "Trending now", "de": "Jetzt im Trend" },
  "type": "products",
  "source": "manual",
  "items": [
    { "productId": "66f1…", "variantId": "66f2…" },
    { "productId": "66f5…", "variantId": null }
  ],
  "itemCount": 2,
  "categoryId": null,
  "salesPeriodDays": 30,
  "maxItems": 8,
  "displayLayout": "horizontal_scroll",
  "hideSoldOut": false,
  "showSeeAll": true,
  "seeAllUrl": null,
  "isActive": true,
  "status": "live",
  "sortOrder": 0,
  "startsAt": null,
  "endsAt": null,
  "createdAt": "2026-12-19T09:00:00.000Z",
  "updatedAt": "2026-12-19T09:05:00.000Z"
}
```

`items` of a categories section are `{ "categoryId" }`, of a brands section `{ "brand" }`. `status` says whether the shop would show the section right now; it reaches the shop once the homepage is switched on.

### 3.2 `GET /v1/admin/homepage`

The switch and every section in display order: `{ "enabled": false, "sections": [ …section objects… ] }`.

### `PUT /v1/admin/homepage/status`

`{ "enabled": true }` switches the homepage of the shop on, `false` off. **Success:** `200 { "enabled": true }`.

### `GET /v1/admin/homepage/preview`

The homepage as the shop would show it, read at the moment of the call and never from a kept answer. Query: `locale` (`en` default, `de`), `scope` (`all` default, `live`).

- `scope=all`: every section whatever its switch and period, also the ones with nothing to show (with `items: []`), so that a page can be judged before it goes live.
- `scope=live`: what customers get once the homepage is switched on.

`{ "enabled": false, "sections": [ … ] }`: each section as in section 4.1, plus `status`.

### `GET /v1/admin/homepage/brands`

Every brand a product names, by name: `{ "items": [ { "name": "Balaji", "productCount": 12 } ] }`. `productCount` counts every product of the catalogue, whatever its status.

### `POST /v1/admin/homepage/sections`

```json
{
  "title": { "en": "Deals & Offers", "de": "Angebote" },
  "type": "products",
  "source": "deals",
  "maxItems": 12,
  "displayLayout": "full_grid",
  "showSeeAll": true
}
```

| Field | Rules |
| --- | --- |
| `title` | required; `en` 1 to 160 characters, `de` optional |
| `type` | required: `products`, `categories`, `brands` |
| `source` | default `manual`; must fit the type (section 1.3) |
| `items` | optional, at most 100; every entry of the kind the type shows, none twice, all in the catalogue |
| `categoryId` | required with `source: "category"` |
| `salesPeriodDays` | integer 1 to 365, default 30 |
| `maxItems` | integer 1 to 100, default 8 |
| `displayLayout` | `horizontal_scroll` (default) or `full_grid`; every type takes both |
| `hideSoldOut`, `showSeeAll`, `isActive` | booleans, default `false` |
| `seeAllUrl` | a path starting with one `/`, or an `https://` address; no spaces; at most 2000 characters. `http://`, `javascript:` and `//host` are refused |
| `startsAt`, `endsAt` | ISO 8601 instants; the end must come after the start |

The section starts last in the order. **Success:** `201 { "section": { … } }` (with `entries`, section 3.3). **Errors:** `400 VALIDATION_FAILED`, `400 HOMEPAGE_SECTION_INVALID` (`details: { type, source }` or `{ source, categoryId }`), `400 HOMEPAGE_ITEMS_INVALID` (below), `400 HOMEPAGE_SCHEDULE_INVALID`, `400 HOMEPAGE_SECTION_LIMIT_REACHED` (`details: { maximum: 100 }`).

`HOMEPAGE_ITEMS_INVALID` carries the reason in `details`:

| `details` | Meaning |
| --- | --- |
| `{ "reason": "wrong_kind", "index": 2 }` | The entry at that place names something else than the type shows, or more than one thing |
| `{ "reason": "duplicate", "index": 3 }` | The entry at that place is in the list already |
| `{ "reason": "unknown", "items": [ … ] }` | These entries name a product, pack size, category or brand the catalogue does not have. A pack size must belong to its product |

A product of any status can be picked: a draft is simply not shown until it is active.

### 3.3 `GET /v1/admin/homepage/sections/{id}`

`{ "section": { … } }`: the section object plus `entries`, the picked items in their order with what they name and what the shop makes of them:

```json
"entries": [
  {
    "productId": "66f1…",
    "variantId": "66f2…",
    "product": { "…": "as GET /v1/admin/products answers it" },
    "shown": true,
    "issue": null
  },
  { "productId": "66f5…", "variantId": null, "product": null, "shown": false, "issue": "deleted" }
]
```

| Type | An entry |
| --- | --- |
| `products` | `{ productId, variantId, product, shown, issue }`; `product` as `GET /v1/admin/products` answers it, `null` when it was deleted |
| `categories` | `{ categoryId, category, shown, issue }`; `category` as `GET /v1/admin/categories` answers it, `null` when it was deleted |
| `brands` | `{ brand, productCount, shown, issue }`; `productCount` counts the products of the brand the shop offers |

`shown` says whether the shop shows the entry at the moment, `issue` what is the matter with it. Both are told for a manual section; an automatic one does not read its entries.

| `issue` | Meaning | `shown` |
| --- | --- | --- |
| `null` | Nothing | `true` |
| `sold_out`, `product_unavailable` | It cannot be ordered at the moment | `true`, or `false` with `hideSoldOut` |
| `deleted` | The product or category is gone | `false` |
| `inactive` | The product is a draft or archived | `false` |
| `category_hidden` | The category, or the category of the product, is hidden | `false` |
| `not_offered` | The product has no pack size switched on | `false` |
| `pack_size_deleted`, `pack_size_disabled` | The picked pack size is gone or switched off | `false` |
| `duplicate` | An earlier entry shows the same pack size | `false` |
| `no_products` | The shop offers no product of the brand | `false` |
| `over_limit` | The section shows its `maxItems` entries before this one | `false` |

**Errors:** `404 HOMEPAGE_SECTION_NOT_FOUND`.

### `PATCH /v1/admin/homepage/sections/{id}`

Any of the fields of the creation but `type` and `items`; the others stay. `null` removes `categoryId`, `seeAllUrl`, `startsAt` or `endsAt`. **Success:** `200 { "section": { … } }`. **Errors:** `400 VALIDATION_FAILED` (also for `type`), `400 HOMEPAGE_SECTION_INVALID`, `400 HOMEPAGE_SCHEDULE_INVALID`, `404 HOMEPAGE_SECTION_NOT_FOUND`.

### `PUT /v1/admin/homepage/sections/{id}/items`

`{ "items": [ … ] }`: **every** entry of the section, in display order. Adding, removing and moving an entry are all this call; an empty list removes all. **Success:** `200 { "section": { … } }`. **Errors:** `400 HOMEPAGE_ITEMS_INVALID`, `404 HOMEPAGE_SECTION_NOT_FOUND`.

### `PUT /v1/admin/homepage/sections/order`

`{ "orderedIds": ["6764…", "6765…", …] }`: **every** section exactly once, in the new order. **Success:** `204`. **Errors:** `400 HOMEPAGE_ORDER_INVALID` (`details: { expected: [ids] }`).

### `DELETE /v1/admin/homepage/sections/{id}`

**Success:** `204`. **Errors:** `404 HOMEPAGE_SECTION_NOT_FOUND`. Nothing of the catalogue is touched.

### Panel workflow

1. Page "Homepage" under the catalogue: the switch of the page (`PUT …/status`) with the sentence "Off: the shop shows its built-in homepage", and the sections from `GET /v1/admin/homepage` as a list that is dragged into order (`PUT …/sections/order` with all ids after a drop). Per row: title, type and source, `status` as a badge, the switch `isActive`, edit and delete.
2. "New section": title in both languages, type, source (only the ones of the type), the fields of the source (`categoryId`, `salesPeriodDays`), `maxItems`, "Display layout" with the two choices "Horizontal Scroll" (`horizontal_scroll`, preselected) and "Full Grid" (`full_grid`), `hideSoldOut`, "See all" with an optional address, the period. The layout is sent with the other fields of the form (`POST …/sections`, `PATCH …/sections/{id}`); the row of the list may show it beside type and source.
3. Entries of a manual section: a picker over the existing lists (products with their pack sizes, categories, brands), the picked entries as a list that is dragged into order, each with `issue` as a note and removed with one click. Every change sends the whole list with `PUT …/items`.
4. Preview: `GET …/preview?locale=…` rendered as the shop would, sections that are not live marked with their `status`.

## 4. Public API

<!-- docs:routes /v1/store/homepage -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/homepage` | Public | The sections of the homepage, in display order |

<!-- docs:end -->

### 4.1 `GET /v1/store/homepage`

No authentication. `?locale=en|de`, else `Accept-Language`. `Cache-Control: public, max-age=60`.

```json
{
  "enabled": true,
  "sections": [
    {
      "id": "6764…",
      "type": "categories",
      "source": "manual",
      "title": "Top Categories",
      "displayLayout": "full_grid",
      "seeAll": { "linkUrl": null, "isExternal": false, "target": "categories" },
      "category": null,
      "items": [ { "…": "a category as GET /v1/store/categories answers it, without children" } ]
    },
    {
      "id": "6765…",
      "type": "products",
      "source": "category",
      "title": "Rice",
      "displayLayout": "horizontal_scroll",
      "seeAll": { "linkUrl": null, "isExternal": false, "target": "category" },
      "category": { "id": "66a1…", "slug": "rice", "name": "Rice" },
      "items": [ { "…": "a product as GET /v1/store/products answers it" } ]
    },
    {
      "id": "6766…",
      "type": "brands",
      "source": "manual",
      "title": "Featured Brands",
      "displayLayout": "horizontal_scroll",
      "seeAll": null,
      "category": null,
      "items": [
        {
          "name": "Balaji",
          "productCount": 12,
          "image": { "id": "66f4…", "url": "https://cdn.radhefoods.de/…/large.webp", "sizes": { "…": "…" }, "alt": "Balaji" }
        }
      ]
    }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `enabled` | `false`: the homepage is switched off and `sections` is empty |
| `sections` | The sections that are live and have something to show, in the order to show them |
| `type`, `source` | As in section 1; `source` is for the shop's choice of a layout, the items are ready |
| `title` | In the language of the answer |
| `displayLayout` | `horizontal_scroll`: one row that moves sideways, with arrows. `full_grid`: every item at once in rows, without arrows (section 1.4). Always present |
| `seeAll` | `null`: no "See all". Otherwise where it leads (section 4.2) |
| `category` | The category of a `category` section, `{ id, slug, name }`; else `null` |
| `items` | In the order to show them, never more than `maxItems`. Products exactly as an entry of `GET /v1/store/products` (with `variantId`, `pricing`, `ordering`, `image`, `variants`); categories as an entry of `GET /v1/store/categories` without `children`; brands as `{ name, productCount, image }` |

**While `enabled` is `false` or `sections` is empty, the shop shows its built-in homepage.** That is the rule that keeps the page of today until the new one is ready, and that never leaves the homepage empty.

No buying cost, margin, price rule or admin field is part of the answer: a product is answered by the same view as in the product lists.

### 4.2 "See all"

`seeAll` is `null` or `{ linkUrl, isExternal, target }`.

- With `linkUrl`: the address the admin named. `isExternal: false` is a path of the shop, to be turned into a link of the page's language as the `linkUrl` of a banner is; `isExternal: true` is an `https://` address for a new tab.
- Without `linkUrl`: the list `target` names. The shop knows its own addresses, so it builds the link:

| `target` | Leads to |
| --- | --- |
| `products` | The list of all products |
| `deals` | The list of all products, filtered to reduced ones (`onSale`) |
| `new_arrivals` | The list of all products, sorted `newest` |
| `category` | The page of `category.slug`. Without `category` (it was hidden meanwhile) the section has no items and is not answered |
| `categories` | The page of all categories |

A brand leads to the product list filtered by it: `brand=<name>`.

### Shop workflow

1. Read `GET /v1/store/homepage` on the server with the other reads of the homepage, cached like the catalogue. If the call fails, treat it as `{ "enabled": false, "sections": [] }`.
2. `enabled` false or no section: render the built-in homepage as today, unchanged.
3. Otherwise render, between the hero (the banners, unchanged) and the reviews (unchanged), one region per section in the order given: the `title` as the heading, "See all" when `seeAll` is not `null`, and the `items` in their order. Render every item of the answer: the limit and the order are applied already. Do not sort, filter, cut or fill up.
4. By `displayLayout`: `horizontal_scroll` as the row the shop has, `full_grid` as a grid of all items (section 1.4). A value the shop does not know is laid out as `horizontal_scroll`.
5. By `type`: `products` with the product card of the lists (the card of `variantId`: an item is the same object as in `GET /v1/store/products`); `categories` with the category card; `brands` with a tile of `image` (or the placeholder) and `name`, linked to the product list filtered by the brand.
6. The built-in rows are not rendered beside the sections: once the page is switched on, the sections are the page.
7. Nothing of a section is asked for again in the browser: a section has no further pages.

## 5. Kept answers

The shop's answer is put together from a handful of reads: the sections, the categories, one read for the products of all manual sections, one per automatic section, one for the brands, and for bestsellers one over the paid orders of the period. It is kept in memory per language and given again only while nothing it was made from has changed.

| What changes | How the kept answer ends |
| --- | --- |
| A section is created, changed, reordered or deleted; the homepage is switched | Before every answer the sections and the switch are read: a different list makes a new answer |
| A product changes: text, price, reduction, picture, stock, status, a new or deleted product | The moment of the latest change of any product and the number of products are read before every answer |
| A category changes, is hidden, reordered or deleted | The categories are read before every answer |
| The purchase check is switched | Read before every answer |
| A section begins or ends by its period | The answer is kept until that moment at most |
| Paid orders move the bestsellers | The answer is kept for 60 seconds at most |

Nothing has to be told to the cache and nothing is shared between instances of the API: every instance asks the database, so a change made through one is seen by all at their next answer. A stale answer never shows what the shop no longer offers for longer than those 60 seconds, and in practice not at all, because selling a pack changes its product.

The admin's preview and the entries of a section are never kept.

The retail website keeps the answers of the catalogue for five minutes under its tag `catalogue`; the homepage answer belongs under the same tag.

## 6. Going live without a gap

1. Deploy the API. Nothing changes: the switch is off, `GET /v1/store/homepage` answers `{ "enabled": false, "sections": [] }`.
2. Release the panel and the website. The website asks the new endpoint and, with that answer, shows its built-in homepage.
3. Arrange the sections in the panel, switch each on, look at the preview.
4. Switch the homepage on. The website shows the sections from its next read.
5. To go back: switch the homepage off.

The display layout (2026-12-20) goes live the same way: a section stored before it carries no layout and is answered as `horizontal_scroll`, which is what the shop shows today, so the API can be deployed first and nothing is written to a stored section.

No data is migrated and no record of the catalogue is changed. The collection `homepageSections` comes into being with the first section. `npm run db:indexes` creates its one index (the order of the page); a list of at most 100 sections is sorted fast without it, so nothing waits for that command.

## 7. Not built

- Brand logos, a text or a picture per section, and other section types (banners, reviews, free text). The carousel above the sections stays the [banners](banners.md); the reviews of the built-in homepage are the shop's own region.
- A section per customer ("recommended for you", "recently viewed"): every visitor gets the same page.
- Different pages for phones and desktops, or per language beyond the title.

## 8. Code map

<!-- docs:files src/modules/homepage -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/homepage/admin-homepage.controller.ts` | Controller | 10 routes under `/v1/admin/homepage`. |
| `src/modules/homepage/homepage-content.service.ts` | Service | Puts the homepage together. |
| `src/modules/homepage/homepage-rules.spec.ts` | Unit tests | 9 tests |
| `src/modules/homepage/homepage-rules.ts` | Rules and helpers | The rules of the homepage sections that need no database. |
| `src/modules/homepage/homepage-section.schema.ts` | Schema | One entry the admin picked for a section. |
| `src/modules/homepage/homepage-sections.service.ts` | Service | The sections of the homepage as the admin keeps them, and the switch that shows them in the shop. |
| `src/modules/homepage/homepage.module.ts` | Module | The homepage of the shop as the admin arranges it. |
| `src/modules/homepage/store-homepage.controller.ts` | Controller | The sections of the homepage. |
| `src/modules/homepage/dto/homepage.dto.ts` | Requests | One entry of a section. |

<!-- docs:end -->
