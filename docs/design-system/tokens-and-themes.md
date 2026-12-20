# Tokens and themes

Every colour, size, shadow and animation of the panel is defined in `src/app/globals.css`. Components use the Tailwind utilities generated from these tokens and nothing else. The reasons are in the "Design" section of [`DECISIONS.md`](../../DECISIONS.md).

The look is **Leaf Glass, the workbench cut**. Leaf Glass was design 01 of the Admin UI Lab, which the owner chose on 29 November 2026; on 16 December 2026 the owner asked for the whole panel to be made easier to work in, and the look was cut again for that. The brand's frosted glass now frames the work and steps back from it: the sidebar and the top bar are glass flush against the edges of the window, the page is a calm bright surface, cards are flat panes with a hairline, controls are compact rounded rectangles, and a pill is kept for the state of something (a status, a count). The dark theme is its sibling from the same palette.

## How the file is built

| Block in `globals.css` | Holds |
| ---------------------- | ----- |
| `:root { … }` | The light value of every colour variable (`--surface`, `--ink`, …), the glass fills, glow channels, gradients and the ambient light; the measures `--ctl-h`, `--ctl-h-sm` (a control) and `--bar-h` (the top bar). |
| `[data-theme="dark"] { … }` | The dark value of the same variables. |
| `@media (pointer: coarse) { :root { … } }` | A control under a finger: `--ctl-h` 40 px, `--ctl-h-sm` 36 px. |
| `@theme inline { … }` | The Tailwind theme: `--color-*: initial` removes the default palette, then each `--color-x: var(--x)` creates the utilities (`bg-x`, `text-x`, `border-x`). Also fonts, the two extra text sizes, radii, shadows, the `xs` breakpoint and the animations. |
| `@keyframes …` | The keyframes the animations use. |
| `@layer base` | Body, the canvas light, the focus ring, cursors, number inputs, reduced motion. |
| `@layer components` | The glass panes and their helpers. They sit in the components layer, so a utility next to them wins. |
| `@utility …` | Gradient fills, `font-display`, `tabular`, `skeleton` and a few single-purpose utilities. |

The panel's own class names are also told to `tailwind-merge` in `src/lib/cn.ts` (`text-13` and `text-2xs` as sizes, `rounded-ctl` as a radius, `h-ctl`, `h-ctl-sm`, `min-h-ctl`, `size-ctl`, `size-ctl-sm` as measures, `top-bar` as a position, `bg-grad-*` as background images). A new size, radius, measure or gradient utility needs its line there, or `cn()` treats it as something else: before this was done, `text-13` counted as a text colour and was dropped whenever a colour followed it.

## Light and dark

| Question | Answer |
| -------- | ------ |
| What switches the theme? | The attribute `data-theme="light"` or `data-theme="dark"` on `<html>`. |
| How do `dark:` utilities work? | `@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *))`. |
| Who sets the attribute first? | `themeScript` (`src/components/shell/theme.tsx`), inlined in `<head>` by `src/app/layout.tsx` with the request's nonce. It runs before the first paint, so the page does not flash. |
| What are the choices? | `ThemeChoice`: `"system"`, `"light"`, `"dark"`. |
| Where is the choice stored? | `localStorage`, key `rf.admin.theme` (`THEME_STORAGE_KEY`). `"system"` is stored as no entry. |
| What does "system" follow? | `matchMedia("(prefers-color-scheme: dark)")`, live: the provider listens to its `change` event. |
| Do other tabs follow? | Yes, through the `storage` event. |
| What if storage is blocked? | The script falls back to light; `setChoice` sets the attribute directly and the choice lasts until the page is left. |
| Where does the admin choose? | The button in the top bar switches between light and dark with one click ("Switch to the dark theme"). The account menu, under "Theme", has all three: Light, Dark, Like the device (`src/components/shell/account-menu.tsx`). |
| How does a component read it? | `useTheme()` returns `{ choice, resolved, setChoice }`. The toaster, the account menu and the button of the top bar use it; everything else follows the CSS variables. |

`ThemeProvider` wraps the whole application in `src/components/providers.tsx`. `viewport.themeColor` in `layout.tsx` gives the browser `#f1f5f2` (light) or `#09120d` (dark) by the device's preference.

