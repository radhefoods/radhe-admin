# Accessibility

What the code does so that the panel can be used with a keyboard, a screen reader, a phone and in either theme; what is checked by a machine; and what still needs a person. The rule for contributors is one paragraph in [`CONTRIBUTING.md`](../../CONTRIBUTING.md) ("Accessibility"); this document shows where each part of it lives.

The target the automatic test checks against is WCAG 2.1 levels A and AA (`e2e/accessibility.spec.ts`).

## What the shared code does

### Names and labels

| Standard | Where |
| -------- | ----- |
| Every control has a label tied to it. | `Field` renders `<label htmlFor>`; `SwitchField`, `CheckboxField` and `BilingualField` do the same for their controls (`src/components/form`). |
| A placeholder is not a label. | `SearchField` takes a required `label`, rendered `sr-only`. |
| Hints and errors are read with the field. | `Field` sets `aria-describedby` to the error and the hint, and `aria-invalid` when there is an error (`useControlProps`). |
| Required fields. | A red `*` that is `aria-hidden`; the control itself carries `required` or `aria-required` where it applies. |
| Icon-only buttons have a name. | `aria-label` on the button: "Open the navigation", "Search", "Close", "Actions for <name>", "Remove the filter <label>", "Clear the search", "Show the password". |
| Icons next to text are decorative. | `aria-hidden="true"`; `Spinner` is always hidden, and the waiting element carries `aria-busy`. |
| Tables say what they list. | `DataTable` has a hidden `<caption>`; headers are `<th scope="col">`; a sorted column gets `aria-sort`. A column without a visible header has a hidden one ("Actions"). |
| Row checkboxes are named. | `selection.label(row)` ("Include RF-1084") and "Select all rows". |
| Both languages are announced. | `BilingualField` sets `lang` on each control and names the tag ("EN English"). |
| Charts have their numbers. | `LineChart`, `BarChart` and `Donut` draw an SVG with `role="img"` and the caption as its name; the line and bar charts repeat their numbers in a hidden table, the donut in its legend. `ShareBars` and `Funnel` are labelled lists with the values as text (`src/components/data/charts.tsx`). |
| Ratings. | `Stars` is `role="img"` with "Rating: 4 of 5 stars". |
| Regions and landmarks. | `<nav aria-label="Main">`, `<nav aria-label="Pages">`, `<nav aria-label="Sections of the shop settings">`, `role="search"` on `FilterBar`, one `<main id="main">`, one `<h1>` per page (`PageHeader`). |

### Keyboard and focus

| Standard | Where |
| -------- | ----- |
| One visible focus ring everywhere. | `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }` in `globals.css`; `--accent-text` in the dark theme. Inputs add a glow (`shadow-focus`). |
| Skip to the content. | The first tab stop of `AppShell` is a link to `#main`, visible while focused. |
| Dialogs trap and return the focus, and close with Esc. | Radix Dialog and AlertDialog behind `DialogContent` and `ConfirmDialog`. The panel opens its dialogs by a state, without a Radix trigger, so Radix has nothing to return the focus to: `useReturnFocus` in `src/components/ui/dialog.tsx` remembers what had the focus when a dialog opened and gives it back on close, when it is still on the page (since 2026-12-27). A caller's own `onCloseAutoFocus` that prevents the default wins (the rich text editor). |
| A confirmation never confirms by accident. | `ConfirmDialog` is an alert dialog; the focus starts on cancel. |
| Dialogs have a title and a description. | `DialogHeader` renders both; without a description it adds a hidden one. The navigation drawer and the search have hidden titles. |
| A disabled action still explains itself. | `ActionButton` wraps the disabled button in a focusable `role="group"` whose `aria-label` is the hint, with a tooltip. |
| Tooltips open on focus as well as hover. | Radix Tooltip; where the trigger is not focusable by nature the caller adds `tabIndex={0}` ("Not shown" on the Roles page). |
| A table that scrolls sideways can be reached. | `ScrollX` becomes a focusable, labelled region while its content overflows, and stops being a tab stop when everything fits. |
| Shortcuts do not fire while typing. | `useHotkey` ignores a plain key inside inputs, textareas, selects and editable elements. The search button declares `aria-keyshortcuts`. |
| The current place is marked. | `aria-current="page"` on the active navigation entry and the active settings tab. |
| The row of a table is not the only way in. | The first cell holds a real link; the row click is an extra. |

### What is announced

| Event | How |
| ----- | --- |
| An error notice appears | `Alert tone="danger"` has `role="alert"`; other tones `role="status"`. |
| A toast | The `sonner` toaster is a live region labelled "Notifications". |
| A list changes its count | The text of `Pagination` and `LoadMore` is `aria-live="polite"`; a failed next page is `role="alert"`. |
| Something loads | `aria-busy` on the table or the container, `role="status"` on `LoadingBlock` and on the hidden sentences of skeleton screens. `Skeleton` itself is `aria-hidden`. |
| A page crashed | `Crash` is `role="alert"`. |
| A copy succeeded | The label of `CopyButton` becomes "Copied". |
| The count next to a navigation entry | Followed by a hidden "waiting". |

### Colour

