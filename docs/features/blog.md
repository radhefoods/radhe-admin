# Blog

**Status:** Implemented
**API reference:** section 23 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/blog.md`](../reference/backend/blog.md)

The articles of the shop in English and German: recipes, news, a closer look at an ingredient. An admin writes a post in Markdown, gives it a category, tags, pictures and texts for search engines, and publishes it now or on a date. The shop shows a published post from its date on.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/content/blog` | `src/app/(panel)/content/blog/page.tsx` | `PostsView` | The posts as a table with search, filters, sort and pages |
| `/content/blog/new` | `src/app/(panel)/content/blog/new/page.tsx` | `PostNewView` | The form of a new post |
| `/content/blog/[id]` | `src/app/(panel)/content/blog/[id]/page.tsx` | `PostView` | One post: form, publishing, pictures, delete |
| `/content/blog/categories` | `src/app/(panel)/content/blog/categories/page.tsx` | `BlogCategoriesView` | The categories in display order |

Navigation: "Blog" and "Blog categories" in the Content group (`src/components/shell/nav.ts`).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `content.read` | Every page and every query of the blog (shared with the [FAQ](faq.md)) |
| `content.manage` | Creating, saving, publishing, unpublishing, deleting, pictures, categories and their order |

Without `content.read` the pages show the permission notice and ask the API for nothing. With `content.read` only: "New post" and "New category" stay visible and disabled with a hint (`ActionButton`); `/content/blog/new` shows the permission notice; the form of a post is locked (`fieldset disabled`), "Delete the post" is hidden, the picture cards offer no upload, insert or remove, and the drag handles of the categories are disabled. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### The list

Columns: Post (featured picture, English title, German title or "No German title yet"), Status (`visibility`: Draft, Scheduled, Published), Category, Author, Date (`publishedAt`), Changed. Filters: search (2 to 80 characters), Status (`draft`, `published`), Category, Tag (with its post count, from `GET …/tags`), and a sort (Last changed first, Newest first, By date of the article, Title A to Z). All of them live in the address and go to the API; 25 posts per page.

### Write a post