## Colour tokens

Each name below is a utility suffix: `bg-surface`, `text-ink-muted`, `border-line`, `ring-accent`. Opacity modifiers work (`bg-accent-soft/80`).

### Ground, lines, text

| Token | Light | Dark | Used for |
| ----- | ----- | ---- | -------- |
| `canvas` | `#f1f5f2` | `#09120d` | The background of the window; the text of a tooltip. |
| `surface` | `#ffffff` | `#111c16` | Opaque fills: a field that has the focus, the fallback of glass, the ring around timeline dots. |
| `sunken` | `#ecf1ed` | `#17241c` | Read-only and disabled fields, picture frames, fills under the pointer (a secondary button, an unset chip). Opaque. |
| `head` | `#f6f9f7` | `#141d18` | The head of a table: opaque, because it sticks while the rows scroll under it. |
| `line` | `rgb(23 33 27 / 0.1)` | `rgb(255 255 255 / 0.09)` | Hairlines and dividers, the line under a strip of tabs. |
| `line-strong` | `rgb(23 33 27 / 0.2)` | `rgb(255 255 255 / 0.18)` | Borders of controls, the scrollbar. |
| `ink` | `#17211b` | `#eaf3ec` | Main text. |
| `ink-muted` | `#475149` | `#a9b9ad` | Secondary text, descriptions. |
| `ink-subtle` | `#5c665e` | `#8d9e92` | Labels, placeholders, quiet icons. |
| `scrim` | `rgb(23 33 27 / 0.4)` | `rgb(1 6 3 / 0.66)` | The layer behind a dialog. |
| `field` | `rgb(255 255 255 / 0.92)` | `rgb(255 255 255 / 0.06)` | The fill of a field, a secondary button, an unset filter chip, the search button of the top bar, the menu filter. |

### Accent

| Token | Light | Dark | Used for |
| ----- | ----- | ---- | -------- |
| `accent` | `#157a4b` | `#46c789` | The primary action, checked controls, the focus ring (light). |
| `accent-hover` | `#0f5c38` | `#5ad69a` | Defined; no component uses the utility (the primary button answers hover by getting a little brighter). |
| `accent-soft` | `#e2f0e7` | `#143424` | Tinted fills: a selected row, a row under the pointer, the `soft` button, a set filter chip, the selection. |
| `accent-fg` | `#ffffff` | `#03140a` | Text on the accent and on the danger fill. Dark in the dark theme, where both fills are bright. |
| `accent-text` | `#0f6b41` | `#7fe0ae` | Accent-coloured text that is not a link: the check mark of a chosen entry, an icon chip, the label of a selected status tile, the `soft` button, a set filter chip; the focus ring in the dark theme. |
| `link` | `#000000` | `#ffffff` | What can be clicked and is a name or a line of text: the name of a record in a list, a number that leads to its record, a link in a sentence or a notice, the `link` button. Black in the light theme and white in the dark one, by the owner's decision of 30 November 2026; the accent is kept for actions and for what is switched on. Its hover is an underline. |
| `deep` | `#0c3a26` | `#04100a` | The deepest leaf. Defined; the sign-in band has its own literal in `hero-band`. |
| `nav-hover` | `rgb(23 33 27 / 0.055)` | `rgb(255 255 255 / 0.06)` | An entry of the menu under the pointer; a quiet button of the sidebar or the top bar under the pointer. |
| `nav-active`, `nav-active-fg` | `rgb(21 122 75 / 0.11)`, `#0f5c38` | `rgb(70 199 137 / 0.16)`, `#8fe7ba` | The entry of the page in use. |

### Gold: time and deadlines

| Token | Light | Dark | Used for |
| ----- | ----- | ---- | -------- |
| `gold` | `#7a4f0e` | `#f5c97e` | Icons of `Alert` tones `time` and `warning`, filled stars, key figures that wait. |
| `gold-soft` | `#fbf1dc` | `#2e2410` | The fill of those alerts. |
| `gold-line` | `#ecd7a8` | `#57431a` | Their border. |

### The six tones

