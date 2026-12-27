# Components

The shared components of the panel, by folder. Each entry names the file, what the component is for and its main props. Every component also takes `className` unless said otherwise. How they are combined into pages is in [Patterns](patterns.md); the tokens they use are in [Tokens and themes](tokens-and-themes.md).

| Folder | Holds |
| ------ | ----- |
| `src/components/ui/` | Primitives without knowledge of the shop. |
| `src/components/data/` | Tables, filters, pagination, charts. |
| `src/components/form/` | Fields bound to `react-hook-form`, the form helpers. |
| `src/components/domain/` | Parts that know the API: statuses, permissions, money, dates, customers. |
| `src/components/shell/` | The frame of the panel; see [Navigation](navigation.md). |

## The words of the shared parts

`src/components/ui/text.tsx`. The shared parts say a few words by themselves: "Previous", "Try again", "Clear all", "Not now", "optional", the sentence of a page a role does not open, the hint of a button a role does not allow, the sentence for an error. They read them from `useUiText()`. Without a provider that is `UI_TEXT_EN`, the English the panel always had.

`UiTextProvider` (prop `text: UiText`) puts other words in their place for everything inside it. One area uses it: Billing & Accounting, which also speaks German (`billingUiText(language)` in `src/features/billing/use-billing.ts`, mounted by `BillingFrame`). The parts that read it: `Pagination`, `DataTable`, `FilterBar` and `SearchField`, `FormError` and `Field`, `ConfirmDialog`, `DialogContent`, `RequirePermission` and `ActionButton`. `LoadingBlock` takes its word as the prop `label`. Two things stay English everywhere: the label of `requireText` in a `ConfirmDialog` and the global toast of a mutation without `meta.silent`; the area uses neither.

A new shared part that says a word by itself takes it from `useUiText()` and gets a key in `UiText`, in English in `UI_TEXT_EN`.

## Buttons and controls

### Button

`src/components/ui/button.tsx`. Exports `Button`, `buttonVariants`, `ButtonProps`. A native `<button type="button">` unless `type` is given.

| Prop | Values | Notes |
| ---- | ------ | ----- |
| `variant` | `primary`, `secondary` (default), `ghost`, `soft`, `danger`, `danger-outline`, `link` | Every button is a compact rounded rectangle (`rounded-ctl`, 8 px). `primary` is the one primary action of a screen (the leaf, lit from above; a little brighter on hover, a little darker under the press). `danger` is the destructive confirm. `danger-outline` opens something destructive. `link` looks like a link. |
| `size` | `sm` (`h-ctl-sm`: 28 px, 36 px under a finger), `md` (`h-ctl`: 32 px, 40 px under a finger; default), `lg` (36 px, 44 px under a finger), `xl` (48 px), `icon` (`size-ctl`), `icon-sm` (`size-ctl-sm`) | "Under a finger" is `@media (pointer: coarse)`: a phone or a tablet. `xl` is meant for the jobs done on a phone with a thumb; today only the styleguide renders it (the order page sizes its buttons with `max-sm:h-12`). Dialog footers and the save of a form use `lg`. |
| `loading` | boolean | Shows a `Spinner` in place of the icon, disables the button, sets `aria-busy`. |
| `icon` | node | Placed before the label. An icon passed as a child works too. |
| `asChild` | boolean | Renders the child (a `Link`, an `<a>`) with the look of a button (Radix `Slot`). |

An icon-only button needs an `aria-label`.

### Input, Textarea, Select

`src/components/ui/input.tsx`. All share `controlClass` (border, focus ring, disabled and read-only fill, red border under `aria-invalid`). Under a finger the text of a field is 16 px (`pointer-coarse:text-base`), so a phone does not zoom into it.

| Component | Is | Notes |
| --------- | -- | ----- |
| `Input` | `<input>`, `h-ctl` (32 px; 40 px under a finger), 8 px corners, `type="text"` by default | Takes every input prop. The frame is `controlClass`: a bright fill (`bg-field`) with a hairline and a line of light on top. |
| `PasswordInput` | An input with a show/hide button | The button has `aria-label` "Show the password" / "Hide the password" and `aria-pressed`. |
| `InputGroup` | An input with something inside the frame | Props `before`, `after`, `inputClassName`. |
| `Textarea` | `<textarea>`, at least 80 px high | The same frame and corners as an `Input`. |
| `Select` | The browser's own `<select>` with a drawn chevron | Chosen on purpose: quick with a keyboard, right on a phone. Options are plain `<option>` children. |

In a form use the bound fields below, not these directly.

