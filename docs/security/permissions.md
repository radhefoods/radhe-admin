# Roles, permissions and protected pages

The permission model is the API's (sections 0.5 and 3 of the [API reference](../api/admin-api-reference.md)); `src/lib/auth/permissions.ts` mirrors it exactly. The panel uses it to shape the interface. **The API enforces every permission in any case**: hiding a button is a courtesy, not the protection.

## The model

- A permission is `<resource>.<action>`, with the actions `read` and `manage`.
- `read` and `manage` are independent: `orders.manage` does not imply `orders.read`.
- A role holds a list of permissions. `*` grants everything; `orders.*` grants both actions of a resource (`hasPermission`).
- The system role with the key `super_admin` has `*` and cannot be edited or deleted.
- An admin has exactly one role. Roles and their permissions are managed in the panel ([team and roles](../features/team-and-roles.md)).

## The 17 resources (33 permissions)

`analytics` has `read` only. The "covers" text is the one the role editor shows (`RESOURCE_LABELS`).

| Resource        | Label in the panel     | Covers                                                                                              | Pages gated by `read` |
| --------------- | ---------------------- | --------------------------------------------------------------------------------------------------- | --------------------- |
| `orders`        | Orders                 | Orders and their status, actions on chosen orders, returns, problem reports, the Today overview      | `/`, `/orders`, `/fulfilment`, `/returns`, `/issues` |
| `quotations`    | Wholesale quotations   | Requests from the wholesale site, prices per carton, the quotation email with its PDF, the outcome   | `/quotations` |
| `wholesale`     | Wholesale catalogue    | Wholesale categories and products, SKUs with cartons and stock, pictures, import and export          | `/wholesale/*` |
| `payments`      | Payments               | The payment of an order, refunds, invoices and credit notes                                          | `/payments/*` |
| `finance`       | Costs and profit       | Read: costs and profit, with the buying prices, of every order and the order costs in the settings. Manage: change order costs | `/settings/order-costs`, the "Cost & profit" card of an order |
| `customers`     | Customers              | Customer accounts and blocking, the referrals                                                        | `/customers`, `/referrals` |
| `catalog`       | Catalogue              | Categories, products, stock, pictures, import and export, the homepage banners, the search synonyms | `/catalogue/products`, `/categories`, `/search-synonyms`, `/banners`, `/settings/pricing` |
| `discounts`     | Discount codes         | The promotional codes of the retail shop and their uses, the automatic discounts                     | `/catalogue/discounts`, `/catalogue/automatic-discounts` |
| `reviews`       | Order reviews          | What customers wrote about delivered orders: publish, reject, answer in public, delete. Also Trustpilot: its settings, the test of the connection, the figures and the invitations (the role editor's text does not say so)               | `/reviews`, `/trustpilot` |
| `rewards`       | Points and rewards     | The loyalty coins: rules, accounts, ledger; adjustments by hand                                      | `/rewards` |
| `content`       | Content                | The FAQ and the blog                                                                                 | `/content/*` |
| `analytics`     | Analytics              | The figures of the shop on the start page; read only                                                 | the Analytics tab of `/` |
| `notifications` | Communication          | The log of messages to customers, and announcements. Also the back-in-stock emails: their rules, the requests, "Notify now" (the role editor's text does not say so)                                                  | `/communication/*` |
| `settings`      | Shop settings          | Company, delivery fee and estimate, order rules, returns, the payment page                           | `/settings/company`, `/shipping`, `/delivery-fee`, `/orders`, `/payments` |
| `legal`         | Legal texts            | The legal pages of the shop                                                                          | `/settings/legal` |
| `admin_users`   | Team                   | Admin accounts, password and authenticator resets                                                    | `/settings/team` |
| `roles`         | Roles                  | Roles and their permissions                                                                          | `/settings/roles` |

`/profile` and `/styleguide` need a session and no permission.

Some screens need a permission of another resource than their place in the navigation suggests, because the API says so: the pricing settings are `catalog`, the order costs are `finance`, the shipping calculator asks `settings.read`. Each feature document lists the permission of every action.

## Tax & Accounting: not a permission of a role

The menu "Tax & Accounting" is not gated by `can()`. The API decides with `GET /v1/admin/accounting/access/me`: the owner gets everything, an admin with the role `steuerberater` reads and exports and gets further activities as grants of the owner, and everyone else is answered `403 ACCOUNTING_ACCESS_DENIED`, also with a role that has every permission. The 20 activities (`accounting.read`, `accounting.approve`, …) come with that answer and are not part of the role editor or of the 33 permissions above. A tax adviser sees nothing else of the panel. `useAccountingAccess()` and `AccountingAction` do the gating: see [Tax & Accounting](../features/tax-accounting.md).
## Sensitive figures

Buying prices, margins and price rules are internal: they are shown only with `catalog.read`. The costs and profit of an order are shown only with `finance.read`; without it the card is not rendered and the request is not sent ([order costs and profit](../features/order-costs-and-profit.md), [pricing and supplier](../features/pricing-and-supplier.md)).

## How the interface is gated

| Tool                                      | File                                   | Behaviour                                                                                 |
| ----------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------- |
| `RequirePermission`                       | `src/components/domain/permission.tsx` | Around a page or a part of one. Without the permission the admin reads which permission is missing and which role they have, instead of an error from the API. |
| `ActionButton`                            | same                                   | A button for something that changes data. Without the permission it stays visible, disabled, with a hint: the admin learns that the action exists. `blocked` disables it for another reason (the status of the record). |
| `Can`                                     | same                                   | Renders a whole section only with the permission.                                         |
| `useCan()` / `useAuth().can`              | `src/lib/auth/auth-provider.tsx`       | In code: to skip a request the API would refuse, or to choose columns.                    |
| `visibleNavigation`                       | `src/components/shell/nav.ts`          | The sidebar and the search list only the pages the role may open.                         |
| `missingPermissionHint`, `describePermission` | `src/lib/auth/permissions.ts`      | The sentences ("Your role does not include …").                                           |

A query for data the role may not read is disabled (`enabled: can(...)`) rather than sent and refused.

## Protected routes

There is no route protection on the server and none is needed: a page shell contains no data. Protection happens in two places:

1. `PanelGate` (`src/components/shell/app-shell.tsx`) wraps every page under `src/app/(panel)`. Without a session it redirects to `/sign-in` with `returnTo`; with a pending password change to `/change-password`.
   It also waits for the answer on Tax & Accounting and sends a tax adviser to `/accounting` from every address that is not under `/accounting` or `/profile`.
2. Every request for data is authorised by the API with the session cookie and the role.

`src/proxy.ts` sets the content security policy only; it does not look at the session.

## When a role changes while an admin works

A call refused with `ADMIN_PERMISSION_DENIED` makes the panel ask `GET /v1/admin/auth/me` again; navigation and buttons then follow the new permissions without a reload. The error sentence names the permission the API asked for.

## Adding a permission

Only after the API has it. Then: add the resource to `RESOURCES` and `RESOURCE_LABELS` in `src/lib/auth/permissions.ts` (the role editor's matrix builds itself from them), gate the page and its actions, add it to the mock's roles (`mocks/seed.ts`), and update this table.

## Source files

| File                                         | Role                                         |
| -------------------------------------------- | -------------------------------------------- |
| `src/lib/auth/permissions.ts`, `permissions.test.ts` | The model, the labels, the matching rules. |
| `src/components/domain/permission.tsx`       | The gates.                                   |
| `src/components/shell/nav.ts`                | Navigation by permission.                    |
| `src/features/roles/`, `src/features/team/`  | The role editor and the admin accounts.      |
