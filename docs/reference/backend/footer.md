# Footer settings (social media links, contact, opening times)

What the footer of the shop shows about the company, as the admin sets it in the panel: the profiles on other sites, the opening times, and the name, email address, phone number and address of the company. The shop reads all of it from the API, so a change in the panel reaches the website without a release.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-12-20 |
| **Code** | `src/modules/settings` (`footer-settings.ts`, `dto/footer-settings.dto.ts`, the controller) |
| **Collection** | `settings`: the key `footer`, and four fields of the key `company` |
| **Permissions** | `settings.read`, `settings.manage` |
| **Admin panel** | Not started: the section "Footer Settings" of the Shop Settings ([prompt](../integration/prompts/admin-panel-homepage-layout-and-footer.md)) |
| **Retail website** | Not started: the footer still shows the values written into the website ([prompt](../integration/prompts/retail-website-homepage-layout-and-footer.md)) |
| **Tests** | `test/footer-settings.e2e-spec.ts` |

How settings behave in general (one document per key, defaults, no cache) is in [settings](settings.md).

## 1. What is kept where

| What the footer shows | Kept in | Why there |
| --- | --- | --- |
| Company name, email address, phone number, address | The setting `company`: `name`, `email`, `phone`, `addressLines` | The company details exist already (invoices and emails name the seller with them). The footer shows the same record, so a company has one name, one address, one email address and one phone number, typed in one place |
| Opening days, opening hours | The setting `footer`: `openingDays`, `openingHours` | New |
| Social media links | The setting `footer`: `socialLinks` | New |

**One record, two pages.** The four company fields can be saved from the footer page (`PUT /v1/admin/settings/footer`, part `company`) and from the company page (`PUT /v1/admin/settings/company`). Both write the same record. So:

- A change of the name, address, email address or phone number on the footer page is also what **new invoices, the emails of the shop and quotations** name from then on. An invoice that was issued keeps the seller it was issued with.
- The footer page changes only those four fields. The VAT id, tax number, register entry, website, logo and invoice footer stay what they are.
- The rules of the company page apply: at least one address line and an email address, because invoices need them (`company.missingForInvoices`).

### 1.1 Social media links

- The sites are `instagram`, `facebook`, `x` (X, formerly Twitter) and `reddit`. The website draws the mark of each site itself, so a further site needs its mark there and its name here before it can be saved.
- Each site once at most; `url` is an `https://` address of at most 2000 characters; `isActive` says whether the shop shows the button.
- The list is saved as a whole, in display order. Adding, editing, removing, reordering, switching on and off are all one call with the new list. A site that is left out of the list is removed.
- **The shop is answered only the links that are switched on**, in that order. An empty answer shows no row of buttons.

### 1.2 Opening times

- Two short texts: `openingDays` ("Monday to Friday") and `openingHours` ("9:00 to 17:00"), each in English and, optionally, German. German falls back to English. 1 to 120 characters.
- `null` states none. The shop shows the two texts in one row, separated by a comma, and no row when both are `null`.
- They are texts and not a timetable: the admin words them, in both languages, as customers are to read them.

### 1.3 Phone number, address, country

- `phone` is the number as it is printed, at most 40 characters. For a link that dials it, the shop drops everything but the digits and a leading `+`. `null`: the company states none, and the shop shows no row.
- `addressLines` are the street, and the postcode with the city, one line each, **without the country**: the same lines an invoice prints. The website adds the country in the language of the page from its own texts.

## 2. Defaults: nothing changes on the first day

Until the admin saves the footer page, the setting `footer` has its default, which is what the footer of the website showed on 2026-12-20:

| Part | Default |
| --- | --- |
| `socialLinks` | Instagram, Facebook, X and Reddit with the addresses of the website, all switched on, in that order |
| `openingDays` | "Monday to Friday" / "Montag bis Freitag" |
| `openingHours` | "9:00 to 17:00" / "9:00 bis 17:00 Uhr" |