### Checkbox, Switch, RadioGroup, Tabs

`src/components/ui/controls.tsx`, built on Radix.

| Component | Props of note | Notes |
| --------- | ------------- | ----- |
| `Checkbox` | `checked` (`true`, `false`, `"indeterminate"`), `onCheckedChange`, `disabled` | Shows a minus when indeterminate. Needs a label (`<label htmlFor>` or `aria-label`). |
| `Switch` | `checked`, `onCheckedChange`, `disabled` | The leaf gradient when on; the thumb is white in both themes. A pill: it says a state. |
| `RadioGroup`, `RadioItem` | `value`, `onValueChange`; each item a `value` and an `id` for its label | A vertical group by default. |
| `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` | Radix Tabs props (`value`, `onValueChange`) | A line across the page with the names of the tabs on it and no box around them (`tabListClass`); it scrolls sideways without a scrollbar when they do not fit. The tab in use is drawn in ink and carries the leaf under it (`tabClass`); another takes a grey line under the pointer. 36 px high, 44 px under a finger. |
| `tabClass`, `tabListClass` | class strings | The look of a tab and of the strip, for links or buttons that act as tabs: `tabClass` also reacts to `aria-current="page"`. Used by the settings tabs and the views of Payments; the strip goes inside an element with the page's `gutter`. |

## Surfaces and notices

`src/components/ui/surface.tsx`.

| Component | Props | Notes |
| --------- | ----- | ----- |
| `Card` | props of `<section>` | `glass-card rounded-xl`: a bright flat pane with a hairline, 12 px corners. |
| `CardHeader` | `title`, `description?`, `actions?` | An `<h2>`, 14 px semibold, with a hairline below. |
| `CardBody` | props of `<div>` | The padding of a card. |
| `CollapsibleCard` | `title` (a string), `open`, `onOpenChange`, `summary?`, `flags?`, children, props of `<section>` | A card that folds down to its header. The header is one `<button>` inside the `<h2>` (`aria-expanded`, `aria-controls`), with a chevron that turns, the title, one quiet line (`summary`, cut with an ellipsis) and badges at the right edge (`flags`). The button and the region are named by the title alone; the summary is its description. What is inside slides open and shut (the `fold` utility, 280 ms; at once under `prefers-reduced-motion`). Folded away it stays mounted, so a form keeps everything typed into it, and it is `inert` and not visible: out of reach of the keyboard and of screen readers. The page keeps `open`; the component remembers nothing. Put a `CardBody` inside. Fields inside go into a `<fieldset>` of their own when a role may only read: a button inside a disabled `<fieldset>` would be disabled with it. Used by the sections of the product form. |
| `Alert` | `tone`: `info` (default), `success`, `time`, `warning`, `danger`; `title?`, `actions?`, children | An inline notice with an icon per tone (`rounded-lg`). `info` is blue (the `moving` tokens). `danger` has `role="alert"`, the others `role="status"`. `time` and `warning` are gold. Links inside are styled. |
| `EmptyState` | `title`, `icon?`, `action?`, children | Says what belongs here and what to do next. The icon sits in a quiet round chip. |
| `Fact` | `label`, children | A `<dt>`/`<dd>` pair; put several in a `<dl>` grid. |
| `FactRows` | `rows: { label, value, strong? }[]` | Rows with hairlines in a `glass-inset` frame; `strong` prints the value larger. Used by `ConfirmDialog`. |
| `Skeleton` | `className` for width and height | A shimmering bar, `aria-hidden`. |
| `Separator` | | A hairline `<hr>`. |
| `Kbd` | props of `<kbd>` | A key cap (`/`, `Esc`). |

### Badge and CountBadge

`src/components/ui/badge.tsx`.

| Component | Props | Notes |
| --------- | ----- | ----- |
| `Badge` | `tone` (default `neutral`), `dot` (default `true`), `live` (default `false`) | A pill 22 px high with a dot and a word: the one shape the panel keeps round, because it says a state. `dot={false}` for labels that are not a status ("You", "System", "Guest"). `live` pulses the dot. |
| `CountBadge` | `count`, `tone` | A round count, 18 px high; renders nothing for 0, "99+" above 99. Used next to navigation entries, on a tab and in the list of what waits. |
| `toneClass` | `Record<Tone, { badge, dot }>` | The classes of each tone, for a component that needs the dot alone (`Timeline`). |

For the status of a record use `StatusBadge`, not `Badge`.

### Spinner and LoadingBlock

