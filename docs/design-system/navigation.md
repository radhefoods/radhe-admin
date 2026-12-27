# Navigation and the app shell

The frame every page of the panel sits in: the sidebar, the top bar, the search, the work area, and the header of a page. Sign-in pages have their own frame (see [Sign-in and profile](../features/sign-in-and-profile.md)).

| File | Holds |
| ---- | ----- |
| `src/app/(panel)/layout.tsx` | Wraps every panel page in `PanelGate`. |
| `src/components/shell/app-shell.tsx` | `PanelGate` (who may see the panel), `AppShell` (the frame), the sign-in over the page. |
| `src/components/shell/nav.ts` | `NAVIGATION`, `isActive`, `visibleNavigation`, `filterNavigation`. |
| `src/components/shell/sidebar.tsx` | `Sidebar` (the full menu and the rail), `SidebarNav`, `useAttention`. |
| `src/components/shell/sidebar-state.ts` | `useSidebarState`: whether the sidebar is a rail and which groups are folded, kept in the browser. |
| `src/components/shell/account-menu.tsx` | `AccountMenu`: who is signed in, the profile, the theme, the sign-out. |
| `src/components/shell/topbar.tsx` | `Topbar`: the search, what waits, the theme button, the way to the shop, below `lg` the menu button and the account. |
| `src/components/shell/waiting-menu.tsx` | `WaitingMenu`: the list of what waits for a person, and `barButtonClass`, the quiet square button of the top bar. |
| `src/components/shell/command-palette.tsx` | `CommandPalette`, the global search. |
| `src/components/shell/page.tsx` | `PageHeader`, `PageBody`, `SectionTitle`, `gutter`. |
| `src/components/shell/crash.tsx` | `Crash`, what a page shows when its code failed. |
| `src/components/shell/logo.tsx` | `Logo`, `FeatherMark`. |
| `src/components/shell/theme.tsx` | The theme; see [Tokens and themes](tokens-and-themes.md#light-and-dark). |
| `src/features/settings/settings-frame.tsx` | The tabs of the shop settings. |
| `src/lib/hooks/use-hotkey.ts` | `useHotkey`. |
| `src/lib/routes.ts` | Every address of the panel. |

## The frame

`AppShell` renders, in this order: a skip link, the sidebar, the navigation drawer, the top bar, `<main id="main">`, the search.

| Width | Layout |
| ----- | ------ |
| From `lg` (64 rem) | The frame is glass flush against the edges of the window, and the page has the whole rest of it. The sidebar is fixed on the left, as tall as the window (`glass-panel`, only its right edge drawn; `w-58` = 232 px, or `w-14` = 56 px as a rail). The top bar is sticky at the top, 48 px high (`--bar-h`; `glass-panel`, only its bottom edge drawn). `<main>` has no pane of its own: the page lies on the canvas. The column of bar and page is padded by the width of the sidebar (`lg:pl-58` or `lg:pl-14`) and follows it with a 200 ms transition. The window scrolls, not the page; what passes under the bar is blurred by the bar itself. |
| Below `lg` | The sidebar is hidden. The top bar spans the screen and shows a menu button and the account. The page fills the rest. |

The work area wraps the page in `<Suspense>` with a `LoadingBlock`, because lists read their filters from the address.

`PanelGate` decides what is shown at all; the session mechanics are in [authentication](../security/authentication.md):

| Auth state | Shown |
| ---------- | ----- |
| `loading`, `signedOut`, or a forced password change is pending | A splash with the feather and "Opening the panel…"; a redirect to `/sign-in?returnTo=…` or `/change-password` follows. |
| `unreachable` | "The API could not be reached" with "Try again". |
| `authenticated` | The shell and the page. |
| `expired` | The shell and the page, with the sign-in dialog over them. |

## Sidebar

`SidebarNav` (the filter and the list) is used twice: in the fixed `Sidebar` and in the drawer. The fixed sidebar has a head as high as the top bar with the logo and the collapse button, then the menu filter, the list, and the account card at its foot.

| Aspect | Behaviour |
| ------ | --------- |
| Groups | `NAVIGATION` is a list of groups, each with an optional label and entries. The first group ("Today") has no label. A label is a button (`aria-expanded`, `aria-controls`) that folds its group away; plain 12 px, no capitals. |
| Folding | Which groups are folded is kept in the browser (`useSidebarState`, key `rf.admin.sidebar`), for every tab. The group of the page in use stays open whatever was stored, and so does every group while the filter narrows the menu. A folded group shows the sum of what waits inside it as one `CountBadge` (tone attention). |
| Filter | "Filter the menu" narrows the list while typing: `filterNavigation` keeps the entries whose label or `keywords` hold the text, and every entry of a group whose label holds it. Esc or the × clears it. Nothing found reads "No page is called “…”.". The filter only searches what the admin may see. |
| Who sees an entry | `visibleNavigation(can)` keeps an entry when `requires` is `null`, the role has `requires`, or it has one of `orWith`. A group without visible entries is dropped. The API enforces access anyway. |
| Active entry | `isActive(item, pathname)`: `/` only for exactly `/`; otherwise the address equals `href` or starts with `href/`, unless it falls under one of the entry's `except` addresses. So `/payments/refunds/…` marks Refunds, not Payments. |
| Look of an entry | A row 32 px high (40 px under a finger) with 8 px corners (`rounded-md`), icon 16 px, 13 px text. The page in use: `aria-current="page"`, `bg-nav-active`, `text-nav-active-fg`, semibold, and a 3 px bar of the leaf at the edge of the window. Any other: `text-ink-muted`, `bg-nav-hover` under the pointer. |
| Counts | `useAttention()` asks `api.attention.get` (query key `queryKeys.attention`), again every 60 s; it runs only with `orders.read`. An entry with a `count` function shows a `CountBadge` in the returned tone when the count is above 0, followed by a hidden "waiting" for screen readers. One entry has a count of its own, outside the attention overview: `ownCount: "withdrawalsToDecide"` is read by `useWithdrawalsWaiting()` (`api.withdrawals.count({ status: "received" })`: the declarations that wait for a decision, query key `queryKeys.withdrawals.count`, every 60 s, only with `orders.read`). `useWaiting()` hands both to `waitingOf`, which the menu, the rail and "Waiting for you" share. |
| Logo | Links to the start page ("Radhe Foods Admin, start page"). |
| Collapsing | "Collapse the menu to icons" in the head turns the sidebar into a rail 56 px wide: the feather (a link to the start page), "Expand the menu", "Filter the menu" (expands and puts the caret in the filter), every entry as an icon with its name as tooltip and `aria-label`, a dot where something waits (the count is in the tooltip and in the label), and the account avatar at the foot. The choice is kept in the browser with the folded groups. The server draws the full menu, so a reload of a collapsed sidebar shows the full one for a moment. |
| Account | The foot of the sidebar holds `AccountMenu`: as a card with the initials, the name and the role, or as the avatar alone on the rail. Below `lg` it is the avatar in the top bar. One of them is visible at any width, each labelled "Account of <name>". |
| Phone and tablet | The menu button of the top bar ("Open the navigation") opens a `Sheet` flush against the left edge, 18 rem wide, titled "Navigation" for screen readers, with the logo, "Close the navigation", the filter and the list. Choosing an entry closes it; so does any change of address. |

### Navigation entries

From `NAVIGATION` in `src/components/shell/nav.ts`. "Count" is what the attention overview puts next to the entry, or the entry's own count.

| Group | Entry | Address | Needs | Count (tone) |
| ----- | ----- | ------- | ----- | ------------ |
| (none) | Today | `/` | nothing | |
| Orders | Orders | `/orders` | `orders.read` | `orders.toProcess` (attention) |
| Orders | Fulfilment & Returns | `/fulfilment` | `orders.read` | |
| Orders | Returns | `/returns` | `orders.read` | `returns.requested` (attention) |
| Orders | Problem reports | `/issues` | `orders.read` | `issues.open` (attention) |
| Orders | Withdrawals | `/withdrawals` | `orders.read` | the declarations without an order, `GET /withdrawals/count?linked=false` (attention) |
| Shopping Carts | All Carts | `/shopping-carts` (also the views without an entry of their own, Inactive and Recovered, and the page of a cart; not the four addresses below) | `carts.read` | |
| Shopping Carts | Active Carts | `/shopping-carts/active` | `carts.read` | |
| Shopping Carts | Abandoned Carts | `/shopping-carts/abandoned` | `carts.read` | |
| Shopping Carts | Converted Carts | `/shopping-carts/converted` | `carts.read` | |
| Shopping Carts | Cart Analytics | `/shopping-carts/analytics` | `carts.read` | |
| Wholesale | Products | `/wholesale/products` | `wholesale.read` | |
| Wholesale | Categories | `/wholesale/categories` | `wholesale.read` | |
| Wholesale | Quotations | `/quotations` | `quotations.read` | `quotations.new` (attention) |
| Payments | Payments | `/payments` (not `/payments/refunds`, `/payments/invoices`) | `payments.read` | `refunds.needed` (attention) |
| Payments | Refunds | `/payments/refunds` | `payments.read` | `refunds.failed + refunds.pending` (danger) when a refund failed, else `refunds.pending` (attention) |
| Payments | Invoices | `/payments/invoices` | `payments.read` | |
| Billing | Billing & Accounting | `/billing` and everything under it | `billing.read` | |
| Customers | Customers | `/customers` (not `/referrals`, `/reviews`) | `customers.read` | |
| Customers | Referrals | `/referrals` | `customers.read` | |
| Customers | Reviews | `/reviews` | `reviews.read` | `reviews.pending` (attention) |
| Customers | Trustpilot | `/trustpilot` | `reviews.read` | |
| Rewards | Points & Rewards | `/rewards` | `rewards.read` | |
| Catalogue | Products | `/catalogue/products` | `catalog.read` | |
| Catalogue | Categories | `/catalogue/categories` | `catalog.read` | |
| Catalogue | Banners | `/catalogue/banners` | `catalog.read` | |
| Catalogue | Homepage | `/catalogue/homepage` | `catalog.read` | |
| Catalogue | Discount codes | `/catalogue/discounts` | `discounts.read` | |
| Content | Blog | `/content/blog` (not `/content/blog/categories`) | `content.read` | |
| Content | Blog categories | `/content/blog/categories` | `content.read` | |
| Content | FAQ | `/content/faq` | `content.read` | |
| Communication | Notifications | `/communication/notifications` | `notifications.read` | `notifications.failed` (danger) |
| Communication | Announcements | `/communication/announcements` | `notifications.read` | |
| Communication | Newsletter | `/communication/newsletter` | `notifications.read` | |
| Communication | Back in stock | `/communication/back-in-stock` | `notifications.read` | |
| Settings | Shop settings | `/settings` (not `/settings/legal`, `/settings/team`, `/settings/roles`) | `settings.read`, or `catalog.read`, or `finance.read`, or `carts.read` | |
| Settings | Legal texts | `/settings/legal` | `legal.read` | |
| Settings | Team | `/settings/team` | `admin_users.read` | |
| Settings | Roles | `/settings/roles` | `roles.read` | |

Pages that are not in the navigation: `/profile` (account menu), `/styleguide` (typed), and every record page under its list.

Each entry also has `keywords`, the words the search finds the page by. A new page gets an entry here, a route in `src/lib/routes.ts`, and, when its address starts like another entry's, an `except` on that entry.

## Top bar

| Part | Behaviour |
| ---- | --------- |
| Menu button | Below `lg` only. Opens the drawer. |
| Search button | A field-shaped button, up to 28 rem wide. Reads "Order number, customer email, product" from `sm` on and shows the key `/`; on a phone it reads "Search" and takes the width that is left. `aria-label="Search"`, `aria-keyshortcuts="/ Control+K Meta+K"`. Opens the search. |
| What waits | `WaitingMenu`, only with `orders.read`. A button labelled "Waiting for you" ("Nothing waits for you" when nothing does) with a dot when something waits, coral when one of the counts is a problem. It opens a list of the menu's pages that have a count, each with its `CountBadge`, the same numbers the sidebar shows next to its entries (`waitingOf`), and under them a link to the start page. It is the short way where the menu is out of sight: on the rail and on a phone. No new request: it reads `useAttention()`. |
| Theme button | From `xs` on. Switches between light and dark with one click; labelled "Switch to the dark theme" or "Switch to the light theme". "Like the device" stays in the account menu. |
| View shop | From `md` on. A link to the shop (`env.shopUrl`) in a new tab. |
| Account button | Below `lg` only (the sidebar carries it on wide screens). A round button with the admin's initials, labelled "Account of <name>". |

The account menu (`AccountMenu`) holds: name, email and role; "Profile and security" (to `/profile`); "Theme" with Light, Dark, Like the device (the choice in use has a check, and the menu stays open); "Sign out". A sign-out the API could not complete is reported as a toast "You are still signed in".

## Search

`CommandPalette` is a `Dialog` (`size="lg"`, no close button, near the top of the screen) around a `cmdk` list. What it searches and how the text is classified is described in [global search](../features/global-search.md). For the design system:

| Aspect | Behaviour |
| ------ | --------- |
| Opening | The search button, `/`, or Ctrl/⌘ K. It does not open while another dialog is open. |
| Empty | The group "Go to" lists every page the admin may see. |
| Typing | Pages are filtered by label and `keywords` at once. Remote results follow 220 ms after typing stops; a spinner replaces the search icon while waiting. |
| Groups | Orders, Customers, Products, Pages; a group without results is left out. |
| A result | An icon, a title, a detail line and, on the right, a status badge or an amount. |
| Choosing | Enter or a click closes the search and goes to the address, after `heldByUnsavedChanges` had its say. |
| Nothing found | A sentence that says what can be searched. |
| Errors | If every lookup failed, the API's error; if some failed, "A part of the search did not answer; what was found is shown." |
| Closing | Esc, a click outside, or Ctrl/⌘ K again. The text is cleared for the next time. |

## Keyboard shortcuts

Registered with `useHotkey(key, handler, { meta?, enabled? })` in `AppShell`. A plain key is ignored while the admin types in an input, textarea, select or editable element; a key with Ctrl or ⌘ is not. Alt cancels a match.

| Keys | Does |
| ---- | ---- |
| `/` | Opens the search, unless a dialog is open. |
| Ctrl K or ⌘ K | Opens the search, unless a dialog is open; closes it when it is open. |
| Esc | Closes the dialog, menu or search that is open (Radix). The sign-in over the page cannot be closed this way. |
| Tab to the first stop | "Skip to the content", a link to `#main` that is visible only while focused. |
| Arrow keys, Enter | Move through and choose results in the search (`cmdk`, with `loop`), menu items and tabs (Radix). |

There are no other global shortcuts.

## The header of a page

`src/components/shell/page.tsx`.

| Component | Props | Notes |
| --------- | ----- | ----- |
| `PageHeader` | `title`, `badges?`, `description?`, `back?: { href, label }`, `actions?` | The `<h1>` in `font-display`, plain ink, 20 px (22 px from `sm`). `badges` sit next to the title (the status of a record). `description` is 13 px. `back` is a link above the title to the list the record belongs to, with a chevron. `actions` sit on the right, the primary one last; on a phone they take the full width below the title. |
| `PageBody` | props of `<div>` | The body under the header: the gutter (`px-4`, `sm:px-5`, `lg:px-6`), a column with `gap-4`, `pb-10`. |
| `SectionTitle` | children, `description?`, `actions?` | An `<h2>` inside a page. |
| `gutter` | `"px-4 sm:px-5 lg:px-6"` | The side padding of every page, for a part that is not inside `PageBody`. |

Header and body rise in over 200 ms (`animate-rise-in`).

Back links lead to a fixed list address, not to the browser's history: a record opened from a link in an email still has a way up.

## Settings tabs

The shop settings are one entry of the navigation and several pages under `src/app/(panel)/settings/(shop)/`, framed by `SettingsFrame`: one `PageHeader` ("Shop settings"), then a `<nav aria-label="Sections of the shop settings">` with `tabListClass` (the line of tabs) holding links styled with `tabClass`, the current one marked with `aria-current="page"`.

| Tab | Address | Needs |
| --- | ------- | ----- |
| Company | `/settings/company` | `settings.read` |
| Shipping rules | `/settings/shipping` | `settings.read` |
| Delivery fee | `/settings/delivery-fee` | `settings.read` |
| Pricing & supplier | `/settings/pricing` | `catalog.read` |
| Order costs | `/settings/order-costs` | `finance.read` |
| Orders and returns | `/settings/orders` | `settings.read` |
| Payments | `/settings/payments` | `settings.read` |
| Footer Settings | `/settings/footer` | `settings.read` |

A tab is shown only with its permission. `/settings` itself opens the first section the admin may open (`firstSettingsSection`). The Company tab carries a gold dot and a hidden "(incomplete)" while the API reports details missing for invoices, and every `settings.read` section then shows the warning "Invoices cannot be issued yet". What each section holds is in [shop settings](../features/shop-settings.md).

Tabs that switch content inside one page (Today, Payments, Rewards, a customer) use `Tabs` from `src/components/ui/controls.tsx`; see [Components](components.md#checkbox-switch-radiogroup-tabs).

## When a page fails

| Case | Shown | File |
| ---- | ----- | ---- |
| The code of a page throws | `Crash` inside the shell: "This page ran into a problem", "Try again", "To the start page" (a full load). The navigation stays. | `src/app/(panel)/error.tsx` |
| The whole application throws | The last resort. | `src/app/global-error.tsx` |
| An address that does not exist | | `src/app/not-found.tsx` |

Errors of the API are not thrown into these; they are shown where they happen (see [Patterns](patterns.md#errors)).