| Standard | Where |
| -------- | ----- |
| Nothing depends on colour alone. | A status is a dot and a word (`Badge`). A set filter shows its value and a remove button. An invalid field has a text. The incomplete Company tab has a hidden "(incomplete)". A row left out of an inverse selection is also unticked. |
| Contrast comes from the tokens. | Each tone has a `-bg` and a `-fg` chosen as a pair in both themes; text on a tinted or coloured ground is never dimmed with `opacity-*`. The dark accent gradient is kept dark enough for white text. The axe run checks contrast on the listed pages in both themes. |
| Forced colours. | `text-gradient` falls back to `CanvasText`; the blurred panes lose their blur. |
| No blur support. | `glass-panel` and `glass-float` become opaque (`--surface`). |
| A QR code stays readable. | It sits on `bg-paper`, white in both themes. |

### Motion

All animations and transitions are cut to almost nothing under `prefers-reduced-motion: reduce` by one rule in `globals.css`. See [Tokens and themes](tokens-and-themes.md#reduced-motion).

### Text and language

`<html lang="en">`. Times are written out with "German time" in tooltips. Body text is 14 px and scales with the browser's font size (sizes are in `rem`); `-webkit-text-size-adjust: 100%` stops phones from inflating it.

## What the automatic test checks

`e2e/accessibility.spec.ts` runs axe (`@axe-core/playwright`) with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, once with `colorScheme: "light"` and once with `"dark"`, against the mock API. Any violation fails the test. It runs in the `desktop` project of `playwright.config.ts` (1440 × 900).

| Test | Pages |
| ---- | ----- |
| The sign-in | `/sign-in` at the email and password step, and at the authenticator code step. |
| The pages of the panel | `/`, `/orders`, `/orders?needsRefund=true`, `/returns`, `/payments`, `/payments/refunds`, `/payments/invoices`, `/customers`, `/catalogue/products`, `/catalogue/products/new`, `/catalogue/categories`, `/communication/notifications`, `/communication/announcements`, `/settings`, `/settings/shipping`, `/settings/legal`, `/settings/team`, `/settings/roles`, `/profile`, `/styleguide`. |
| A record of each kind | The first record linked from `/orders`, `/payments/refunds`, `/returns`, `/customers` and `/catalogue/products`. |

Before a page is analysed the test waits for its `<h1>`, for the network to be idle and for every skeleton to be gone (the styleguide's demonstration skeletons are excluded by `data-demo`).

Not in the list today: the tracker (`/fulfilment`), problem reports, quotations, the wholesale pages, referrals, reviews, rewards, banners, discount codes, blog, FAQ, the other settings sections, and every dialog. `CONTRIBUTING.md` asks for each new page to be added.

## Phone

`e2e/phone.spec.ts` runs in the `phone` project (Pixel 7).

| Test | Checks |
| ---- | ------ |
| The jobs of the road | On `/orders?status=confirmed` the table is hidden and the list is cards. On the order: "Mark processing" is at least 44 px high, then dispatch with a tracking number, mark delivered, decide a refund, and set the stock of a product, each through its confirmation. |
| Drawer and overflow | The navigation opens as a drawer from "Open the navigation". None of fifteen pages scrolls sideways (`scrollWidth` no wider than the window): `/`, `/orders`, `/payments`, `/returns`, `/customers`, `/catalogue/products`, `/catalogue/categories`, `/communication/notifications`, `/communication/announcements`, `/settings/company`, `/settings/delivery-fee`, `/settings/legal`, `/settings/team`, `/settings/roles`, `/profile`. |

What the code does for a phone:

| Part | Behaviour |
| ---- | --------- |
| Navigation | A drawer from the left (`Sheet`). |
| Lists | Cards instead of a table below `sm` where `card` is given; otherwise the table scrolls inside its frame, and columns drop out by `meta.from`. |
| Dialogs | Rise from the bottom edge, full width, with `pb-safe` for the home indicator; footer buttons stacked at full width, the confirm button above cancel. |
| Large actions | The status buttons of an order grow to 48 px and share the width below `sm` (`max-sm:h-12 max-sm:flex-1 max-sm:text-base` in `src/features/orders/order-view.tsx`). `Button` also has a 48 px size, `xl`. |
| Selects | The browser's own `<select>`, so the phone shows its native picker. |
| Inputs | `inputMode` per field: `decimal` for money, `numeric` for counts and codes, `email`; `autoComplete="one-time-code"` for the authenticator code. |
| Page actions | Take the full width under the title. |
| Wide tables | `ScrollX`; the page itself never scrolls sideways. |

## What still needs a person

From the open items of [`DECISIONS.md`](../../DECISIONS.md) and from reading the code:

| Item | State |
| ---- | ----- |
| A check with a screen reader (NVDA or VoiceOver) by a person. Automatic checks find about half of all barriers. | Open, needed before launch (`DECISIONS.md`, Open items). |
| A version of the logo for dark backgrounds. Until then the dark theme shows the feather with the name as text. | Open (`DECISIONS.md`, Open items). |
| The browser's back button does not ask about unsaved changes. | Open, waits for framework support. |
| Pages added since the axe list was written are not checked by it. | See the list above. |
| Dialogs, menus and the open search are not analysed by axe; only the pages behind them. | Check by hand after changing `dialog.tsx`, `confirm-dialog.tsx` or `menu.tsx`. |
| The tooltip of `DateTime` (the full date and "how long ago") opens on hover; the `<time>` element is not a tab stop, so a keyboard does not reach it. The machine-readable value is in its `dateTime` attribute. | As built. |
| Touch target size is tested for one button only. | As built. |
| Zoom to 200 % and text spacing. | Not tested automatically. |

When a shared component changes, look at `/styleguide` in both themes, tab through it once, and run `npm run test:e2e`.