`src/components/ui/spinner.tsx`. `Spinner` is a turning ring, decorative (`aria-hidden`); the element that waits carries `aria-busy`. `LoadingBlock` (`label`, default "Loading") is a centred spinner with `role="status"` for a region that loads.

### ScrollX

`src/components/ui/scroll-x.tsx`. Wraps a plain `<table>` that can be wider than a phone. Prop `label` (required): what is inside, for a screen reader. While the content overflows, the frame becomes a focusable `role="region"` with that label; while everything fits, it is not a tab stop.

### useFits

`src/lib/hooks/use-fits.ts`. For a table with too many columns to scroll: `const [frame, fits] = useFits<HTMLDivElement>()`. Put `ref={frame}` on the element around the table and show the table while `fits`, another layout otherwise. It measures the frame, not the window, remembers the width the table needed and answers `true` again when the frame is that wide. Without a layout (a test) everything fits. Used by the products of "Cost & profit".

## Overlays

### Dialog and Sheet

`src/components/ui/dialog.tsx`, on Radix Dialog.

| Part | Props | Notes |
| ---- | ----- | ----- |
| `Dialog`, `DialogTrigger`, `DialogClose` | Radix (`open`, `onOpenChange`) | |
| `DialogContent` | `size`: `sm` (max-w-md), `md` (max-w-lg, default), `lg` (max-w-2xl), `xl` (max-w-4xl); `hideClose` | Centred from `sm` on; on a phone it rises from the bottom edge. `glass-float edge-brand`, 16 px corners. A close button labelled "Close" unless `hideClose`. |
| `DialogHeader` | `title`, `description?` | Renders the Radix title and description. Without a description a hidden one is added, so the dialog is always described. |
| `DialogBody` | props of `<div>` | The part that scrolls. |
| `DialogFooter` | props of `<div>` | Buttons; stacked in reverse on a phone, right-aligned from `sm` on. |
| `Sheet`, `SheetContent`, `SheetTitle`, `SheetDescription`, `SheetTrigger`, `SheetClose` | `side`: `right` (default) or `left` | A panel flush against an edge of the window, as tall as the window, at most 32 rem wide; only its inner corners are round. The navigation drawer is the one use (`side="left"`). |

### ConfirmDialog

`src/components/ui/confirm-dialog.tsx`, on Radix AlertDialog (`role="alertdialog"`). The confirmation of anything destructive or money-moving.

| Prop | Type | Notes |
| ---- | ---- | ----- |
| `open`, `onOpenChange` | | Controlled. Cannot be closed while the action runs. |
| `title` | node | A question. |
| `description` | node | What will happen. Default "Check before you go on." |
| `facts` | `{ label, value, strong? }[]` | The real numbers, shown with `FactRows`. |
| children | node | Extra inputs between facts and buttons (a `ReasonField`, a select). |
| `confirmLabel` | string | Says what it does. |
| `cancelLabel` | string | Default "Not now". |
| `tone` | `primary` (default) or `danger` | The variant of the confirm button. |
| `requireText` | string | The admin must type this text (case ignored) to enable the button. |
| `canConfirm` | boolean | `false` while the extra inputs are not valid. |
| `onConfirm` | `() => Promise<unknown> \| unknown` | The dialog waits, closes when it resolves, stays open with the error when it rejects. |
| `errorHelp` | `(error) => node` | Added under the error (a link to where it is fixed). |

The focus starts on cancel (Radix AlertDialog), so Enter does not confirm by accident. The error is shown with `describeError`, including the request id of an unexpected error. A session error is not shown: the sign-in takes over.

### Menus, Popover, Tooltip

`src/components/ui/menu.tsx`, on Radix.

| Part | Props of note | Notes |
| ---- | ------------- | ----- |
| `DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent` | `align` (default `end`), `sideOffset` (default 6) | `glass-float rounded-lg`. An entry is as high as a control (`min-h-ctl`); the one under the pointer or the keyboard takes a quiet fill (`bg-ink/7`). |
| `DropdownMenuItem` | `danger`, `disabled`, `onSelect`, `asChild` | `danger` colours a destructive entry. An icon as first child is sized and coloured by the item. |
| `DropdownMenuCheckboxItem`, `DropdownMenuLabel`, `DropdownMenuSeparator`, `DropdownMenuGroup` | | |
| `Popover`, `PopoverTrigger`, `PopoverContent`, `PopoverAnchor`, `PopoverClose` | `align` (default `start`) | A floating panel 18 rem wide for a picker (`src/features/fulfilment/brand-filter.tsx`) or a short list (what waits, in the top bar). |
| `Tooltip` | `content`, `side` (default `top`), `align` | Wraps one element; shows on hover and keyboard focus. Renders only the child when `content` is empty. A disabled button is wrapped in a focusable element by the caller (see `ActionButton`). |
| `TooltipProvider` | | Mounted once in `src/components/providers.tsx` (`delayDuration={250}`). |