Each tone has three tokens: `-bg` (badge fill), `-fg` (text on that fill) and `-dot` (the dot, chart colours, borders).

| Tone | Meaning | Hue | `-bg` light / dark | `-fg` light / dark | `-dot` light / dark |
| ---- | ------- | --- | ------------------ | ------------------ | ------------------- |
| `neutral` | Not started, or ended: nothing to do | grey-green | `#e6ece8` / `#1b2a21` | `#475149` / `#b4c2b8` | `#7c877f` / `#7f9085` |
| `planned` | Accepted and waiting for its time | wheat | `#f2e6cc` / `#2e2a1a` | `#6e5630` / `#e2cca0` | `#a98845` / `#c9ae78` |
| `moving` | Someone or something is working on it | blue | `#e7f0fa` / `#14273b` | `#1f4f85` / `#9cc4f2` | `#2f6fb3` / `#6aa5ea` |
| `attention` | Waiting for a person or for money | amber | `#fbf1dc` / `#33270f` | `#7a4f0e` / `#f5c97e` | `#b7791f` / `#efb04a` |
| `success` | Good, live or done | leaf | `#e4f3ea` / `#11301f` | `#0f5c38` / `#7fdcac` | `#1f8a57` / `#4cc98d` |
| `danger` | A problem | coral | `#fdece7` / `#3a1a12` | `#9a2f14` / `#ff9c85` | `#bf3c1d` / `#ff7b5e` |

`danger` has two more: `danger-solid` (`#bf3c1d` / `#ff7b5e`) and `danger-solid-hover` (`#9a2f14` / `#ff9c85`) for the fill of the destructive button.

`planned` and `attention` are both warm. They are told apart by the word and by the dot, as every tone is; a status is never carried by the colour alone.

