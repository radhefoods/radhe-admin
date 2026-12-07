# Patterns

How the shared parts are put together into pages. The rules a contributor follows are in [`CONTRIBUTING.md`](../../CONTRIBUTING.md); this document shows the shape each kind of page takes and which code carries it. The parts themselves are in [Components](components.md).

Reference code named by `CONTRIBUTING.md`: `src/features/orders/` (a list with URL state and bulk actions, a record page, confirmations with real numbers), `src/features/catalogue/stock-panel.tsx` (a panel with one dialog and a cursor list), `src/features/catalogue/variant-rows.tsx` (a table inside a form).

## The skeleton of a page

```tsx
// src/app/(panel)/settings/team/page.tsx: a page file sets the title and renders a view
export const metadata: Metadata = { title: "Team" };
export default function Page() {
  return <TeamView />;
}
```

```tsx
// the view
<RequirePermission permission="admin_users.read">
  <PageHeader title="Team" description="…" actions={<ActionButton … />} />
  <PageBody>…</PageBody>
  {/* dialogs */}
</RequirePermission>
```

Inside `PageBody`: `Card` for a group of content, `DataTable` for a list, `rounded-lg glass-inset` for a frame inside a card. See "Glass by role" in the [overview](README.md#principles).

## List pages

| Part | How |
| ---- | --- |
| State in the address | `useUrlState({ … })` from `src/lib/hooks/use-url-state.ts` returns `[values, set, clear]`. Search, filters, sort and page are query parameters, so a filtered list can be bookmarked and the back button returns to it. `set` writes the address in place (`window.history.replaceState`, no request to the server, no scrolling), starts from the address the browser has at that moment, drops `page` unless `page` is part of the change, and does nothing when nothing changes. `set` and `clear` are the same functions on every render. |
| Parameter kinds | `param.text(max)`, `param.oneOf(values)`, `param.oneOfOr(values, fallback)`, `param.id()`, `param.flag()`, `param.list(maxItems, maxLength)` (a repeated parameter), `param.page()`. Each checks what stands in the address against what the API accepts before it is sent on; a value that does not fit is dropped. |
| Filter row | `<FilterBar active onClear={clear}>` with `SearchField` first, then a `FilterSelect` per filter and a `SortSelect`. Only the filters, the search and the sorts the API offers; nothing client-side on top unless the page holds all rows. |
| Search | `SearchField` writes 300 ms after typing stops and holds back a text shorter than `minLength`, with a `hint` that says what is searched. Give it the value of the address and a function that writes it; never copy the address into a text state of your own, because the address may follow late and would take typed characters away. A field that is not in the address keeps its text in `useState` and asks the API with `useDebounced`. |
| Table | `DataTable` with `Column<T>[]`. The first cell holds the real link; `rowHref` makes the whole row lead there. Numbers and money use `meta.align: "right"`. `meta.from` drops columns on narrow screens. |
| Paging, counted lists | `Pagination` as `footer`, with `page` in the address (`param.page()`). |
| Paging, cursor lists | `useInfiniteQuery` with its pages under `[...queryKeys.x.list(query), "pages"]`, and `LoadMore` as `footer`. The total comes from a separate count request when the API has one. `error={list.isFetchNextPageError ? list.error : null}` so that a page that did not come is said under the rows. |
| Loading | `data={undefined}` gives skeleton rows; `refreshing` dims the rows while other rows are on their way. |
| Empty | The `empty` prop takes an `EmptyState` that says what belongs here and what to do next, and something else when filters are set. |
| Error | `error` and `onRetry`: with no rows the table is replaced by "This list could not be loaded" and "Try again". |
| Selection and bulk actions | `selection` on the table; the actions on the chosen rows sit above it (`src/features/orders/orders-bulk.tsx`). |
| Phone | Lists used on a phone pass `card`: below `sm` each row is a card in a labelled list. The card is `rounded-xl glass-card glass-lift` and links to the record. Lists without `card` scroll sideways inside their frame. |

`src/features/orders/orders-list.tsx` is the full example: eight parameters (`q`, `sort`, `customerId`, `status`, `paymentStatus`, `deliveryMethod`, `needsRefund`, `orderNumber`), search, filters, a sort, selection, cards and `LoadMore` with a count. Its empty state has a sentence for each case: no order of that number, nothing matches the search, no order waits for a refund, "Change the filters or clear them.", and "Orders appear here as soon as customers check out in the shop."

## Record pages

| Part | How |
| ---- | --- |
| Header | `PageHeader` with `back` to the list, the record's name or number as `title`, its `StatusBadge` in `badges`, the actions on the right. |
| Error branch | `if (pageFailed(query))` from `src/lib/query/page-state.ts`, never `if (query.isError)`. `pageFailed` is true when the request failed and there is no earlier answer, or the API says 404. A refetch that fails in the background keeps the record and a half-filled form on the page. |
| Loading | Skeletons in the shape of the page: a `PageHeader` whose title is a `Skeleton`, and blocks in `PageBody` (`src/features/orders/order-view.tsx`). |
| Facts | A `<dl>` grid of `Fact` for label and value; `Money`, `DateTime`, `AdminName`, `CustomerName` for the values. |
| History | `Timeline` with the entries the API keeps for the record, newest first, each with a tone. |
| Parts with another permission | Checked with `useCan()` or `Can`: the part is left out or explains (the payment card of an order needs `payments.read`). |
| Status changes | Buttons come from what the API allows for the record, never from the panel's guess. A change goes through a `ConfirmDialog`. |
| Wide tables inside | A plain `<table>` sits in `<ScrollX label="…">`. |

## Forms

| Part | How |
| ---- | --- |
| Schema | A zod schema that mirrors the API's validation, with the helpers of `src/lib/validation.ts` (`zText`, `zOptionalText`, `zEuros`, `zOptionalEuros`, `zInt`, `zOptionalInt`, `zVatRate`, `zTranslated`, `zTranslatedOptional`, `zBerlinDateTime`, `zId`). |
| Form | `const form = useZodForm(schema, { defaultValues })`. Fields are checked when left, then on every change once they were wrong. |
| Fields | The bound fields of `src/components/form` (`TextField`, `SelectField`, `MoneyField`, …). A custom control goes inside `Field` and takes `useControlProps()`. |
| Submit | `const { onSubmit, state, pending } = useSubmit(form, action)`; `<form onSubmit={onSubmit} noValidate>`; the submit button is `variant="primary"` with `loading={pending}`. |
| Mutation | `useMutation` with `meta: { silent: true }` (the form shows the error) and `meta.invalidates` naming what becomes stale. |
| Field errors of the API | `useSubmit` puts `details[].field` problems at their fields and focuses the first. `aliases` maps an API field to a differently named form field. |
| Errors with a known field | A code that belongs to one field is set there by hand: `form.setError("email", { type: "server", message: errorMessage(error) }, { shouldFocus: true })` for `ADMIN_EMAIL_TAKEN`. |
| Everything else | `<FormError state={state} />` above the buttons. |
| A record that changes underneath | `useFollowRecord(form, record, defaults)` for a form that saves "what differs from the record". Tables inside a form use `followRows`. |
| Save only what changed | A patch is built from the difference (`toAdminPatch` in `src/features/team/team.ts`); with nothing changed the dialog just closes. |

### Money, weight, dates, two languages

| Value | Typed as | Sent as | Parts |
| ----- | -------- | ------- | ----- |
| Money | Euros (`12.50`) | Whole cents, never a float | `MoneyField`, `zEuros`; `formatMoney`, `centsToInput`, `parseEuros` in `src/lib/format/money.ts` |
| Weight | Kilograms | Whole grams | `UnitField unit="kg" decimal`; `parseKilograms`, `gramsToInput`, `formatWeight` in `src/lib/format/weight.ts` |
| Date and time | German time (Europe/Berlin), whatever the device is set to | ISO date-time | `BerlinDateTimeField`, `zBerlinDateTime`; `formatDateTime` in `src/lib/format/dates.ts` |
| Text in two languages | English and German side by side | `{ en, de }` | `BilingualField`, `zTranslated`, `translatedDefaults` |

### Unsaved changes

A long form renders `<UnsavedGuard when={form.formState.isDirty} />` (`src/components/form/fields.tsx`).

| Way of leaving | What happens |
| -------------- | ------------ |
| Closing or reloading the tab | The browser's own question (`beforeunload`). |
| A link inside the panel to another page | The click is caught; a `ConfirmDialog` "Leave without saving?" with "Leave the page" and "Stay". |
| Navigation made by code (the search, a table row) | The code asks `heldByUnsavedChanges(href)` from `src/lib/unsaved.ts` before `router.push`; the guard opens the same dialog. |
| A link to the same page (other filters), a new tab, a download, another site | Not held. |
| The browser's back button | Not held; an open item in [`DECISIONS.md`](../../DECISIONS.md). |
| The session ends | The sign-in opens over the page; the form stays as it is. |

A dialog with a half-built record keeps a click outside from closing it (`onInteractOutside` in `src/features/roles/role-dialog.tsx`).

### Tables inside forms

The pack sizes of a product are rows of a table inside the product form, saved as a sequence of requests. The reference is `src/features/catalogue/variant-rows.tsx` with `product-schema.ts` (`planOf`) and `useSaveProduct` in `queries.ts`. When the record changes while the form is open, `followRows` (`src/components/form/rows.ts`) matches rows by id: a row changed here stays as typed, an untouched row takes the new values, an unsaved row stays at the end, a removed row is gone.

## Confirmations

Anything destructive or money-moving goes through `ConfirmDialog`.

| Element | Rule | Example (`src/features/team/edit-admin-dialog.tsx`) |
| ------- | ---- | ------- |
| Title | A question that names the record. | "Disable the account of Nisha Patel?" |
| Description | What will happen. | "Nisha is signed out everywhere at once and cannot sign in until the account is enabled again." |
| `facts` | The real values from the API. | "Role: old name → new name", "Status: Active → Disabled", "Signed out everywhere: the admin's name" |
| Confirm label | Says what it does. | "Disable and sign out" |
| `tone="danger"` | For what destroys or cannot be undone. | Disabling, deleting, resetting |
| `requireText` | For the few actions costly by accident. | Used in `src/features/reviews/review-view.tsx` |
| Extra inputs | As children, held as plain state, with `canConfirm`. | The temporary password of a reset |
| Error | Shown in the dialog, which stays open; `errorHelp` adds what helps. | |

After success: the dialog closes and a toast names the result.

## Dialogs or pages

| Use | For | Examples in the code |
| --- | --- | -------------------- |
| A page | A record with many fields, pictures or a table inside; anything worth a link. | New product (`/catalogue/products/new`), a discount code, a blog post, an announcement |
| A `Dialog` | A short form about one record, done without leaving the list. | Invite an admin, edit an admin, a role, an FAQ entry, import and export |
| A `ConfirmDialog` | One action with its consequences. | Status changes, refunds, resets, deletes |
| A `Popover` | A small picker next to its trigger. | The brand filter of the tracker |
| A `Sheet` | The navigation on small screens. | `AppShell` |

A dialog about one row keeps its record while it closes (`useDialogTarget` in `src/features/team/queries.ts`), so its text does not vanish before the dialog has. A form inside a dialog is keyed by the record's id and `updatedAt`, so it starts fresh when the record changed.

## Toasts or inline notices

| Situation | Shown as |
| --------- | -------- |
| An action succeeded | `notify.success("Role "Packer" saved")`, with a second line for a consequence ("Nisha was signed out everywhere."). |
| A mutation failed and nothing else shows it | A toast by itself: any mutation without `meta.silent`. |
| A form or a confirmation failed | Inline: at the field, in `FormError`, or in the dialog. The mutation is `silent`. |
| A list or a record could not be loaded | Inline, in place of the content, with "Try again". |
| A standing condition of the page | An `Alert` in the page: `warning` for something to fix ("Invoices cannot be issued yet"), `time` for a deadline or something shown once, `info` for an explanation, `danger` for a problem. |
| The session ended | Neither: the sign-in opens over the page. `notify.error`, `ConfirmDialog`, `useSubmit`, `DataTable` and `LoadMore` all skip session errors. |

## Errors

`errorMessage(error)` and `describeError(error)` from `src/lib/api/error-text.ts` turn an error into the panel's sentence. A documented code gets its own sentence; an unexpected error also shows the API's message and the request id, in `font-mono text-2xs`. Details of the error model are in the [API documents](../api/README.md).

## Loading

| Where | What |
| ----- | ---- |
| A list | Skeleton rows in `DataTable` (eight rows; five cards on a phone), each cell as wide as `meta.skeleton`. |
| A record or a section | `Skeleton` blocks in the shape of the content, inside a container with `aria-busy="true"` and a hidden `role="status"` sentence ("Loading the settings"). |
| A region without a known shape | `LoadingBlock`. |
| A button whose request runs | `loading` on the `Button`. |
| Rows being replaced | `refreshing` on `DataTable`. |
| The panel before the API answered | The splash of `PanelGate`. |

## Permissions in the interface

The model, the list of permissions and the server side are in [permissions](../security/permissions.md). In the interface:

| Level | Part | Without the permission |
| ----- | ---- | ---------------------- |
| Navigation | `visibleNavigation` | The entry is hidden. |
| Search | `CommandPalette` | The pages and the lookups the role cannot read are left out. |
| Page | `RequirePermission` | "Your role does not open this page", naming the permission and the role. |
| Query | `enabled: can("x.read")` | The API is not asked. |
| Action | `ActionButton` | Visible, disabled, with the hint "Your role does not include …". The admin learns that the action exists and who can do it. |
| Row actions | A condition on `useCan()` | The actions column or menu entries are left out (the Team list). |
| Section | `Can` or `useCan()` | Left out, or replaced by an explanation. |
| A record that is read-only for this role | The same dialog, locked | Fields disabled, a "Close" button instead of "Save" (a role opened without `roles.manage`). |

`read` and `manage` are independent: a page opens with `read`, a change needs `manage`. The API enforces everything; a `403` makes the panel ask again who is signed in, in case the role was edited.