### Toasts

`src/components/ui/toast.tsx`. `Toaster` is mounted once in `providers.tsx` (bottom right, at most four, close button, live region labelled "Notifications"). Pages call `notify`:

| Call | Shows |
| ---- | ----- |
| `notify.success(title, description?)` | A result: "Role "Packer" saved". |
| `notify.info(title, description?)` | Something to know that is not an error. |
| `notify.error(error, title?, describe?)` | The panel's sentence for the error (`describeError`); for an unexpected error also the API's message and the request id, and it stays 12 s instead of 7 s. A session error shows nothing. `describe` puts another sentence in its place: Billing & Accounting passes its German and English one (`useBilling().fail`). |

A mutation without `meta.silent` reports its failure through `notify.error` by itself (`createQueryClient` in `src/lib/query/client.ts`).

## Data

### DataTable

`src/components/data/data-table.tsx`. The table of every list. It shows the rows it is given: paging, sorting and filtering are the API's.

| Prop | Type | Notes |
| ---- | ---- | ----- |
| `caption` | string | What the table lists, for screen readers. |
| `columns` | `Column<T>[]` | TanStack column definitions. |
| `data` | `T[] \| undefined` | `undefined` while the first page loads: eight skeleton rows. |
| `getRowId` | `(row) => string` | |
| `refreshing` | boolean | Other rows are on their way: the shown rows are dimmed. |
| `error`, `onRetry` | | With no data, an `Alert` "This list could not be loaded" with "Try again". |
| `empty` | node | Shown in a card instead of the table when there are no rows. |
| `rowHref` | `(row) => Route` | The row leads to its record on click (Ctrl/⌘ click opens a tab; a click on a link, button or checkbox inside is left alone; selected text is not a click). Asks `heldByUnsavedChanges` first. |
| `selection` | `TableSelection<T>` | `selected` (a set of ids), `onChange`, `canSelect?`, `label(row)` for the checkbox, `inverse?` (every row starts ticked and unticking leaves one out). Adds a "Select all rows" checkbox. |
| `card` | `(row) => node` | Below `sm`, a card per row in a labelled list instead of the table. |
| `footer` | node | `Pagination` or `LoadMore`. |

`ColumnMeta` (`meta` of a column):

| Key | Values | Effect |
| --- | ------ | ------ |
| `align` | `left`, `right`, `center` | `right` also sets `tabular`. |
| `from` | `sm`, `md`, `lg`, `xl`, `@3xl` | The column appears from this width on. `@3xl` counts the width of the nearest `@container` instead of the window: for a table that stands in a column of a page. |
| `className` | | Classes for the cells. |
| `skeleton` | a width class | The width of the loading placeholder (default `w-24`). |
| `sort` | `ascending`, `descending`, `none` | Sets `aria-sort` on the header when the API sorts by this column. |

The table is "lined": a hairline under the head and under every row, no stripes, 13 px cells, rows about 37 px high. The head is `bg-head` (opaque) and, from `lg` on, sticks right under the top bar (`lg:top-bar`, 48 px). A row that leads somewhere takes a tint of the leaf under the pointer; a selected row is `bg-accent-soft`.

### FilterBar, FilterSelect, SortSelect, SearchField

`src/components/data/filter-bar.tsx`.

| Component | Props | Notes |
| --------- | ----- | ----- |
| `FilterBar` | children, `active`, `onClear`, `clearLabel` (default "Clear all") | A `role="search"` row. The clear button shows when `active` and `onClear` are set. |
| `FilterSelect<T>` | `label`, `value`, `options: { value, label }[]`, `onChange(value \| undefined)` | One filter as a chip with a menu, in the shape and the height of a field. Not set, it is quiet like a field; set, it is tinted with the leaf (`bg-accent-soft`, `text-accent-text`), shows the choice and gets a button "Remove the filter …". |
| `SortSelect<S>` | `value`, `options`, `onChange` | A `FilterSelect` labelled "Sort". Nothing chosen means the API's default order. |
| `SearchField` | `value`, `onChange`, `label`, `placeholder`, `minLength` (default 0), `hint` | Writes its value 300 ms after typing stops, once, and not at all when the text ends where it began. A text shorter than `minLength` is not sent and `hint` appears under the field. `label` is for screen readers. A clear button appears when there is text and empties field and search at once. The field owns what is typed: `value` replaces the text only when it changes to something the field did not write (`useSearchText`). |

