# Product pictures (per pack size)

A picture belongs to **one pack size** (SKU) of a retail product. The 5 kg bag and the 10 kg bag of a rice each have their own gallery; the product itself has none. The wholesale catalogue keeps its pictures on the wholesale product ([wholesale catalogue](wholesale-catalogue.md)).

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-11-11 (pictures on the product before that); every product picture brought to one size since 2026-12-20 |
| **Code** | `src/modules/catalog/products/variant-images.service.ts`; conversion in `src/media/image-processor.service.ts`, the product found on its ground in `src/media/packshot.ts`; the pictures stored before in `src/modules/catalog/products/product-picture-normalisation.service.ts` and `src/cli/normalise-product-pictures.ts`; files in `src/storage` |
| **Data** | `products.variants[].images`, `products.variants[].primaryImageId`; `retiredFiles`, `pictureBackups` |
| **Permissions** | `catalog.manage` |
| **Admin panel** | Built; "keep as uploaded" and the note on how a picture was framed are to follow ([brief](../integration/prompts/admin-panel-product-picture-framing.md)) |
| **Retail website** | Built; nothing to change for pictures of one size |
| **Tests** | `test/catalog-images.e2e-spec.ts`, `test/product-picture-normalisation.e2e-spec.ts`, `src/media/image-processor.service.spec.ts`, `src/storage/storage-providers.spec.ts` |
| **Removed** | Pictures on the product (`/v1/admin/products/{id}/images`), and `image` as a check that blocks activation |

