# Banners

**Status:** Implemented
**API reference:** section 20 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/banners.md`](../reference/backend/banners.md)

The slides of the homepage carousel of the retail shop. A banner is one finished picture with every text already on it, an optional link, a switch, a place in the order and an optional period. The shop shows the banners whose status is `live`, in the order of this page. An admin uploads, names, links, schedules, orders, switches and deletes banners here.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/catalogue/banners` | `src/app/(panel)/catalogue/banners/page.tsx` | `BannersView` (`src/features/banners/banners-view.tsx`) | All banners in display order, with picture, name, status, link, period, switch and row menu. |

The address is `routes.banners` in `src/lib/routes.ts`; the navigation entry is "Banners" in the group "Catalogue". A banner has no page of its own: it is created and changed in `BannerDialog`. Why it sits in the Catalogue group: [`DECISIONS.md`](../../DECISIONS.md), "Banners".

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `catalog.read` | The page (`RequirePermission`) and opening a banner read-only. |
| `catalog.manage` | New banner, edit, replace the picture, the switch, the order, delete. |

Without `catalog.manage`: the row menu is not rendered, the switch and the drag handles are disabled, the dialog shows its fields disabled with "Close", "Replace picture" is hidden, and "New banner" is an `ActionButton` with a hint. There is no permission of its own for banners. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Read the list

A row shows the small picture, the name (or "Banner N" by its place when it has none, `bannerLabel`), a warning badge while the picture lacks its description for screen readers ("No description", "No German description" or "No English description", `missingDescription`; a warning mark with the words, since 2026-12-26), the link (an `https://` link is marked as opening in a new tab), the status badge, the period ("Always", "From …", "Until …", "From … until …" in German time, `periodText`) and the switch. The line under the list counts the banners against the maximum and the live ones.

### Create

"New banner" opens the dialog with its first step, the picture (`NewBanner` in `banner-dialog.tsx`). The file is checked in the browser (`bannerProblem`), then sent with `POST /banners` as `multipart/form-data`, with a progress bar and "Stop the upload". The API creates the banner switched off and last in the order. The dialog then goes on with the form of the created banner, so name, link, period and switch follow without a second step.

"New banner" is blocked with a hint once 20 banners exist.

### Edit

A click on the picture, the name or "Edit" opens the form (`BannerForm`).

| Field | Notes |
| ----- | ----- |
| Picture | Preview, the largest stored size, bytes and upload day. "Replace picture" sends `PUT /banners/{id}/image` at once; the description stays. |
| Name | Optional, 80 characters, for the list only. |
| Link | Optional. A path of the shop with one leading slash, or an `https://` address; no spaces; 2,000 characters. |
| Switched on / off | `isActive`. |
| Start, End | Optional, typed as German time (`BerlinDateTimeField`), sent as ISO instants. |
| Description for screen readers | The alt text, English and German, 300 characters each with a counter. It stands right under the picture, with the note that the shop gives it to the picture in each language. Optional: it never keeps a banner from being saved. |

"Save changes" sends one `PATCH /banners/{id}` with only what changed (`toBannerPatch`): an emptied name as `""`, an emptied link or date as `null`, the description with both languages and an empty one as `null`. Nothing changed closes the dialog with "Nothing changed". The toast says what the saved status means for the shop. A click outside does not close the dialog while something is unsaved. When the banner changes underneath (the switch of the list, another admin), untouched fields follow (`useFollowRecord`).

### Switch on and off

The switch of a row sends `isActive` alone. The toast is written from the status the API answers (`switchedText`): in the shop, switched on but scheduled for a date, switched on but expired, or switched off.

### Order

Drag a row by its handle, use the keyboard on the handle, or "Move up" and "Move down" in the row menu (`SortableList` from `src/features/catalogue/sortable.tsx`). Every change sends `PUT /banners/order` with every banner id. The list follows at once; on a refusal the old order comes back, except for `BANNER_ORDER_INVALID`, where the list is loaded again.

### Delete