`statusOptions(table)` from `src/lib/status/index.ts` turns a status table into filter options.

A page that builds a chip of its own (a filter that arrived through a link, a picker with a popover) takes its look from the same file, so every chip of the panel is one shape: `chipClass(set, className?)` for the frame, `chipTriggerClass(set)` for what opens the choices, `chipRemoveClass` for the button that takes a set chip away, `searchInputClass` for a small search field. Used by the category chip of Products, the brand chip and the product chip of Fulfilment & Returns, `FilterChip` of Notifications, and the chips of Orders and Invoices.

### Pagination and LoadMore

`src/components/data/pagination.tsx`.

| Component | Props | For |
| --------- | ----- | --- |
| `Pagination` | `page`, `limit`, `total`, `totalPages`, `onPage`, `noun` | Lists the API counts: "25 to 48 of 57 products" and, with more than one page, a bar of buttons: "Previous", the page numbers (`aria-label="Page 3"`, the one in use with `aria-current="page"` and the leaf gradient), "Next". `pageWindow` chooses the numbers: all of them up to seven pages, otherwise the first, the last, the current one and its neighbours; the pages between are behind "…" ("Pages 5 to 19"), which opens "Jump to page": a grid of numbers for up to 50 pages, a number to type for more. Renders nothing when `total` is 0. |
| `LoadMore` | `shown`, `total?`, `noun`, `hasMore`, `loading`, `onLoadMore`, `error?` | Cursor lists: "Showing 50 of 213 orders" (or without the total while it is unknown), "Load more"; at the end "213 orders, that is all". With `error` it says that the next rows could not be loaded and the button reads "Try again". |

Both announce their text politely (`aria-live="polite"`).

### Charts

`src/components/data/charts.tsx`. SVG drawn with the tokens; used by the Analytics tab of the start page (`src/features/analytics`). Every chart takes `caption` (for screen readers).

| Component | Props | Shows |
| --------- | ----- | ----- |
| `LineChart` | `labels`, `series: Series[]`, `format`, `formatTick?`, `height` (240) | Lines over time; the `primary` series with a soft area, `previous` dashed. A hover tooltip; the numbers again as a hidden table. |
| `BarChart` | same, `height` (160) | Bars over time, one series. |
| `Donut` | `slices: Slice[]`, `format`, `centre?: { value, label }` | A ring with a legend. |
| `ShareBars` | `rows: { key, label, share, value }[]` | Horizontal bars by share. |
| `Funnel` | `steps: { key, label, value, tone? }[]` | Each step as a bar against the first. |

`Series` is `{ key, label, values, variant, pointLabels? }`. `SeriesVariant` decides the colour: `primary` (`--accent`), `previous` (`--ink-subtle`), `danger` (`--danger-dot`), `secondary` (`--success-dot`). `CATEGORICAL` is the order of colours for slices.

## Forms

### Form helpers

`src/components/form/form.tsx`.

| Export | Is |
| ------ | -- |
| `useZodForm(schema, options?)` | `useForm` with the zod resolver and `mode: "onTouched"`: a field is checked when it is left, then on every change once it was wrong. |
| `useSubmit(form, action, { aliases? })` | Returns `{ onSubmit, state, reset, pending }`. Runs the action; field errors of the API (`details[].field`) go to their fields, the rest into `state` for `FormError`. `aliases` maps an API field name to a form field name. |
| `FormError` | Prop `state`. An `Alert` with what the API refused and no field could show, with unplaced field problems and the request id. |
| `applyFieldErrors(form, error, aliases?)` | What `useSubmit` uses; returns the problems that belong to no field. |
| `useFollowRecord(form, record, defaults)` | Keeps an open form in line with its record: untouched fields take new values, typed ones stay. |
| `Field` | A label, its control, a hint and an error. Props: `label`, `hint?`, `error?`, `required?`, `optional?`, `aside?`, `htmlFor?`. The error and hint are tied to the control with `aria-describedby`. |
| `useControlProps()` | `{ id, aria-describedby, aria-invalid }` for a custom control inside a `Field`. |
| `fieldMessage(form, name)` | The error text of a field. |

Bound fields take `form`, `name`, `label`, `hint?`, `required?`, `optional?`, `aside?`, `fieldClassName?` plus the props of their control:

