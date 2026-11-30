# FAQ

**Status:** Implemented
**API reference:** section 22 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/faq.md`](../reference/backend/faq.md)

The questions and answers of the shop in English and German, under optional headings (groups), in the order the admin gives them. The shop shows the published questions of the groups that are shown; questions without a group come after the groups.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/content/faq` | `src/app/(panel)/content/faq/page.tsx` | `FaqView` | Every group as a section with its questions, then "Without group" |

Navigation: "FAQ" in the Content group. Questions and groups are edited in dialogs; there are no further pages.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `content.read` | The page and its two queries (shared with the [blog](blog.md)) |
| `content.manage` | Every write: groups, questions, the publish switch, the order |

Without `content.read` the page shows the permission notice and asks nothing. With `content.read` only: "New group" and "New question" stay visible and disabled with a hint; the publish switches and the drag handles are disabled; the row menus and "Add question" are hidden. A question can still be opened to read its answer, but its dialog cannot be saved. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

1. **Read the page.** A group shows its English name, the German name, "N questions, M published" and "Hidden in the shop" when it is hidden. A question shows the English question, a badge Published or Draft, the German question or "No German question yet", and its publish switch. A line at the end gives the totals.
2. **Create a group** ("New group", `GroupDialog`): name in both languages and "Shown in the shop". It goes last.
3. **Rename, hide or show a group** from its menu. Hiding a group hides its questions in the shop; they stay in the panel.
4. **Delete a group.** Offered only while it has no questions (the menu item is disabled with "Move or delete its questions first"); a confirmation follows.
5. **Write a question** ("New question", or "Add question" in a group, `FaqDialog`): tabs English, German and Preview; a group select with "No group (shown after the groups)"; a switch "Published". A new question is not published unless the switch is turned on, and goes last in its group. The preview renders the answer as Markdown (`MarkdownText`).
6. **Edit a question** by clicking it. Only what changed is sent; "Nothing changed" closes the dialog without a request. Moving it to another group puts it last there. A click next to a dialog with typed text does not close it.
7. **Publish or take offline** with the switch in the row. The message says when the shop follows ("within five minutes"), or that the group is hidden.
8. **Reorder** groups among themselves and questions within their group: drag the handle, focus the handle and use Space and the arrow keys, or use "Move up / Move down" in the menu. The order is saved at once.
9. **Delete a question** from its menu, after a confirmation.

## Rules and calculations

| Field | Rule (`FAQ_RULES`, `faq-schema.ts`) |
| ----- | ----------------------------------- |
| Group name | English required, 120 characters per language |
| Question | English required, 300 characters per language |
| Answer | English required, 20,000 characters per language, plain text or Markdown |

- A validation problem opens the tab of the language it is in.
- The order of the groups is sent with every group once; the order of questions with the complete list of that group (`groupId: null` for the ones without a group).
- The counts in a group header are the API's `faqCount` and `publishedCount`; the counts of "Without group" and the totals are counted from the list of questions the page holds.
- "Within five minutes" is the wording of the panel for the shop's cache; the panel does not check the shop.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/faq-groups` | The groups with counts | `api.faqGroups.list` |
| `POST /v1/admin/faq-groups`, `PATCH …/{id}`, `DELETE …/{id}` | Create, rename, hide or show, delete | `api.faqGroups.create`, `update`, `remove` |
| `PUT /v1/admin/faq-groups/order` | The order of the groups | `api.faqGroups.reorder` |
| `GET /v1/admin/faqs` | Every question (no filter is sent) | `api.faqs.list` |
| `POST /v1/admin/faqs`, `PATCH …/{id}`, `DELETE …/{id}` | Create, edit, publish switch, delete | `api.faqs.create`, `update`, `remove` |
| `PUT /v1/admin/faqs/order` | The order within one group | `api.faqs.reorder` |

Query keys: `queryKeys.faq.groups()` and `queryKeys.faq.list()`. Every write invalidates `queryKeys.faq.all`; the answer of an update is put into the cached list at once. Both reorders are optimistic: the list follows before the answer and is rolled back on an error, except on `FAQ_ORDER_INVALID` and `FAQ_GROUP_ORDER_INVALID` (the records changed meanwhile), where the API's list is loaded instead. Errors of the switch, the visibility and the order are shown as a toast; errors of a form in the dialog; `FAQ_GROUP_HAS_FAQS` in the delete confirmation. The sentences are in `src/lib/api/error-text.ts`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/faq/faq-view.tsx` | `FaqView`, the group sections, the question rows, the confirmations |
| `src/features/faq/faq-dialog.tsx` | The form of a question with its preview |
| `src/features/faq/group-dialog.tsx` | The form of a group |
| `src/features/faq/faq-schema.ts` | Schemas, defaults, input and patch builders |
| `src/features/faq/queries.ts` | Queries, mutations, the optimistic reorders |
| `src/features/catalogue/sortable.tsx`, `category-tree.ts` | `SortableList`, `DragHandle`, `moveItem` (shared with the catalogue) |
| `src/features/legal/markdown.tsx` | The Markdown renderer of the preview |
| `src/lib/api/endpoints/faq.ts`, `src/lib/api/types/faq.ts` | Endpoint functions and types |
| `src/features/faq/faq-flows.test.tsx` | Component tests |
| `e2e/faq.spec.ts` | Browser test: drag a question to the top; the viewer |
| `mocks/modules/faq.ts` | The mock API |

The patterns used here (drag handle, confirmation, dialog form) are described in [`design-system/patterns.md`](../design-system/patterns.md).

## Not built, limits and known gaps

- No search and no filter on the page; the API's filters `groupId`, `ungrouped` and `isPublished` are not used.
- A question cannot be dragged from one group into another; the group is changed in its dialog.
- `publishedAt` of a question is not shown.
- For an admin without `content.manage` the fields of the question dialog are not locked; only the save button is disabled.
- `api.faqGroups.get` and `api.faqs.get` exist and are not called; `ungrouped` of the group list is not read.