The mapping from tone to classes is `toneClass` in `src/components/ui/badge.tsx`. Which status has which tone is in `src/lib/status/index.ts` (`STATUS_TABLES`); see [Components, StatusBadge](components.md#status-and-permission). The `info` notice and the info toast use the `moving` tokens (blue).

### The same in both themes

| Token | Value | Used for |
| ----- | ----- | -------- |
| `on-deep`, `on-deep-muted`, `on-deep-subtle` | `#ffffff`, `#dcefe3`, `#b9dcc7` | Text on the deep leaf band of the sign-in page. |
| `paper` | `#ffffff` | The white a QR code is read against (first-time setup), the announcement preview, the thumb of a switch. |
| `transparent`, `current` | | The two keywords kept from Tailwind. |

### Glass, glows and gradients

| Variable | What it is | Reached through |
| -------- | ---------- | --------------- |
| `--glass`, `--glass-sheet`, `--glass-raised`, `--glass-inset`, `--glass-float` | The fill of each pane. The frame (`--glass`) is translucent; a card (`--glass-raised`, white at 84% in the light theme) and what floats are nearly opaque. | The classes `glass-panel`, `glass-sheet`, `glass-card`, `glass-inset`, `glass-float`; also `bg-glass`, `bg-glass-raised`, `bg-glass-inset`. |
| `--glass-line` | The edge of a pane: a hairline of ink (10%) in the light theme, of white (9%) in the dark one. | The glass classes; `border-glass-line`. |
| `--glass-shine` | The line of light along the top of a pane and of a control. | Inside the shadows. |
| `--glass-ring` | A second line around a pane. Transparent in both themes since the edge is a hairline of ink; kept for a theme that needs it. | Inside the shadows. |
| `--glass-blur`, `--glass-blur-float` | The blur of the two blurred panes: `blur(18px) saturate(1.5)` and `blur(22px) saturate(1.5)` (dark: saturate 1.4). | `glass-panel`, `glass-float` |
| `--glow-accent`, `--glow-cyan`, `--glow-gold`, `--glow-danger` | Colour channels (`r g b`) of what glows: leaf, teal, amber, coral. | `rgb(var(--glow-accent) / 0.4)` inside shadows and `glow-tile`. |
| `--grad-accent` | The leaf gradient of the primary action and of what is switched on, top to bottom (`#1f8656` to `#157a4b`; the lab's `#218a59` at the top gave white text 4.33, this gives 4.56). | `bg-grad-accent` |
| `--grad-danger` | The coral gradient of the destructive button. | `bg-grad-danger` |
| `--grad-brand` | The brand in one line: leaf into wheat. | `bg-grad-brand`, `edge-brand` |
| `--grad-title` | Ink into leaf. | `text-gradient` |
| `--ambient` | The light of the canvas: leaf and wheat at the edges of the window, where the glass of the frame is; the middle, where the work is, stays calm (dark: leaf, teal, wheat). | `body::before`, fixed behind everything; hidden in print. |
| `--shadow-color`, `--shadow-strength` | Channels and a multiplier of the shadows (`23 33 27` × 1 light, `0 0 0` × 3 dark). | Inside the shadows. |

The dark `--grad-accent` is no darker than `#2fa86b`, so that the dark text stays readable on it (comment in `globals.css`).

## Typography

| Token | Value |
| ----- | ----- |
| `font-sans` | Inter (`--font-inter`), then `"Segoe UI"`, `system-ui`, `-apple-system`, `"Helvetica Neue"`, Arial, sans-serif |
| `font-mono` | `ui-monospace`, `"Cascadia Mono"`, `"SF Mono"`, Menlo, Consolas, monospace |

Inter is loaded in `src/app/fonts.ts` with `next/font/google`: subset `latin`, the optical-size axis (`axes: ["opsz"]`), `display: "swap"`, CSS variable `--font-inter`, set on `<html>` in `layout.tsx`. The font is downloaded at build time and served from the panel's own address. The body sets `font-optical-sizing: auto` and `font-feature-settings: "cv05"` (the l with a tail, so l and I are told apart in codes).

| Class | Size / line height | Used for |
| ----- | ------------------ | -------- |
| `text-2xs` | 11 px / 16 px (`0.6875rem` / `1rem`) | Keyboard keys, technical lines, the count next to a menu entry, the initials of the account. Defined here. |
| `text-xs` | 12 px (Tailwind) | Badges, labels of facts, the names of the menu's groups, column heads, the hint under a field. |
| `text-13` | 13 px / 20 px (`0.8125rem` / `1.25rem`) | Table cells, buttons, descriptions, tabs, chips, the entries of the menu, notices. Defined here. |
| `text-sm` | 14 px (Tailwind) | The text of a field, card titles; also the body default (`font-size: 0.875rem`, `line-height: 1.5`). |
| `text-base` | 16 px (Tailwind) | Dialog titles; the text of every field under a finger (`pointer-coarse:text-base`), so a phone does not zoom into it. |
| `text-xl`, `text-2xl` and the sizes of `PageHeader` (20 px, 22 px from `sm`) | | Key figures, page titles; always with `font-display`. `SectionTitle` is 15 px. |

Small labels are plain: no capitals, no letter spacing (the lab's "label: plain").

| Utility | Does |
| ------- | ---- |
| `font-display` | The same face, weight 680, letter spacing `-0.022em`. For page titles, section and dialog titles and key figures. The size comes from the text utility next to it. A card title is plain `text-sm font-semibold`. |
| `tabular` | `font-variant-numeric: tabular-nums`. For numbers in columns, money, dates, counts. |
| `text-gradient` | Text painted with `--grad-title`. Plain `CanvasText` under `forced-colors: active`. Shown in the styleguide; page titles are plain ink. |

`h1`, `h2`, `h3` use `text-wrap: balance`.

## Radii

| Class | Value | Typical use |
| ----- | ----- | ----------- |
| `rounded-xs` | 4 px | Checkbox, `Kbd`, small tags |
| `rounded-sm` | 6 px | `skeleton`, menu items, tooltips, page numbers, a tab |
| `rounded-md` | 8 px | Entries of the sidebar, thumbnails, the close button of a dialog |
| `rounded-lg` | 10 px | `glass-inset` frames, menus, popovers, toasts, alerts, the bar of page numbers |
| `rounded-xl` | 12 px | Cards, tables, tiles |
| `rounded-2xl` | 16 px | Dialogs, the inner edge of the navigation drawer, the card of the sign-in |
| `rounded-3xl` | 22 px | The band of the sign-in page |
| `rounded-ctl` | 8 px | Every control: buttons, fields, selects, text areas, chips |

A control is a compact rounded rectangle. A pill (`rounded-full`) is kept for what says a state: a `Badge`, a `CountBadge`, a dot, the thumb and track of a switch, the avatar.

## Shadows and glows

| Class | Used for |
| ----- | -------- |
| `shadow-card` | Controls and cards: fields, secondary buttons, checkboxes, `glass-card`. A line of light on top and a hair of shadow below. |
| `shadow-glass` | A soft lift for a pane that stands alone: the card of the sign-in pages. |
| `shadow-glass-hover` | The stronger lift of `glass-lift` on hover. |
| `shadow-pop` | Small things that pop: tooltips, a row while it is dragged to a new place. |
| `shadow-float` | `glass-float`: dialogs, menus, toasts; the band of the sign-in page. |
| `shadow-glow` | Under the primary button, the page number in use, the account avatar, the action of a toast: a line of light on top and a short shadow in the colour of the leaf. |
| `shadow-glow-strong` | The primary button on hover. |
| `shadow-glow-danger` | Under the destructive button. |
| `shadow-glow-sm` | A 3 px ring around what is switched on: a checked checkbox or radio. |
| `shadow-focus` | Around the field that has the focus (`controlClass`, `searchInputClass`, the menu filter). |

## The glass classes

| Class | Fill | Border | Blur | Shadow | Used by |
| ----- | ---- | ------ | ---- | ------ | ------- |
| `glass-panel` | `--glass` | `--glass-line` | `--glass-blur` | none of its own | `Sidebar` (only its right edge is drawn), `Topbar` (only its bottom edge), the card of the sign-in pages (with `shadow-glass`) |
| `glass-sheet` | `--glass-sheet` | none of its own | none | none of its own | The styleguide. `<main>` has no pane of its own: the page lies on the canvas. |
| `glass-card` | `--glass-raised` | `--glass-line` | none | `shadow-card` | `Card`, `DataTable`, phone cards, tiles, the bar of page numbers |
| `glass-inset` | `--glass-inset` | transparent (a fill and no line, so a card does not become boxes in boxes) | none | none | `FactRows`, frames inside cards and dialogs (always with `rounded-lg`) |
| `glass-float` | `--glass-float` | `--glass-line` | `--glass-blur-float` | `shadow-float` | `DialogContent`, `SheetContent`, `ConfirmDialog`, menus, popovers, toasts |

Helpers:

| Class | Does | Used by |
| ----- | ---- | ------- |
| `glass-lift` | A pane that leads somewhere: on hover (only where the device can hover) its border takes the accent and its shadow grows; on press it settles. | Cards of a list on a phone (`rounded-xl glass-card glass-lift`), for example in `src/features/orders/order-columns.tsx`. |
| `glow-tile` | A key figure: a soft round glow in the top right corner. The colour follows `data-tone`: default leaf, `attention` amber, `danger` coral, `cyan` teal. The glow grows on hover. | `src/features/analytics/kpi.tsx` |
| `edge-brand` | A 1 px line of `--grad-brand` along the top, faded at both ends. | Dialogs, confirmations, the card of the sign-in pages. |
| `text-gradient` | See Typography. | |

Fallbacks: under `forced-colors: active` the two blurred panes lose their blur; a browser without `backdrop-filter` gets `--surface` as their fill, so they are opaque.

Rules of use are in [`CONTRIBUTING.md`](../../CONTRIBUTING.md) ("Glass"): do not add `backdrop-blur` to a card; a fill that must hide what is under it stays opaque (`bg-head` for a sticky table head, `bg-sunken`, `bg-surface`). Only the frame and what floats are blurred: a card over the canvas has nothing sharp behind it and the blur would only cost the office laptop.

## Other utilities

| Utility | Does | Used by |
| ------- | ---- | ------- |
| `bg-grad-accent`, `bg-grad-danger`, `bg-grad-brand` | The gradient fills; they take variants (`data-[state=checked]:bg-grad-accent`). | `Button`, `Switch`, the page number in use, the avatar |
| `skeleton` | A shimmering placeholder (`--neutral-bg` to `--sunken`). | `Skeleton` |
| `hero-band` | The deep leaf band with two glows. | The sign-in layout, `src/app/(auth)/layout.tsx` |
| `no-scrollbar` | Hides the scrollbar of a row that scrolls sideways. | The strip of tabs, the rail of the sidebar |
| `fold` | What a card folds away: a grid whose one row goes from `0fr` to `1fr` in 280 ms when the element has `data-open`, and back. Shut it is `visibility: hidden`, but only once it has slid shut; opened it is visible at once, so a field in it can take the focus in the same moment. The child is clipped (`overflow: clip`), not scrolled. | `CollapsibleCard` |
| `h-ctl`, `min-h-ctl`, `size-ctl`, `h-ctl-sm`, `size-ctl-sm` | The measure of a control from `--ctl-h` and `--ctl-h-sm`: 32 px and 28 px under a pointer, 40 px and 36 px under a finger (`@media (pointer: coarse)`). | `Button`, `Input`, `Select`, chips, the search fields, menu items, the buttons of the top bar |
| `top-bar` | `top: var(--bar-h)`: right under the bar over every page (48 px). | The sticky head of `DataTable` |
| `scroll-thin` | A thin scrollbar for a narrow pane. | The menu of the sidebar, the grid of pages behind "…" |
| `pb-safe` | Bottom padding of at least `0.75rem` or the phone's home-indicator inset. | Dialog footers, the save bars of forms |
| `feather-eye` | The eye of the peacock feather as a radial gradient, in the colours of the leaf. | Nothing at present; kept by decision (`DECISIONS.md`, Design). |
| `nav-progress` | A line of `--grad-brand` that grows from the left over 8 s. | Nothing at present. |

Breakpoints are Tailwind's, plus `xs` at `26rem` (`--breakpoint-xs`).

## Animations

| Class | Keyframes | Timing | Used by |
| ----- | --------- | ------ | ------- |
| `animate-fade-in` / `animate-fade-out` | `fade-in` / `fade-out` | 140 ms / 120 ms | Overlays, tooltips |
| `animate-pop-in` / `animate-pop-out` | `pop-in` / `pop-out` (scale and fade) | 150 ms / 110 ms | Dialogs, menus, popovers |
| `animate-sheet-in` / `animate-sheet-out` | `sheet-in` / `sheet-out` (from the right edge) | 220 ms / 160 ms | `SheetContent side="right"` |
| `animate-drawer-in` / `animate-drawer-out` | `drawer-in` / `drawer-out` (from the left edge) | 220 ms / 160 ms | The navigation drawer |
| `animate-rise-in` | `rise-in` (4 px up, fade) | 200 ms | `PageHeader`, `PageBody`, the splash, the sign-in card |
| `animate-drift` | `drift` | 28 s, alternating, endless | The two glows of the sign-in band |
| `animate-shimmer` | `shimmer` | 1.6 s, endless | `skeleton` |
| `animate-spin` | `spin` | 0.7 s, endless | `Spinner` |
| `animate-pulse-dot` | `pulse-dot` | 2 s, endless | The dot of `<Badge live>` |

A sheet lies flush against its edge of the window, so its keyframes travel its width.

Besides these, components use plain transitions of 100 to 200 ms: the primary button gets a little brighter on hover and a little darker under the press, a table row that leads somewhere takes a tint of the leaf, the thumb of a switch slides, the sidebar changes its width.

### Reduced motion

One rule in `@layer base` covers everything:

```css
@media (prefers-reduced-motion: reduce) {
  *, ::before, ::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

No component needs its own check.

## Base rules worth knowing

| Rule | Effect |
| ---- | ------ |
| `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }` | One focus ring everywhere; `--accent-text` in the dark theme. |
| `button, [role="button"], summary, label[for], select { cursor: pointer }` | Pointer cursor on what can be pressed; `not-allowed` on `:disabled` and `[aria-disabled="true"]`. |
| `input[type="number"]` without spinners | Quantities are typed. |
| `::selection { background: var(--accent-soft) }` | Selection colour. |
| `scrollbar-color: var(--line-strong) transparent` | Thin, quiet scrollbars. |