| Component | Control |
| --------- | ------- |
| `TextField` | `Input`; `PasswordInput` when `type="password"`. |
| `TextareaField` | `Textarea`. |
| `SelectField` | `Select` with `<option>` children. |

### Specialised fields

`src/components/form/fields.tsx`. Same bound props (without `aside`).

| Component | Extra props | Notes |
| --------- | ----------- | ----- |
| `MoneyField` | | A euro amount with a `€` inside the frame, `inputMode="decimal"`. The form holds the typed text; the schema (`zEuros` in `src/lib/validation.ts`) makes whole cents of it. |
| `UnitField` | `unit?`, `decimal?` | A number with a unit after it (`%`, `days`, `kg`). |
| `BerlinDateTimeField` | | `datetime-local`, read as German time (Europe/Berlin) whatever the device is set to; default hint "German time." Schema: `zBerlinDateTime`. |
| `DayField` | | `type="date"`. |
| `SwitchField` | `form`, `name`, `label`, `hint?`, `disabled?` | A `Switch` with its label and explanation beside it. |
| `CheckboxField` | same | A `Checkbox` with its label. |
| `BilingualField` | `requiredEn?`, `multiline?`, `rows?`, `maxLength?`, `mono?`, `placeholder?: { en?, de? }` | `name` is the object with `en` and `de`. Two controls side by side with `EN` / `DE` tags and `lang` set. A language still empty while the other is filled gets a badge "German is missing". Schema: `zTranslated`. |
| `UnsavedGuard` | `when`, `text?` | While `when` is true: closing the tab asks, and so does a link inside the panel, the search and a table row. `text` (`{ title, description, leave, stay }`) replaces the English words of the question. See [Patterns](patterns.md#unsaved-changes). |

### ReasonField

`src/components/form/reason-field.tsx`. A labelled textarea with its limit in view ("12 / 500"), for the extra inputs of a `ConfirmDialog`, which holds them as plain state. Props: `label`, `value`, `onChange`, `maxLength`, `required?`, `hint?`, `error?`, `rows?` (3), `placeholder?`.

### RichTextEditor

`src/components/rich-text/rich-text-editor.tsx`. A formatted text that is stored as HTML, built on Tiptap 3 (`@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-table`, `@tiptap/extension-text-align`, `@tiptap/pm`). It is not bound to a form: the page holds the text. Used by the long description of a category and, with `format="email"`, by the text of the [email composer](../features/email-composer.md).

| Prop | Meaning |
| ---- | ------- |
| `label` | The accessible name of the text field and of its toolbar ("Formatting of the English text"). The visible heading is the page's. |
| `lang?` | The language of the text, for spell checking and screen readers. |
| `initialHtml` | The text at the start. Later changes of the prop are ignored; use the handle. |
| `editable?` | `false` shows the text without a toolbar, `aria-readonly`. |
| `format?` | `"page"` (the default) or `"email"`: what the editor allows and writes, after what the API keeps of that kind of text (below). |
| `pictures?` | Email format only. `{ urls, upload? }`: the addresses of the pictures that belong to the text (any other picture is dropped), and the function that uploads a file and answers its address. With `upload` the toolbar has "Picture". |
| `onReady(text)`, `onChange(text)` | `text` is `{ html, blank }`: the HTML that would be sent (`""` for an empty editor) and whether it has no visible character. `onReady` once after the first rendering, `onChange` after every change by the admin. |
| `describedBy?`, `invalid?` | The ids of the lines that describe the field, and `aria-invalid`. |
| `ref` | `RichTextHandle`: `load(html, pictures?)` replaces the text without calling `onChange` and returns `{ html, blank }` (`pictures`: the addresses that belong to the new text); `focus()`. |

The toolbar: paragraph, heading 2, 3 and 4; bold, italic, underline, strikethrough; bullet list, numbered list; align left, centre, right, justify; link (a dialog with the address and "Open in a new tab"; "Change the link" and "Remove the link" on a link); a "Table" menu (insert, rows and columns, header row, merge and split cells, remove); quote; horizontal line; undo, redo; clear formatting. It is one tab stop: the arrow keys, Home and End move inside it. A button that does nothing at the cursor is `aria-disabled`, not `disabled`, so it keeps its place in that order. The keyboard shortcuts of the library work in the text (Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Z; Tab moves between the cells of a table).

**The email format** differs in four points. Pictures: "Picture" opens a dialog with a file and an optional description; the file is uploaded first and then inserted by the address the API answers (`img` with `src`, `alt`, `width`). A pasted or dropped picture, a `data:` address and an address from elsewhere are dropped. Links start with `https://`, `http://`, `mailto:` or `tel:` and have no "Open in a new tab". There is no justified text. A text that holds only a picture is not blank.

`extensions.ts` says what the editor allows (`richTextExtensions(format, { knownPicture })`): no heading 1, no code, no colours, sizes or, in the page format, pictures (a pasted text loses them). `html.ts` has `storedHtml(html)`, which turns the editor's HTML into what is sent (only the attributes the API keeps, `text-align` as `style="text-align:center"`, no column widths, the header row in a `thead`, no empty paragraphs at the end), `isBlankHtml`, `htmlLength` (characters as the API counts them), `linkProblem` (each takes the format as its last argument) and the limits `RICH_TEXT_MAX_LENGTH` (50,000) and `RICH_TEXT_COUNT_FROM` (45,000). The look of the text is the class `.rich-text` in `src/app/globals.css`.

### Rows of a table inside a form

`src/components/form/rows.ts`. `followRows({ typed, previous, next, idOf })` returns the rows a form shows after its record changed underneath, matching rows by id. Used by the product forms.

## Status and permission

### StatusBadge

`src/components/domain/status-badge.tsx`. Props `kind`, `value`. Looks the status up with `statusMeta(kind, value)` and renders a `Badge` in its tone with its label. A status the panel does not know is grey with the API's name made readable.

`kind` is a key of `STATUS_TABLES` in `src/lib/status/index.ts`:

| `kind` | Statuses and tones |
| ------ | ------------------ |
| `order` | `pending_payment` neutral, `confirmed` attention, `processing` moving, `dispatched` moving, `delivered` success, `cancelled` neutral, `returned` neutral |
| `payment` | `pending` neutral, `authorized` moving, `paid` success, `failed` danger, `refunded` neutral |
| `return` | `requested` attention, `approved` planned, `rejected` danger, `completed` success, `cancelled` neutral |
| `refund` | `pending` attention, `processing` moving, `completed` success, `failed` danger, `cancelled` neutral |
| `notification` | `queued` planned, `sending` moving, `sent` success, `failed` danger, `skipped` neutral, `cancelled` neutral |
| `product` | `draft` neutral, `active` success, `archived` neutral |
| `customer` | `active` success, `blocked` danger, `deleted` neutral ("Deleted account") |
| `admin` | `active` success, `disabled` neutral |
| `legal` | `draft` neutral, `published` success |
| `invoiceType` | `invoice` planned, `credit_note` moving |
| `banner` | `live` success, `scheduled` planned, `expired` neutral, `inactive` neutral |
| `homepageSection` | `live` success, `scheduled` planned, `expired` neutral, `inactive` neutral |
| `blogPost` | `draft` neutral, `scheduled` planned, `published` success |
| `quotation` | `new` attention, `draft` moving, `sent` planned, `accepted` success, `declined` neutral, `cancelled` neutral |
| `discount` | `active` success, `scheduled` planned, `expired` neutral, `exhausted` neutral, `inactive` neutral |
| `discountUse` | `reserved` attention ("At checkout"), `used` success ("Paid"), `released` neutral ("Not paid") |
| `issue` | `open` attention, `in_review` moving, `resolved` success, `rejected` neutral, `cancelled` neutral |
| `review` | `pending` attention, `published` success, `rejected` neutral |
| `referral` | `registered` planned, `qualified` success, `void` neutral |
| `rewardTransaction` | `done` success, `reserved` attention ("Waiting for payment"), `spent` success, `released` neutral ("Given back") |
| `rewardUse` | `reserved` attention ("Waiting for payment"), `used` success ("Spent"), `released` neutral ("Given back unpaid") |
| `cart` | `active` moving, `inactive` neutral, `abandoned` attention, `converted` success |
| `cartCheckout` | `not_started` neutral, `started` attention ("Waiting for payment"), `paid` success, `given_up` neutral |
| `cartStep` | `cart` neutral, `checkout` moving, `payment` attention, `paid` success |

A label is the API's name made readable by `humanize` unless the table gives another (in brackets above). A new status kind is added to `STATUS_TABLES` and to `STATUS_TITLES` of the styleguide.

### RequirePermission, ActionButton, Can

`src/components/domain/permission.tsx`. The permission model is in [permissions](../security/permissions.md).

| Component | Props | Does |
| --------- | ----- | ---- |
| `RequirePermission` | `permission`, children | Renders the children with the permission. Without it an `EmptyState` "Your role does not open this page" that names the permission and the admin's role. |
| `ActionButton` | `permission`, `blocked?`, all `Button` props | A button that changes data. Without the permission it stays visible and disabled, with a tooltip "Your role does not include …". `blocked` disables it with another reason although the role allows it (the status of the record). The disabled button sits in a focusable `role="group"` that carries the hint. |
| `Can` | `permission`, children, `fallback?` | Renders a whole section only with the permission. |

For a condition in code use `useCan()` from `src/lib/auth/auth-provider.tsx`.

## Values

`src/components/domain/values.tsx`.

| Component | Props | Does |
| --------- | ----- | ---- |
| `Money` | `cents`, `muted?` | Whole cents printed with `formatMoney`, tabular, never wrapped. A dash for `null`. `muted` shows a zero quietly. |
| `DateTime` | `value`, `short?` | A `<time>` in German time. `short` gives "Today, 10:05" for lists. The tooltip holds the full date and how long ago. A dash for no value. Renews every 15 s through `useNow`. |
| `AdminName` | `id`, `admin?` | Who did something: the name the API gave, or looked up in the team list (needs `admin_users.read`), or "Admin …a1b2c3". `useAdminNames()` is the same as a function. |
| `CopyButton` | `value`, `label` | Copies and shows a check for 1.8 s; the label becomes "Copied". |
| `Thumb` | `src`, `alt?`, `size?` (40) | A square picture frame with lazy loading; empty and `bg-sunken` without a picture. |
| `TwoLine` | `primary`, `secondary?` | Two truncated lines in a table cell. |

## Other domain parts

| Component | File | Props | Does |
| --------- | ---- | ----- | ---- |
| `Timeline` | `src/components/domain/timeline.tsx` | `entries: TimelineEntry[]` (`key`, `at`, `title`, `by?`, `note?`, `tone?`) | The history of a record as an ordered list with a toned dot per entry, the time, who did it and a quoted note. "Nothing has happened yet." when empty. The caller passes the entries newest first. |
| `PdfDialog`, `usePdfFile` | `src/components/domain/pdf-viewer.tsx` | `usePdfFile(document, load)` returns `{ url, open, close, loading, download }`; `PdfDialog` takes `pdf`, `title`, `description?` | A PDF of the API (invoice, quotation) fetched with the session, shown in an `<iframe>` inside an `xl` dialog, with "Open in a new tab" and "Download". The local file is released when the viewer closes. |
| `PictureDialog` | `src/components/domain/picture-dialog.tsx` | `picture: { sizes, title, alt? } \| null`, `onOpenChange` | A picture at the API's large size in an `xl` dialog with "Open in a new tab". |
| `Stars` | `src/components/domain/stars.tsx` | `value`, `label?` ("Rating"), `size?` (`sm`, `md`) | Five stars, the filled ones gold; `role="img"` with "Rating: 4 of 5 stars". |
| `KindBadge` | `src/components/domain/customer.tsx` | `kind` (`registered`, `guest`) | Whether a customer has an account. |
| `GuestBadge` | same | `isGuest` | "Guest" on an order made without an account; nothing otherwise. |
| `CustomerName` | same | `customer` | The name as a link to the customer page for an admin with `customers.read`; plain text otherwise. A closed account reads "Deleted account". |
| `CustomerCell` | same | `customer`, `secondary?` | A `TwoLine` with the name over the email. |
| `customerOf(id, ref)` | same | | Builds the customer object from an id and the reference the API put next to it. |

## Icons

Every icon is from `lucide-react`, imported by name (`import { Pencil } from "lucide-react"`).

| Rule | How the code does it |
| ---- | -------------------- |
| Size comes from the container | `Button` sizes its SVG children (`[&_svg]:size-4`, `size-3.5` for `sm`, `size-5` for `xl`); menu items and `EmptyState` do the same. Elsewhere set `className="size-4"`. |
| Colour is the text colour | Icons use `currentColor`; set `text-ink-subtle`, `text-accent-text`, a tone `-fg`. |
| Decorative icons are hidden | `aria-hidden="true"` on an icon next to text. |
| An icon alone needs a name | The button around it has `aria-label` ("Actions for Nisha Patel", "Open the navigation"). |
| One icon per meaning | The navigation entry's icon (`src/components/shell/nav.ts`) is reused for that area in the search and in empty states. |

The logo is not an icon: `Logo` and `FeatherMark` in `src/components/shell/logo.tsx` serve ready-made images from `public/brand/`. In the dark theme `Logo` shows the feather with "Radhe" set in `font-display`, because the wordmark is navy.
