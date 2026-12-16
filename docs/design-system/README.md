# Design system

How the admin panel looks and behaves, and the shared parts every page is built from. The look is Leaf Glass in its workbench cut: the design the owner chose in the Admin UI Lab on 29 November 2026, reworked on 16 December 2026 when the owner asked for the whole panel to be made easier to work in (`DECISIONS.md`, "Leaf Glass" and "The workbench cut"). The system lives in one stylesheet (`src/app/globals.css`) and four folders of components (`src/components/ui`, `data`, `form`, `domain`), with the frame of the panel in `src/components/shell`. No page has a look of its own.

The reasons behind the decisions are in the "Design" section of [`DECISIONS.md`](../../DECISIONS.md). The rules for writing a page are in [`CONTRIBUTING.md`](../../CONTRIBUTING.md). This folder describes what the code holds today.

## Documents

| Document | Covers |
| -------- | ------ |
| [Tokens and themes](tokens-and-themes.md) | Colours, the light and the dark theme, type, radii, shadows, glows, the glass classes, animations. |
| [Components](components.md) | The catalogue of shared components with their files and props. |
| [Navigation](navigation.md) | The app shell: sidebar, top bar, search, page header, settings tabs, keyboard shortcuts, the table of navigation entries. |
| [Patterns](patterns.md) | How list pages, record pages, forms, confirmations and notices are composed. |
| [Accessibility](accessibility.md) | The standards the code follows, what the automatic checks cover, what still needs a person. |

Related: [architecture overview](../architecture/overview.md), [permissions](../security/permissions.md), [global search](../features/global-search.md).

## Stack

| Part | Used for | Where |
| ---- | -------- | ----- |
| Tailwind CSS 4 | All styling, through utilities generated from the tokens. The default colour palette is switched off (`--color-*: initial`). | `src/app/globals.css` |
| Radix UI (`radix-ui`) | Behaviour of dialogs, alert dialogs, dropdown menus, popovers, tooltips, tabs, checkboxes, switches, radio groups, `Slot`. | `src/components/ui/*` |
| `class-variance-authority` | The variants of `Button`. | `src/components/ui/button.tsx` |
| `lucide-react` | Every icon. | throughout |
| `sonner` | Toasts. | `src/components/ui/toast.tsx` |
| `cmdk` | The list inside the global search. | `src/components/shell/command-palette.tsx` |
| `@tanstack/react-table` | Row model and selection of `DataTable`. | `src/components/data/data-table.tsx` |
| `react-hook-form` with `zod` | Forms. | `src/components/form/form.tsx` |
| `next/font` (Inter) | The one typeface, served from the panel's own address. | `src/app/fonts.ts` |

There is no chart library and no animation library: the charts are hand-drawn SVG (`src/components/data/charts.tsx`) and the keyframes are in `globals.css`.

## Principles

1. **Tokens only.** A component uses the names defined in `globals.css` (`bg-surface`, `text-ink-muted`, `border-line`, `bg-accent`, the tone colours). Because the Tailwind palette is switched off, a class such as `bg-blue-500` does not exist. Never a literal colour in a component.
2. **Both themes.** Every colour token has a light and a dark value. A change is checked in both. See [Tokens and themes](tokens-and-themes.md).
3. **One tone, one meaning.** Six tones (`neutral`, `planned`, `moving`, `attention`, `success`, `danger`) mean the same thing for every kind of record. A status is always shown with `<StatusBadge>`; its tone comes from `src/lib/status/index.ts`, never from a colour chosen by hand. A dot and the word carry the status, never the colour alone.
4. **Glass frames the work.** The sidebar and the top bar are glass flush against the edges of the window (`glass-panel`), and what floats is glass too (`glass-float`: dialogs, menus, toasts). The page itself lies on a calm canvas: `glass-card` is a card or a table, a bright flat pane with a hairline; `glass-inset` is a frame inside a card or a dialog, a fill without a line. Blur is only on `glass-panel` and `glass-float`.
5. **Accent and gold are spent sparingly.** The leaf green (`accent`, `bg-grad-accent`) is the one primary action of a screen, what is switched on or chosen (the line under the tab in use, the tint of a set filter, the page number in use), and focus. A clickable name or a text link is not green: it is `text-link` (black, white in the dark theme) and underlines under the pointer. Gold means time: deadlines and things that wait.
6. **Compact controls, and a pill only for a state.** Buttons, fields and chips are rounded rectangles (`rounded-ctl`, 8 px) of one height: 32 px under a pointer, 40 px under a finger (`h-ctl`). A card has 12 px corners, a dialog 16 px. Only what says a state is a pill: a status badge, a count, a switch. Small labels are plain: no capitals.
7. **The width belongs to the data.** Nothing floats around the page: no gaps between the frame and the window, no pane around the work area. Tabs are a line and not a box, a frame inside a card has no border, a table row is 37 px. A page never scrolls sideways; a wide table scrolls inside its frame.
8. **Motion answers a hand.** Short transitions on press, hover and open. Everything stops under `prefers-reduced-motion`.
9. **Plain copy.** English, written from the admin's side; buttons say what happens; the API's status names made readable (`pending_payment` reads "Pending payment").

## Seeing everything on one page

`/styleguide` (`src/app/(panel)/styleguide/page.tsx`, view `src/features/styleguide/styleguide-view.tsx`) shows the parts with real components. It needs a signed-in admin, has no permission of its own and is not in the navigation: type the address.

| Section on the page | Shows |
| ------------------- | ----- |
| Six tones, six meanings | A `Badge` per tone with its meaning. |
| Every status of the API | Every entry of `STATUS_TABLES`, grouped by kind, as `StatusBadge`. |
| Colour | Swatches of `canvas`, `surface`, `sunken`, `accent`, `accent-soft`, `gold-soft`, `gold`, `ink`. |
| Glass | The five panes, `glass-lift`, `glow-tile` (plain and `data-tone="attention"`), the three gradients. |
| Type | Page title, section title, body, secondary text, label, tabular figures. |
| Buttons | The variants and sizes of `Button`. |
| Notices | `Alert` in the tones `info`, `success`, `time`, `warning`, `danger`. |
| Confirmations | A money-moving and a destructive `ConfirmDialog` (the second with `requireText`). |
| Values | `Money`, `DateTime`, `CopyButton`, `Fact`. |
| Form fields | `TextField`, `MoneyField`, `UnitField`, `BerlinDateTimeField`, `BilingualField`, `SwitchField`. |
| History | `Timeline`. |
| Empty and loading | `EmptyState` and `Skeleton` (inside `data-demo`, so the accessibility test does not wait for them). |

After a change to a token or a shared component, open `/styleguide` in the light and in the dark theme (account menu, "Theme"). The page has no section for tables, filters, pagination, charts, tabs or menus; check those on a real page (Orders, the Analytics tab of Today).

## When something is added

A new shared component, token or pattern is described here and shown on `/styleguide` (see the [documentation standard](../development/documentation-standard.md)). A new page is added to the list in `e2e/accessibility.spec.ts`.