How a picture is stored: the admin uploads a file to the API, which proves it is an image, brings the product to one size ([below](#one-size-for-every-product)), converts the picture to WebP in three widths (320, 800 and 1600 px at most) and stores only the converted files, in S3 behind CloudFront ([setup](../setup/aws-s3.md)) or in a local folder in development. The database keeps the keys of the files, not addresses. The upload itself is never kept.

## The rules

- **One gallery per pack size.** Up to 8 pictures, in the order the admin sets, one of them the main picture. A product with a single pack size has its pictures on that pack size.
- **Pictures are optional.** A product can be activated and sold without any. The purchase check does not ask for a picture; it lists `image` under `warnings` while a pack size that is switched on has none.
- **No picture means the placeholder.** The API answers `image: null` and `images: []` for a pack size without pictures, and the shop shows its placeholder. It never shows the picture of another pack size: a 10 kg bag is not shown with the 5 kg bag.
- **Copying shares the file.** "Copy from another pack size" makes the same picture appear on a second pack size without storing it twice. Each pack size then has its own entry (own id, order, main picture, description). Deleting or replacing it on one pack size leaves the other untouched; the files are deleted when no pack size of the product shows them.
- **Old files stay for a day.** Replacing or deleting a picture changes the answers of the API at once. The files themselves are deleted 24 hours later. The shop keeps a page for some minutes before it builds it again, and such a page still names the old files: it shows the old picture until then, never a broken one. Uploading again does not make the shop faster; waiting for its cache does.
- **Pictures travel with the pack size.** Changing the pack, the price or the product's name keeps them. Removing a pack size removes its pictures. When two products are merged, the pack sizes that move keep theirs; where both products have the same pack size, the one that stays keeps its own pictures, or takes those of the other if it had none.

## One size for every product

The packshots that are uploaded are squares with a white ground and a margin of their own, and that margin differs from file to file. The shop shows every picture whole on a white square, so the same kind of pack was drawn larger or smaller depending on its file, and a ground of `#FEFEFE` showed as a faint edge on the white card. Since 2026-12-20 the API takes the margin off at upload:

1. **The ground is read from the four corners** of the picture (a patch of 1 % of the shorter side each). It must be plain and nearly white, `#F7F7F7` or lighter, in every corner. A transparent ground counts as white.
2. **The product is everything darker than the ground**, by more than 4 levels of 255: enough to pass over the noise a JPEG leaves on a plain ground, and little enough that a cream pack on white is not cut into. Specks of dust are passed over (a spot smaller than about 0.4 % of the picture's side with nothing around it).
3. **The product is put in the middle of a square of pure white**, `#FFFFFF`, its longer side taking **90 %** of the square (`PACKSHOT_SHARE` in `src/media/packshot.ts`). The shop adds its own padding around the picture.
4. **The old ground becomes pure white inside the cut as well**, by raising the brightness of the picture until the ground is white: by 1.6 % for a ground of `#FFFFFF` (which only clears the noise), 2 % for `#FEFEFE`, 5 % at most. Without this, what is left of a `#FEFEFE` ground around the product would show as a box on the white square.
5. **The three sizes are written from that square.** The product is never enlarged: when it has fewer pixels than a size asks for, a smaller square is written. A product 1,200 px wide gives a `large` of 1,334 × 1,334, not of 1,600. `width` and `height` are those of the files, as before.

**A picture is stored as it came**, in its own proportions and with its own ground, exactly as before 2026-12-20, when cutting is not safe:

| Why | Example |
| --- | --- |
| A corner is not plain and nearly white | A photo, a coloured or grey ground, a pack that fills the picture into its corners |
| Nothing darker than the ground is found | A blank picture |
| What is found covers less than 45 % of the width **and** less than 45 % of the height | A pack as white as its ground, of which only the print is found. For a square product in a square picture that is a fifth of the area; a slim bottle, which covers little of the area and most of the height, is no such case |
| The admin asked for it | `?keepAsUploaded=true` on the upload |

**Transparent uploads are put on white.** The square the product stands on is white by definition, the shop shows every picture on white, and the pictures in emails, invoices and packing lists are drawn on white as well; a file without transparency is also smaller. A transparent picture that is not cut (the product reaches its corners, or the admin keeps it as uploaded) keeps its transparency, as before.

**The limits are those of the upload.** At least 200 px on each side, at most 40 megapixels and 10 MB, checked before anything is cut off. A picture of 200 × 200 with a product of 120 px is accepted and stored as a square of 134.

**Only the pictures of the pack sizes of the shop.** Categories, banners, the blog, the wholesale catalogue and the photos of problem reports are stored as before, pixel for pixel by the same code path. A wholesale product copied from a retail product gets copies of the files as they are, so of the normalised ones.

Each picture says what was done with it, as `framing` in the admin answer:

| `framing` | Meaning |
| --- | --- |
| `normalised` | The margin was cut off and the product stands on a white square |
| `unchanged` | No plain, nearly white ground to cut off: stored as it came |
| `kept` | The admin kept it as uploaded |
| `null` | Stored before 2026-12-20 and not brought to one size yet |

It belongs to the files: a picture copied to another pack size, and the pictures of a copied product, carry it along. The shop is not told; its answers have the fields they had.

### Tried on the shop's pictures

On 150 main pictures of the live shop (their `large` file), 141 would be cut and 9 left as they are: 6 packs that fill the picture into its corners, 3 on a grey or tinted ground. Before, the product took between 58 % and 100 % of the square, half of them more than 92 %.

### The pictures stored before

`npm run pictures:normalise` brings them to one size ([commands](../architecture/deployment.md)).

- **Without `--apply` nothing is written.** The command lists every picture: the article numbers that show it, the share the product takes now and afterwards, the size of the largest file now and afterwards, and what would be done. `--product <id or article number>` takes one product, `--limit <n>` the first n pictures.
- **The uploads were never kept**, only the three WebP files. A picture is made anew from its `large` file. That is a second lossy conversion: measured on 47 pictures of the shop, the result differs from what a fresh upload would give by a PSNR of 39 dB at the median and 36 dB at worst, which is not seen at the sizes the shop shows. The product keeps the pixels it has: where the `large` file showed it 1,300 px wide, the new `large` is a square of 1,445, and `small` and `medium` are made from it. To get the full quality back for a picture, upload its original again.
- **A picture gets a new address.** The new files go to a folder of their own (`…/<new id>/large.webp`), as with every upload: the CDN and browsers keep the old files under the old addresses for a year. The picture keeps its id, position, description and main-picture setting, on every pack size that shows it.
- **Nothing that exists is changed or deleted.** The three old files of a picture stay where they are, and the collection `pictureBackups` notes for every picture which files it had (and which were written for it). Only the reference in the product is pointed to the new files.
- **`-- --rollback` puts every picture back exactly as it was:** it points to its old files again, under its old address, with the same id, position, description and main-picture setting. The files the command wrote are deleted a day later. `--product` limits it to one product. A picture the admin replaced or removed in the meantime is left as the admin made it.
- **`-- --release-backups` ends that**, when the owner is content with the pictures: the backups go and the old files are deleted a day later. The small file an order shows for one of its lines stays, so that orders keep their pictures. After it, a picture gets its old look back only by uploading its file again. Until then the old files take their room in the storage twice over, which is the price of the way back.
- **Left alone:** pictures the admin kept as uploaded, pictures that are normalised already (by their upload or an earlier run), pictures that already are a white square with the product at 90 %, and pictures without a ground to cut off. A run can be interrupted and started again; a second run changes nothing.
- **Not to be run against the live shop before the owner says so**, neither `--apply` nor `--release-backups`. Run it without `--apply` first and read the list.
- **It starts only what it needs** (database, storage, picture code), not the background jobs of the application, and builds no index.

A picture the cut spoils is put right in the panel: replace it with its original file and "keep as uploaded".

## Admin API

<!-- docs:routes /v1/admin/products/:id/variants/:variantId/images -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| POST | `/v1/admin/products/{id}/variants/{variantId}/images` | Admin: `catalog.manage` | Upload one or more images of a pack size |
| POST | `/v1/admin/products/{id}/variants/{variantId}/images/copy` | Admin: `catalog.manage` | Show images of another pack size on this one too |
| PUT | `/v1/admin/products/{id}/variants/{variantId}/images/order` | Admin: `catalog.manage` | Set the order of the images of a pack size |
| PUT | `/v1/admin/products/{id}/variants/{variantId}/images/{imageId}` | Admin: `catalog.manage` | Replace an image with a new file |
| PATCH | `/v1/admin/products/{id}/variants/{variantId}/images/{imageId}` | Admin: `catalog.manage` | Change the description of an image or make it the main image |
| DELETE | `/v1/admin/products/{id}/variants/{variantId}/images/{imageId}` | Admin: `catalog.manage` | Delete an image of a pack size |

<!-- docs:end -->

All under `/v1/admin/products/{id}/variants/{variantId}/images`, permission `catalog.manage`. Every answer is `{ "product": { … } }`, the full admin product, so the page can redraw from it.

| Call | Body | What it does |
| --- | --- | --- |
| `POST …/images` | multipart, field `files` (1 to 10); `?keepAsUploaded=true` | Uploads pictures to the pack size. The first picture of a pack size becomes its main picture. If one file is refused, none is kept. Answers `201`. Each is brought to one size; with `keepAsUploaded` all files of the request are stored as they came. |
| `POST …/images/copy` | `{ "fromVariantId": "…", "imageIds"?: ["…"] }` | Shows pictures of another pack size of the same product here too: all, or the ones named. A picture already shown here is left out. |
| `PUT …/images/order` | `{ "orderedIds": ["…"] }` | Sets the order. Every picture of the pack size exactly once. |
| `PUT …/images/{imageId}` | multipart, field `file`; `?keepAsUploaded=true` | Replaces the file. Position, description and main-picture setting stay. Only this pack size shows the new file. The new file is brought to one size, or kept as uploaded. |
| `PATCH …/images/{imageId}` | `{ "alt"?: { "en"?, "de"? }, "isPrimary"?: true }` | Changes the description, or makes it the main picture of the pack size. |
| `DELETE …/images/{imageId}` | | Takes the picture off this pack size. If it was the main picture, the first remaining one becomes it. |

Files: JPEG, PNG or WebP, at most 10 MB, at least 200 px on each side, at most 40 megapixels. They are stored as WebP in three sizes (320, 800 and 1600 px on the longest side, never enlarged).

`keepAsUploaded` is a query parameter, `true` or `false` (the default). There is no switch for a picture that is stored: the upload is not kept, so a cut cannot be taken back, and a picture kept as uploaded is normalised by replacing it with the same file without the parameter.

Errors:

| Status and code | When |
| --- | --- |
| `400 IMAGE_LIMIT_REACHED` | The pack size would have more than 8. `details: { maximum: 8, remaining }`. |
| `400 IMAGE_REQUIRED` | No file in the request. |
| `400 IMAGE_FORMAT_NOT_ALLOWED`, `400 IMAGE_DIMENSIONS_INVALID`, `400 IMAGE_INVALID` | A file was refused. `details.files` names every refused file. |
| `413 FILE_TOO_LARGE` | A file above 10 MB. |
| `400 IMAGE_ORDER_INVALID` | The list is not every picture of the pack size exactly once. `details.expected` has the ids. |
| `409 IMAGE_ORDER_INVALID` | The pictures changed between reading and writing. Load the product again. |
| `400 VALIDATION_FAILED` | Copying from the pack size itself, a malformed body, or `keepAsUploaded` that is neither `true` nor `false`. |
| `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`, `404 IMAGE_NOT_FOUND` | The product, the pack size (also `fromVariantId`) or the picture does not exist. |
| `503 STORAGE_UNAVAILABLE` | The file storage cannot be reached. Nothing was changed. |

### The admin product answer

Each entry of `variants`, and `defaultVariant`, carries its pictures:

```json
{
  "id": "66f2…",
  "sku": "RF-00041",
  "packSize": { "value": 5, "unit": "kg", "label": "5 kg" },
  "images": [
    {
      "id": "66f9…",
      "isPrimary": true,
      "alt": { "en": "Front of the 5 kg bag", "de": null },
      "url": "https://cdn…/large.webp",
      "sizes": {
        "small": {
          "url": "https://cdn…/small.webp",
          "width": 320,
          "height": 240
        },
        "medium": {
          "url": "https://cdn…/medium.webp",
          "width": 800,
          "height": 600
        },
        "large": {
          "url": "https://cdn…/large.webp",
          "width": 1600,
          "height": 1200
        }
      },
      "bytes": 184220,
      "uploadedAt": "2026-11-11T09:00:00.000Z",
      "framing": "normalised"
    }
  ]
}
```

`images` is in the admin's order; `isPrimary` marks the main picture. Two pack sizes that show the same file have entries with different `id` and the same `url`. `framing` is `normalised`, `unchanged`, `kept` or `null` ([above](#one-size-for-every-product)); a normalised picture is a square.

On the product:

- `imageCount` counts the pictures of all pack sizes together.
- `image` is one picture for lists of products in the panel: the main picture of the pack size that stands for the product, else of the smallest pack size that has one, else `null`. It is for the panel only.
- The product itself has no `images`: pictures belong to pack sizes.

### Readiness

`GET /v1/admin/products/{id}/readiness` never has `image` in `missing`. It has `image` in `warnings` while at least one pack size that is switched on has no picture. `publishWaivers` no longer accepts `image`.

## Admin panel

1. **No picture section on the product.** Uploading, ordering and the choice of the main picture happen per pack size.
2. **A gallery in each pack-size section.** One gallery component, once per pack size, fed from `variants[].images` and calling the endpoints above with that pack size's id:
   - upload (several files at once; show the refused files from `details.files`),
   - drag to reorder,
   - "make main picture", description in English and German, replace file, delete,
   - a counter "3 of 8", and the upload button disabled at 8.
3. **"Copy from another pack size".** Shown only when the product has more than one pack size. A dialog lists the other pack sizes with their pictures as thumbnails and checkboxes; "Copy" sends `fromVariantId` and the ticked `imageIds` (or none of them for all). Pictures this pack size already shows can be shown as ticked and disabled: compare `url`.
4. **Empty state.** A pack size without pictures shows the placeholder and the text "No picture: the shop shows the placeholder".
5. **Product list.** Keep the thumbnail from `image`. A filter or badge "pack sizes without picture" can be built from `variants[].images.length === 0` of the rows shown.
6. **Readiness checklist.** Show `image` among the warnings ("a pack size has no picture"), not among what keeps a product from being sold. Remove `image` from the waiver choices.
7. **Deleting a pack size.** The confirmation should say that its pictures are deleted with it.
8. **Merge dialog.** The text "the other product is removed with its texts and images" becomes "with its texts": pictures move with their pack sizes.

9. **"Keep as uploaded".** A checkbox in the upload and in "replace file", off by default, sent as `?keepAsUploaded=true`. A quiet note on a picture whose `framing` is `kept` ("Kept as uploaded") or `unchanged` ("Not trimmed: no plain white ground"). Not built yet; the brief is [admin-panel-product-picture-framing.md](../integration/prompts/admin-panel-product-picture-framing.md).

Every call answers the whole product; replace the product in the page's state with it instead of patching single fields.

## Store API

No route of its own: the pictures are part of the product answers. What each field means:

| Field | Where | Meaning |
| --- | --- | --- |
| `image` | every product entry (lists, cart, wishlist) | The main picture of the pack size the entry shows (`variantId`). `null` when it has none. |
| `images` | product detail | The gallery of the selected pack size, main picture first. `[]` when it has none. |
| `variants[].image` | every product entry | The main picture of each offered pack size, or `null`. |
| `variants[].images` | product detail only | The gallery of each offered pack size, main picture first. |
| `alt` of a picture | everywhere | Without a description of its own: the name with the pack size, "Basmati Rice (5 kg)". |
| `imageUrl` of an order line | orders | The small main picture of the pack size that was ordered, as it was when the order was placed. |

These fields are in `GET /v1/store/products`, the product page, the cart, the wishlists and the orders.

Bringing the pictures to one size changed none of them: the same three sizes under the same names, `width` and `height` of the files, addresses of the same form. A normalised picture is a square, with `width` equal to `height`; a picture that was not cut has its own proportions, as every picture had before. `framing` is not part of the shop's answers.

## Retail website

1. **Placeholder.** Wherever a product picture is drawn (cards, product page, cart, wishlist, checkout summary, order history), `image` can be `null`. Draw the placeholder then. Never take the picture of another entry of `variants`.
2. **Cards.** A card shows `image` of its entry. In the views with one card per pack size, each card has the picture of its own pack size; nothing to do beyond rendering `image`.
3. **Product page, changing the pack size.** The page already changes price, stock and URL from `variants` without a request. Do the same with the pictures: when the customer picks a pack size, show `variants[i].images` (the gallery) and reset the gallery to its first picture. If the list is empty, show the placeholder.
4. **Fast switching.** To make the change feel instant, preload the main picture of the other pack sizes after the page is idle: `variants[].image.sizes.medium.url`. Only the main picture, not the whole galleries.
5. **Size chooser with thumbnails (optional).** `variants[].image.sizes.small` is there in lists and on the product page, if the chooser should show a small picture of each pack.
6. **Responsive pictures.** Build `srcset` from `sizes` (320, 800, 1600 px wide at most) and set `width` and `height` from the same object, so that the page does not jump while pictures load. The picture above the fold on the product page gets `fetchpriority="high"`; everything else `loading="lazy"`.
7. **Caching.** Picture URLs never change their content: a replaced picture has a new URL. They are served with `Cache-Control: public, max-age=31536000, immutable`; do not add cache-busting parameters.
8. **Search engines.** `og:image` and the product's structured data take `image.url` of the selected pack size; leave them out when it is `null`.

## Storage and performance

- **No extra queries.** The pictures are part of the pack size inside the product record, which every listing, product page, cart and order already loads.
- **Small records.** A picture adds about 0.5 KB to the product record (three addresses and sizes). With 8 pictures on each of 20 pack sizes a product stays far below any limit.
- **Small answers.** Lists carry one main picture per offered pack size; the full galleries are only in the product detail.
- **One file per picture.** Copies between pack sizes point to the same three files. Files are deleted only when the last pack size of the product stops showing them, and then a day later (the collection `retiredFiles` keeps the list until the hourly cleanup deletes them); a copy of a whole product gets files of its own, so deleting one product never breaks another.
- **Immutable files.** Every upload gets a folder of its own; a file is never overwritten, which is what makes the one-year cache safe.

## Database

- On each entry of `products.variants`: `images` (a list of picture references: id, the keys and sizes of the three files, the description in both languages, who uploaded it, and `framing` since 2026-12-20: `normalised`, `unchanged` or `kept`, absent on pictures stored before) and `primaryImageId`. No index and no migration: the field is written with the next upload or by `npm run pictures:normalise`.
- `retiredFiles`: the files of pictures that were replaced or removed, and the time from which they may be deleted.
- `pictureBackups`: written only by `npm run pictures:normalise -- --apply`. One entry per picture it changed: the product, the pack sizes and picture ids, the files before and the files after. Read by `--rollback`, emptied by `--release-backups`. No index; the collection does not exist before the first run.
- Records from before 2026-11-11 can still carry an empty `images` list on the product itself. Nothing reads it.
