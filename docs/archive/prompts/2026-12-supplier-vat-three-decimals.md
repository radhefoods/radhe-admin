# Prompt for the admin panel agent: three decimals for the VAT of the supplier

Copy everything below the line into the agent that works on the admin panel (`radhe-admin`).

---

You are working on the Radhe Foods admin panel (`radhe-admin`, Next.js). The API changed how the VAT of the supplier (Vorsteuer) of an order is rounded, in "Cost & profit" on the order page. Change the panel to show it.

**Why.** The owner checked an order of thirteen lines whose goods cost 36.89: 7 % of that is 2.58, the panel showed 2.55. Every line had been rounded to the cent before the lines were added up. The owner decided: a line shows three decimals of a euro, and the order is rounded once.

Until you change the panel it works: the total of the order is right already. Only the lines still show two decimals, so they do not visibly add up to the total.

**Read first**: rule 1 and the tables "The figures of a line" and "An order as a whole" of the backend's document [order-profit.md](../../features/order-profit.md), and section 32 of [admin-api.md](../../api/admin-api.md). Replace the panel's copies with them (`docs/reference/backend/order-profit.md`, `docs/api/admin-api-reference.md`) and note the date in `docs/reference/backend/README.md`. This prompt is the summary; where they differ, the documents are right.

**Do not change the theme, the Liquid Glass look, colours, fonts, layout or any unrelated functionality.**

## What the API answers now

`GET /v1/admin/finance/orders/{id}/profit`, amounts in cents as before. Nothing was added or renamed.

- **A line** (`lines[].ordered`, `lines[].final`): `supplierVat`, `supplierPayment` and `netVat` carry **a tenth of a cent**. `16.4` is 0.164 €, `35` is 0.350 €. They were whole cents before.
- **The order** (`ordered.vat`, `final.vat`): `supplier` and `net` are whole cents as before. `supplier` is the VAT of every line added up unrounded and then rounded once. It can differ from the sum of the lines' `supplierVat` by less than a cent.
- `goods.supplierPayment` is `goods.buyingTotal` plus `vat.supplier`.
- `unit.calculation` (the calculation of one pack) is unchanged.
- Nothing is stored: orders placed earlier answer the new figures too.

Example, two packs that cost 3.06 together at 7 %: `"supplierVat": 21.4, "supplierPayment": 327.4, "netVat": 14.6`.

## What to change

1. **The table of the products** (`src/features/orders/order-profit.tsx`): the columns "Supplier VAT (Vorsteuer)", "Total supplier payment" and "Net VAT (Zahllast)" show **three decimals, always**: €0.164, €0.350, €3.274. Every other column keeps two. `formatFine` rounds to the cent and `formatExact` drops closing zeros and goes to four decimals, so neither fits: add a formatter for a tenth of a cent next to them in `src/features/finance/profit-format.ts` and let `Figure` take it for these three columns. A negative net VAT keeps the minus sign the other amounts use; `null` stays a dash.
2. **The crossed-out ordered value** in these three columns: compare at a tenth of a cent, so that 0.164 against 0.160 counts as different. Check what `differs` does today.
3. **"Goods and VAT"** (`final.goods`, `final.vat`): keep two decimals and show what the API answers. Never add the lines up in the panel.
4. **Types**: the fields are numbers with decimals already (`FineCents`); change a comment that says whole cents.
5. **Tests** (`src/features/orders/order-profit.test.tsx`, `src/features/finance/profit-format.test.ts`): fixtures of a line get the new figures; the check that `vat.supplier` equals the sum of the lines must allow a difference under one cent; add a case for the new formatter (16.4, 35, 0, a negative amount, `null`).

## Rules

- Do not calculate VAT in the panel. Every figure comes from the API.
- The calculation of one pack (the row that opens), the summary of the order and the pricing screens of the catalogue and the settings do not change.
- No new permission: `finance.read` as before.

## How to work

Write your plan first (which files change and how) and wait for my go before coding. Then implement, update the tests, run the panel's lint, type check and tests, and report what you changed, what you left out and anything in the documents that did not match the API.

---

## Outcome (10 December 2026)

The plan was sent first and built on the owner's yes, the same day. What the panel does is in [order costs and profit](../../features/order-costs-and-profit.md); this is what became of each part.

| Part | Outcome |
| --- | --- |
| 1. The table of the products | **Built**: "Supplier VAT (Vorsteuer)", "Total supplier payment" and "Net VAT (Zahllast)" show three decimals, always, in the table and in the list of a narrow window. A new formatter `formatTenth` in `src/features/finance/profit-format.ts`; `Figure` takes it through a switch `tenth` |
| 2. The crossed-out ordered value | **Built**: `differs` compared the two-decimal text, so 0.164 against 0.160 counted as the same. It now takes the formatter of the column |
| 3. "Goods and VAT" | **Unchanged**: two decimals, the figures of the API, nothing added up |
| 4. Types | Comments of `src/lib/api/types/finance.ts` name the tenth of a cent of a line and the single rounding of the order |
| 5. Tests | The formatter (16.4, 35, 0, a negative amount, `null`, a half), `differs` at a tenth, the three columns in both layouts, the example of the brief (21.4, 327.4, 14.6), a crossed-out value that differs in the third decimal only, and the sum of the lines within one cent of `vat.supplier` |
| Documents | `docs/reference/backend/order-profit.md` and `docs/api/admin-api-reference.md` copied again, the date noted in `docs/reference/backend/README.md` |

Beyond the brief:

- **The mock API** (`mocks/modules/finance.ts`) rounds as the API does now: a line to a tenth of a cent, the order from the unrounded lines, once. The tests take their figures from it.

Left out: nothing of the brief. The calculation of one pack, the order summary, the pricing screens and the permissions were not touched; no width, colour or layout was changed.

What did not match between the documents and the API:

- The documents say `supplierPayment` of a line carries a tenth of a cent. In `src/modules/finance/order-profit.ts` it is `fineCents(buyingTotal + supplierVat)`, and `buyingTotal` keeps up to four decimals of a cent, so the field can carry more (a pack bought for 1.3475). The panel prints three decimals, halves up. In such a row "Total buying cost excl. VAT" (two decimals) plus "Supplier VAT" need not visibly equal "Total supplier payment".

Checks: type check, linter, format check; the unit and component tests of finance, orders, supply, the settings and the mock (145 and 28 tests) pass. The browser tests were not run, and nobody has seen the section in a browser or against the real API. Each of the three columns is one digit wider: whether the thirteen columns still fit the owner's screen is to be seen there.