1. "New post" opens the form. Two language tabs (English required): Title, Address (slug), Summary, Text. Side column: Organisation (Category, Tags, Author, which starts as the admin's name) and Search engines (SEO title and description in both languages).
2. "Create post" sends `POST /blog-posts`. The post is a draft, and the panel opens its page.
3. On the page, "Save changes" sends only the fields that changed (`toPostPatch`). The button is disabled while nothing changed. A form with unsaved changes asks before the page is left (`UnsavedGuard`); untouched fields follow a post that changed underneath (`useFollowRecord`).

The text is written in `MarkdownEditor`: a textarea with a "Write / Preview" switch. The preview uses `MarkdownText` of the legal texts (`react-markdown` with GitHub flavour, raw HTML dropped, links opened in a new tab). There is no formatting toolbar.

### Pictures

Available once the post is saved.

- **Featured picture** (`FeaturedPicture`): drop or choose one file, replace it, remove it after a confirmation, and save its description (alt text) in both languages on its own. The upload shows its progress and can be stopped.
- **Pictures for the text** (`TextPictures`): upload several, then "Insert into text" puts `![description](address of the medium size)` at the cursor of the language tab that is open, on a line of its own. "Copy address" copies the address of the medium size. Removing a picture asks first and reminds the admin to take it out of the Markdown too.

### Publish, schedule, unpublish

The Publishing card shows the status in a sentence (`visibilityText`), the author, the reading time and the dates.

1. "Publish" opens a dialog: "Now" or "On a date" (date and time in German time). A future date schedules the post; a past date publishes it at once with that date.
2. A published or scheduled post offers "Change the date" (the same dialog) and "Unpublish" (a confirmation; the post becomes a draft and keeps its date).
3. Both are blocked with "Save your changes first." while the form is dirty; publishing is also blocked while the English text is empty.
4. When the API still answers `BLOG_POST_INCOMPLETE`, the English tab opens with the message at the text field.

### Delete

"Delete the post" asks with the status and the number of pictures, sends `DELETE`, and returns to the list. The pictures are deleted with the post.

### Categories

A list in the order of the shop with the post counts and the German address. "New category" and "Edit" open `CategoryDialog`: Name, Address (slug), Description, SEO title and SEO description, each in both languages. The order changes by dragging the handle, with Space and the arrow keys on the handle, or with "Move up / Move down" in the row menu; it is saved at once. "Delete" is disabled while the category has posts. The line under the list says how many posts have no category.

## Rules and calculations

Limits checked before sending (`BLOG_RULES` in `src/lib/api/types/blog.ts`, `post-schema.ts`):

| Field | Rule |
| ----- | ---- |
| Title | English required, 200 characters per language |
| Slug | Optional, 200 characters, lower-case letters, digits and single hyphens; left empty, the API makes it from the title; in a patch only a retyped slug is sent |
| Summary | 500 characters |
| Text | 300,000 characters per language; an empty text is sent as `null` |
| Author | 120 characters; an emptied author is not sent |
| Tags | At most 20, each at most 40 characters, made lower-case (`normalizeTag`) |
| SEO title, SEO description | 200 and 500 characters; both are sent whenever one changed, because the API replaces `seo` as a whole |
| Category name, description | 120 and 2,000 characters |
| Featured picture | JPEG, PNG or WebP up to 10 MB, at least 800 × 400 px (`featuredProblem`) |
| Pictures for the text | The image rules of the catalogue (`src/features/catalogue/image-rules.ts`), at most 10 per upload and 20 per post |

The API decides the slug, the reading time, `visibility` and the stored picture sizes. Dates are typed and shown in German time (`berlinToIso`, `formatDateTime`).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/blog-posts` | The list | `api.blogPosts.list` |
| `GET /v1/admin/blog-posts/tags` | The tag filter | `api.blogPosts.tags` |
| `GET /v1/admin/blog-posts/{id}` | One post | `api.blogPosts.get` |
| `POST /v1/admin/blog-posts`, `PATCH …/{id}` | Create, save | `api.blogPosts.create`, `update` |
| `POST …/{id}/publish`, `POST …/{id}/unpublish` | Publish, schedule, change the date, take offline | `api.blogPosts.publish`, `unpublish` |
| `DELETE …/{id}` | Delete | `api.blogPosts.remove` |
| `PUT`, `PATCH`, `DELETE …/{id}/featured-image` | Featured picture and its description | `putFeaturedImage`, `patchFeaturedImage`, `removeFeaturedImage` |
| `POST …/{id}/images`, `DELETE …/{id}/images/{imageId}` | Pictures for the text | `uploadImages`, `removeImage` |
| `GET /v1/admin/blog-categories` | Category list, category select and filter | `api.blogCategories.list` |
| `POST`, `PATCH …/{id}`, `DELETE …/{id}` | Category create, edit, delete | `create`, `update`, `remove` |
| `PUT /v1/admin/blog-categories/order` | The order, every category once | `api.blogCategories.reorder` |

Query keys: `queryKeys.blog.posts(query)`, `.post(id)`, `.tags()`, `.categories()`. Every write invalidates `queryKeys.blog.all`; the answer of a post write is put into the cache at once (`keepPost`). A delete refreshes everything but the open post. The category order is optimistic and is rolled back on an error, except `BLOG_CATEGORY_ORDER_INVALID`, where the list is loaded again.

Errors: `BLOG_POST_SLUG_TAKEN` is shown at the slug field of the language that was typed, `BLOG_CATEGORY_NOT_FOUND` at the category select, `BLOG_POST_INCOMPLETE` at the English text, `IMAGE_DIMENSIONS_INVALID` and `IMAGE_LIMIT_REACHED` in the picture card. Other sentences come from `src/lib/api/error-text.ts`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/blog/posts-view.tsx` | The list |
| `src/features/blog/post-new-view.tsx`, `post-view.tsx` | The pages of a new and an existing post |
| `src/features/blog/post-form.tsx` | `PostForm`, `Publishing`, `PublishDialog`, `visibilityText` |
| `src/features/blog/markdown-editor.tsx` | `MarkdownEditor` and the inserter |
| `src/features/blog/post-pictures.tsx` | `FeaturedPicture`, `TextPictures` |
| `src/features/blog/categories-view.tsx`, `category-dialog.tsx` | The categories |
| `src/features/blog/post-schema.ts` | Schemas, defaults, input and patch builders |
| `src/features/blog/queries.ts` | Queries and mutations |
| `src/features/legal/markdown.tsx` | The Markdown renderer of the preview |
| `src/lib/api/endpoints/blog.ts`, `src/lib/api/types/blog.ts` | Endpoint functions and types |
| `src/features/blog/blog-flows.test.tsx`, `post-schema.test.ts` | Component and unit tests |
| `e2e/blog.spec.ts` | Browser test: write, picture, publish; the viewer |
| `mocks/modules/blog.ts` | The mock API |

## Not built, limits and known gaps

- The status filter has Draft and Published only (the API's `status`); scheduled posts cannot be filtered on their own.
- A new post cannot be published or given pictures in the same step: it is saved as a draft first.
- A picture for the text has no description field in the panel; the inserted Markdown takes `alt.en` of the picture as the API answers it, and the admin writes the description in the text.
- Only the medium size of a picture can be inserted or copied.
- The preview is the panel's renderer, not the shop's page.
- Whether the API really replaces `seo` as a whole was read in the backend's source, not in its documents; see "Open items" in [`DECISIONS.md`](../../DECISIONS.md).
- `api.blogCategories.get` exists and is not called.