Reading never writes: the default becomes a stored record with the first save. The company fields have no default of their own: they are whatever the company details hold.

**Two points to look at before the website reads the footer from the API**, because on 2026-12-20 the website showed values the company details of the live shop did not hold:

| Field | The website showed | The company details hold | What to do |
| --- | --- | --- | --- |
| Phone number | A number | None | Type the number into the footer page (or the company page). Until then the API answers `phone: null`. From then on new invoices, emails and quotations print it as well |
| Street line | Without a comma before the house number | With a comma before the house number | Correct the line on either page, if the comma is not meant. The invoices print the same line |

## 3. Admin API

The routes are part of the settings ([settings](settings.md#4-api)).

### `GET /v1/admin/settings`

**Permission:** `settings.read`. The answer has, besides the other settings, `company` (as before) and:

```json
"footer": {
  "socialLinks": [
    { "network": "instagram", "url": "https://www.instagram.com/radhefoods.de/", "isActive": true },
    { "network": "facebook", "url": "https://www.facebook.com/profile.php?id=61594678580069", "isActive": true },
    { "network": "x", "url": "https://x.com/radhefoods_de", "isActive": false },
    { "network": "reddit", "url": "https://www.reddit.com/user/radhefoods/", "isActive": true }
  ],
  "openingDays": { "en": "Monday to Friday", "de": "Montag bis Freitag" },
  "openingHours": { "en": "9:00 to 17:00", "de": null }
}
```

`socialLinks` holds every link, switched on or not, in display order. `openingDays` and `openingHours` are `null` or `{ en, de }`, with `de: null` while no German text was typed. The four company fields of the footer are `company.name`, `company.email`, `company.phone` (absent when unset) and `company.addressLines`.

### `PUT /v1/admin/settings/footer`

**Permission:** `settings.manage`. Every part is optional, and **a part that is left out stays as it is**. A part that is sent replaces that part as a whole.

```json
{
  "socialLinks": [
    { "network": "reddit", "url": "https://www.reddit.com/user/radhefoods/", "isActive": true },
    { "network": "instagram", "url": "https://www.instagram.com/radhefoods.de/", "isActive": false }
  ],
  "openingDays": { "en": "Monday to Saturday", "de": "Montag bis Samstag" },
  "openingHours": null,
  "company": {
    "name": "Radhe Foods",
    "email": "info@radhefoods.de",
    "phone": "+49 155 12345678",
    "addressLines": ["Hauptstraße 1", "67655 Kaiserslautern"]
  }
}
```

| Field | Rules |
| --- | --- |
| `socialLinks` | The whole list in display order, 0 to 4 entries; no `network` twice |
| `socialLinks[].network` | `instagram`, `facebook`, `x` or `reddit` |
| `socialLinks[].url` | required; an `https://` address, at most 2000 characters; spaces around it are dropped |
| `socialLinks[].isActive` | boolean, default `true` |
| `openingDays`, `openingHours` | `null`, or `{ en, de? }`: `en` 1 to 120 characters, `de` optional, at most 120 |
| `company` | When sent, with all of its fields: `name` (1 to 120), `email`, `addressLines` (1 to 5 lines of at most 120 characters, without the country), and `phone` (at most 40; `null`, empty or left out removes the number) |

**Success:** `200`:

```json
{
  "footer": { "socialLinks": [ … ], "openingDays": { "en": "…", "de": "…" }, "openingHours": null },
  "company": { "name": "Radhe Foods", "addressLines": [ … ], "email": "…", "phone": "…", "vatId": "…", "missingForInvoices": [] }
}
```

`footer` as in `GET /v1/admin/settings`; `company` is the whole record of the company details after the save, as `PUT /v1/admin/settings/company` answers it.

**Errors:** `400 VALIDATION_FAILED` with the field in `details` (an unknown site, a site twice, an address that is not `https://`, a text that is empty or too long, a company part without a name, an email address or an address line, a field the API does not know), `403 ADMIN_PERMISSION_DENIED`.

### Panel workflow

1. A section "Footer Settings" in the Shop Settings, filled from `GET /v1/admin/settings` (`footer` and `company`).
2. **Social media links:** the list in display order, dragged into a new order. Per row the name of the site, the address, the switch `isActive`, edit and remove. "Add link" offers the sites that are not in the list yet (none when all four are). Every change sends the whole list: `PUT …/footer` with `{ socialLinks }`.
3. **Company and contact information:** company name, email address, phone number, address lines (one field per line, "without the country"), opening days and opening hours in English and German. Saved with `PUT …/footer` and `{ company, openingDays, openingHours }`.
4. A note at the company fields: "These are your company details. They are also printed on new invoices and shown in emails." The company page of the Shop Settings shows the same values after a save: re-read `company` from the answer.
5. After every save, show what the answer holds.

## 4. Public API

`GET /v1/store/settings` (no authentication, no `locale`) carries `footer`:

```json
"footer": {
  "company": {
    "name": "Radhe Foods",
    "email": "info@radhefoods.de",
    "phone": "+49 155 12345678",
    "addressLines": ["Hauptstraße 1", "67655 Kaiserslautern"]
  },
  "openingDays": { "en": "Monday to Friday", "de": "Montag bis Freitag" },
  "openingHours": { "en": "9:00 to 17:00", "de": "9:00 bis 17:00 Uhr" },
  "socialLinks": [
    { "network": "instagram", "url": "https://www.instagram.com/radhefoods.de/" },
    { "network": "facebook", "url": "https://www.facebook.com/profile.php?id=61594678580069" }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `company.name` | The name of the company |
| `company.email` | The email address, or `null` while none is set: no row |
| `company.phone` | The phone number as it is printed, or `null`: no row |
| `company.addressLines` | Street, postcode and city, one line each, without the country. Empty while none is set: no row |
| `openingDays`, `openingHours` | `null`, or `{ en, de }` with both languages always given (German falls back to English), as `delivery.estimate` of the same answer |
| `socialLinks` | Only the links that are switched on, in the order to show them: `{ network, url }`, `network` one of `instagram`, `facebook`, `x`, `reddit`. Empty: no row of buttons |

Nothing else of the company details is in the answer: no VAT id, tax number, register entry or invoice text.

### Shop workflow

1. The layout reads `GET /v1/store/settings` already (the newsletter field, the delivery hint). The footer takes `footer` from that answer: no further call.
2. Render the footer as it is, with these values in place of the ones written into the website: one round button per entry of `socialLinks` in the order given, the email address, the phone number, the opening times (`openingDays` and `openingHours` of the language of the page, joined by a comma) and the address (`company.name`, then `addressLines`, then the country from the texts of the website).
3. A row whose value is `null` or empty is left out. A `network` the website has no mark for is left out.
4. If the call fails, the footer shows no contact rows and no buttons rather than old values: the values written into the website are removed, so that the panel is the only place they come from.
5. Keep the answer no longer than the catalogue (five minutes), so that a change in the panel shows on the website by itself within that time.

## 5. Going live without a gap

1. Deploy the API. Nothing changes for a visitor: the website does not read `footer` yet, and the answer holds the values the website shows today (section 2).
2. Type the phone number into the company details and look at the street line (section 2). Until the panel has the footer page, the company page does it.
3. Release the website. The footer looks as before, now from the API.
4. Release the panel. From then on a change on the footer page shows on the website within the time the website keeps the answer.

Nothing is migrated and nothing is written at a deploy: the setting `footer` is stored with the first save.

## 6. Not built

- Other sites than the four, an icon uploaded by the admin, or more than one link per site.
- Opening times as a timetable per weekday, holidays, or "open now".
- The other texts and links of the footer (the line about the shop, the columns of links, the payment marks): they stay the website's.