"Delete" in the row menu asks first, showing the picture, the status and the link, then sends `DELETE /banners/{id}`. The picture is not kept.

## Rules and calculations

| Rule | Value | Where |
| ---- | ----- | ----- |
| Banners at most | 20 | `BANNER_RULES.maxBanners` in `src/lib/api/types/banners.ts` |
| Picture format and size | JPEG, PNG or WebP, at most 10 MB | `IMAGE_RULES`, `bannerProblem` in `banner-rules.ts` |
| Picture shape | Wider than tall, at least 1200 × 300 px; 2400 × 1000 px recommended | `BANNER_RULES` |
| Link | A path with exactly one leading slash, or an `https://` address, without spaces. `//host`, a backslash after the slash, `http://` and `javascript:` are refused | `LINK` in `banner-schema.ts` |
| Period | The end must come after the start | `bannerSchema` |

The status (`live`, `inactive`, `scheduled`, `expired`) is computed by the API and never worked out in the panel. The API stores the picture as WebP in three widths and does not keep the original. The shop follows a change "within a minute" (the store endpoint is cached for 60 seconds; see `banners.md`, section 4). Times: [`business-logic/money-vat-and-units.md`](../business-logic/money-vat-and-units.md).

## API calls

All in `bannersApi` (`src/lib/api/endpoints/banners.ts`), reached as `api.banners`.

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /banners` | The list | `list` |
| `POST /banners` | Create from a picture | `create` |
| `PATCH /banners/{id}` | The form, the switch | `update` |
| `PUT /banners/{id}/image` | Replace the picture | `putImage` |
| `PUT /banners/order` | The order | `reorder` |
| `DELETE /banners/{id}` | Delete | `remove` |

One query key, `banners.list()`. Create, update and replace write the answered banner into the list at once (`keepBanner`); every write invalidates `banners.all`. Nothing outside the banners is invalidated.

Errors: `BANNER_SCHEDULE_INVALID` is placed at the End field (`bannerErrorField`). Refusals of an upload have their own sentences with the measured size (`bannerUploadFailure`): `BANNER_LIMIT_REACHED`, `IMAGE_FORMAT_NOT_ALLOWED`, `IMAGE_DIMENSIONS_INVALID` (not wider than tall, or too small), `IMAGE_INVALID`, `FILE_TOO_LARGE`, `STORAGE_UNAVAILABLE`, `IMAGE_REQUIRED`, `UPLOAD_ABORTED`, `BANNER_NOT_FOUND`. A failed reorder or switch is a toast. See [`api/README.md`](../api/README.md).

## Source files

| File | Role |
| ---- | ---- |
| `src/features/banners/banners-view.tsx` | The list, the switch, the order, the delete dialog. |
| `src/features/banners/banner-dialog.tsx` | The dialog: picture step for a new banner, the form, replacing the picture. |
| `src/features/banners/banner-schema.ts` | Schema, `toBannerPatch`, `periodText`, error placement. |
| `src/features/banners/banner-rules.ts` | The picture rules and the sentences for upload refusals. |
| `src/features/banners/queries.ts` | Queries and mutations. |
| `src/features/banners/banner-flows.test.tsx`, `banner-schema.test.ts` | Tests. |
| `e2e/banners.spec.ts` | Create from a picture, a portrait picture refused, the switch, a read-only role. |
| `mocks/modules/banners.ts` | The mock API. |

Shared with the catalogue: `image-rules.ts` (format check, size reader), `image-drop.tsx` (drop area, progress bar), `sortable.tsx`, `category-tree.ts` (`moveItem`). Patterns: [`design-system/patterns.md`](../design-system/patterns.md).

## Not built, limits and known gaps

- `GET /banners/{id}` has an endpoint function (`get`) that nothing calls: the dialog works from the list.
- No preview of the carousel as the shop shows it, and no cropping: the picture is designed elsewhere.
- No statistics (views, clicks); the API offers none.
- The link is not checked against the shop's pages; a path that does not exist is accepted.
