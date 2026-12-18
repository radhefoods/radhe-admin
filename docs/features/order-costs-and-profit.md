# Order costs and the profit of an order

**Status:** Implemented
**API reference:** section 32 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/order-profit.md`](../reference/backend/order-profit.md)

The API works out what every order earned: what the customer paid without VAT, less what the goods cost, less what the order itself cost. An admin sets the costs of one order (delivery with the VAT rate of the delivery service, packaging, other, and an estimate of the payment fee) on a settings page, and reads the result of each order in a card "Cost & profit" on the order page. Everything here is internal and has permissions of its own, because buying prices and profit are not for everyone who works on orders.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/settings/order-costs` | `src/app/(panel)/settings/(shop)/order-costs/page.tsx` | `OrderCostsSection` (`src/features/settings/order-costs-section.tsx`) | The form "Order costs": three costs, the VAT rate of the delivery service and the estimated payment fee. |
| `/orders/{id}` (card "Cost & profit") | `src/app/(panel)/orders/[id]/page.tsx` | `OrderProfitCard` (`src/features/orders/order-profit.tsx`) | The breakdown of one order, under the order, as wide as the page. |

"Order costs" is a tab of the shop settings (`SETTINGS_SECTIONS` in `src/features/settings/settings-frame.tsx`). The frame of the settings is described in [`shop-settings.md`](shop-settings.md).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `finance.read` | Seeing the tab "Order costs" and the card "Cost & profit". |
| `finance.manage` | Saving the order costs. |

- Without `finance.read` the card is not rendered at all and `GET /finance/orders/{id}/profit` is not asked (`useOrderProfit` is disabled). The tab is hidden; opening its address shows "Your role does not open this page".
- A role with `finance.read` only sees the form locked, with a disabled save button that names the missing permission.
- The settings area opens for a role that holds only `finance.read`: it sees this one tab, and `GET /settings` is not asked for it. "Shop settings" in the sidebar is shown with `settings.read`, `catalog.read` or `finance.read` (`src/components/shell/nav.ts`).
- The link to "Pricing & supplier" under the form is a link only with `catalog.read`.

See [`security/permissions.md`](../security/permissions.md).

## The two calculations, and where the panel shows each

The backend specification names two calculations ([`reference/backend/order-profit.md`](../reference/backend/order-profit.md), first paragraph).

| Name in the specification | What it is | Where the panel shows it |
| ------------------------- | ---------- | ------------------------ |
| **Model A**, the price of a product | Buying price ÷ (1 − fulfilment) gives the buying cost; buying cost ÷ (1 − margin) gives the price without VAT; plus VAT. Fulfilment and margin are shares of the result. It sets the selling price in the catalogue. | (1) Settings → Pricing & supplier, as a live example. (2) The block "Pricing" on a product page, per pack size. (3) Inside "Cost & profit": the row of a product opens to "How the price of one pack comes about", with the rule as it was when the order was placed. Screens 1 and 2 belong to [`pricing-and-supplier.md`](pricing-and-supplier.md). |
| **Model B**, the profit of an order | Revenue without VAT, less the costs of the goods (Model A, per pack and quantity), less delivery, packaging, the payment fee and other costs, and with what refunds changed. | The card "Cost & profit" on the order page, and nowhere else. Its inputs are the page "Order costs". |

There is no screen that shows Model B for more than one order: no profit report, no list column, no figure on the start page. The API offers the breakdown per order only. How the two models work is explained in [`business-logic/pricing-and-profit.md`](../business-logic/pricing-and-profit.md).

## What an admin can do

### Set the order costs

The form holds the whole document of `GET /finance/settings`.

| Field | Typed as | Sent as | Limit |
| ----- | -------- | ------- | ----- |
| Delivery cost (what the delivery service is paid, VAT included) | euros | `deliveryCost`, whole cents | €0 to €10,000.00 |
| VAT rate of the delivery service (%) | percent, two decimals, or empty | `deliveryCostVatRate`, hundredths of a percent (19 is `1900`), or `null` | 0 to 100, or empty |
| Packaging cost | euros | `packagingCost`, whole cents | €0 to €10,000.00 |
| Other costs per order | euros | `otherCost`, whole cents | €0 to €10,000.00 |
| Estimated payment fee: percentage | percent, two decimals | `paymentFee.percent` | 0 to 100 |
| Estimated payment fee: amount per payment | euros | `paymentFee.fixed`, whole cents | €0 to €100.00 |

The limits are `ORDER_COST_LIMITS` in `src/lib/api/types/finance.ts`; the schema is `orderCostsSchema` in `src/features/finance/order-costs.ts`. Delivery and packaging carry the hint "Per order, or per box while box-based shipping is on": under the box rules the API records them once per box of the order (see [`business-logic/delivery-and-shipping.md`](../business-logic/delivery-and-shipping.md)).

**The delivery cost includes VAT** (since 18 December 2026): it is what the delivery service is paid, as it is invoiced, and the one amount of the form that is; the description of the card says "All amounts without VAT, except the delivery cost." **The VAT rate of the delivery service** (since 17 December 2026) is the rate included in it, as on the invoice of the delivery service. Where a rate is stated the API takes the VAT out of the delivery cost at that rate (6.99 € at 19 % hold 1.12 €, never 1.33 € on top) and counts the rest against the profit. It is the one field that may stay empty, and **empty and 0 are different answers**: empty is sent as `null` ("not stated": the API then records no VAT of the delivery service for the orders placed, assumes none, and counts their whole delivery cost), 0 is sent as `0` (an invoice without VAT). The panel never fills a rate in: a saved `null` shows an empty field, a saved `0` shows "0". The hint under it reads "As on the invoice of your delivery service. Leave empty if you do not know it: no VAT is then taken out. Counts for orders placed from now on." The API would keep the stored rate if the field were left out of the `PUT`; the panel sends it every time, so that clearing the field clears the rate.

Under the fee fields a sentence follows what is typed: "An order of €50.00 would cost €0.75 + €0.25 = €1.00 in payment fees." It is an illustration (`feeExample`), not a figure of an order.

Saving sends the whole document with `PUT /finance/settings`, puts the answer into the cache and says "They count for orders placed from now on." There is no confirmation: earlier orders keep the costs they were placed with, so nothing else the panel shows changes. The page warns before leaving with unsaved changes.

### Read the cost and profit of an order

The card loads `GET /finance/orders/{id}/profit` when the order page opens. It has six parts.

1. **Notes** before the figures:

   | Condition in the answer | Text |
   | ----------------------- | ---- |
   | `complete: false` | A warning: "The buying price of N products is not known: the profit shown is too high." |
   | `state: "not_paid"` | "Not paid yet: these figures are what is expected." |
   | `state: "cancelled"` | "Cancelled: only what the order still cost is shown." |
   | `costs: null` | "Placed before order costs were recorded." |
   | `paymentFee.source: "estimate"` | "The payment fee is an estimate until Stripe reports it." |

2. **The products**, one entry per pack size, for all its units, in the owner's order (how they are laid out: "Layout" below):

   | Column | Field of the line (`final`) |
   | ------ | --------------------------- |
   | Quantity | `quantity` ("2", or "2 ordered, 1 kept") |
   | Discount | `discount` |
   | Buying price | `buyingCost` |
   | Fulfilment cost | `fulfilmentCost` |
   | Total buying cost excl. VAT | `buyingTotal` |
   | Supplier VAT (Vorsteuer) | `supplierVat` |
   | Total supplier payment | `supplierPayment` |
   | Selling price excl. VAT | `netRevenue` |
   | Customer VAT (Umsatzsteuer) | `vat` |
   | Final price incl. VAT | `gross` |
   | Gross profit | `profit` |
   | Actual margin % | `marginPercent` |
   | Net VAT (Zahllast) | `netVat` |

   The figures are those of `final`; where the `ordered` figure prints differently it stands crossed out under it. **Supplier VAT, total supplier payment and net VAT show three decimals, always** (`€0.164`, `€0.350`, `€3.274`): the API answers them to a tenth of a cent since 10 December 2026. Every other amount has two. The ordered figure of these three is compared at three decimals too, so `€0.164` against `€0.160` is crossed out. A line without a buying price says "buying price not known" and shows dashes for everything that follows from it. The buying price and the selling price of **one** pack are no columns any more (owner, 7 December 2026): they are in the opened calculation.
3. **The calculation of one pack**, opened from a product that has `unit.calculation`, as two lists side by side (what the pack costs the shop, then what it is sold for; one under the other on a phone): supplier buying price, fulfilment with its percentage, buying cost without VAT, VAT of the supplier with its rate, paid to the supplier, margin with its percentage, selling price before VAT, VAT, final customer selling price. When the price charged differs from the calculated one, a row "Charged" follows with the reason ("price set by hand", "reduced").
4. **Order summary** from `summary`: product revenue, buying costs, fulfilment costs, delivery fees, delivery cost, packaging cost, Stripe processing fee with a badge "actual" or "estimate", other operational costs, profit as ordered, refund adjustments (only when not 0), final net profit, actual profit margin. Costs print as negative amounts; the net profit is green or red by its sign. **Delivery fees** (`summary.deliveryFees`, since 12 December 2026) is what the customer was charged for the delivery as it stands in the bill, **VAT included**: `€4.99` for a fee of 4.99, `€0.00` for a free delivery; the row always shows. It replaces "Delivery revenue" (`summary.deliveryRevenue`, the fee without its VAT), which the API gave up. When `summary.deliveryFeesVat` is above 0, a small line "of which VAT €0.33" stands under the label: the profit holds the fees without that VAT. **Delivery cost** (`summary.deliveryCost`) is what the delivery service is paid, **VAT included** too, as a negative amount (`−€6.99`). Since 18 December 2026 the API states the VAT in it (`summary.deliveryCostVat`), and the same small line stands under its label, "of which VAT €1.12": the same element and classes as under the delivery fees, on the left only, with nothing in the amount column and no row of its own. The line shows when `deliveryCostVat` is a number above 0; `null` (the order has no VAT rate of the delivery service on record) and 0 show no line. The profit counts the delivery cost without that VAT (5.87 € of 6.99 €), so **the rows no longer add up to the profit by the eye** where the line shows, and that is right: "Profit as ordered", "Final net profit" and "Actual profit margin" are `summary.profitAsOrdered`, `summary.netProfit` and `summary.marginPercent` as the API answers them. The note under the list reads "All amounts without VAT, except the delivery fees and the delivery cost. The profit counts both without their VAT." The panel shows every figure as the API answers it and works out none.
5. **Goods and VAT** from `final.goods` and `final.vat`, under the summary. First the four rows of the goods: total buying cost, total supplier payment, gross profit of the goods, margin of the goods. Then the VAT in three groups, each under a small heading (since 17 December 2026, when the API began to state the VAT of the goods and of the delivery apart):

   | Group | Row | Field of `final.vat` |
   | ----- | --- | -------------------- |
   | Goods VAT | Customer VAT (Umsatzsteuer) | `goods.customer` |
   | | Supplier VAT (Vorsteuer) | `goods.supplier` |
   | | Net VAT – Goods (Zahllast) | `goods.net` |
   | Delivery VAT | Customer VAT (Umsatzsteuer) | `delivery.customer` |
   | | Supplier VAT (Vorsteuer) | `delivery.supplier` |
   | | Net VAT – Delivery (Zahllast) | `delivery.net` |
   | Total | Total Net VAT (Zahllast), strong | `net` |

   The VAT in the delivery fees stands with the delivery only, so the two parts add up to the bill. **The supplier VAT of the delivery** is the VAT included in the delivery cost of the order, taken out of it at the VAT rate of the delivery service that the settings stated when the order was placed (since 18 December 2026; for one day the API put the rate on top of the cost). It is the same figure as the line under "Delivery cost" in the summary. Where the order has a rate on record the label names it, "Supplier VAT (Vorsteuer, 19 %)" from `delivery.supplierVatPercent`; where `delivery.supplier` is `null` (no rate was stated, and every order from before 17 December 2026) the row says **"not on record"** in place of an amount. `null` is never printed as €0.00, and a rate of 0 % with its €0.00 is printed as figures. A net figure can be negative, as with a free delivery, and keeps its minus sign. For an order without a rate the total is what the card showed before the change. VAT is neither revenue nor cost; it is shown beside the profit. These are whole cents with two decimals, as the API answers them: the supplier VAT of the goods is that of every line added up unrounded and rounded once, so it can be less than a cent away from the sum of the three-decimal figures of the lines. **The panel adds none of the seven figures up or takes one from another**: the whole-order `vat.customer` and `vat.supplier` are in the answer and are not shown here (the first is "of which VAT" under "What the customer paid", from `customer.vat`).
6. **Refunds** (only when `refunds.profit` is not 0): revenue given back, costs recovered, goodwill. **What the customer paid** (VAT included): agreed, paid, refunded, kept, of which VAT, and "Still to refund" when `customer.pendingRefund` is above 0.

The breakdown is loaded again with the order: after a correction, a return, a cancellation, a refund or a status change.

### Layout (9 December 2026)

The card stands under the two columns of the order page and is as wide as the page. Nothing in it scrolls sideways.

- **The products as a table**, while its thirteen columns fit the card. The product (name, pack, SKU, "buying price not known") has a line of its own and its figures stand in the row under it, so the name never squeezes the figures and the figures of all products stand in the same columns. The heading has the same two lines: "Product", then the thirteen headings. A long heading takes two lines; each column has a smallest width for that (`min` in `FIGURES`). "3 ordered, 2 kept" takes two lines in its cell.
- **The products as a list**, where the table has no room (a tablet, a phone, a narrow window): one block per product with every figure under its own label, in as many columns as fit. The same figures in the same order.
- **Which of the two** is measured, not guessed from the window (`useFits`, `src/lib/hooks/use-fits.ts`): the sidebar opens and closes, so only the room of the card counts. The width the table needed is kept, and the table comes back when the card is that wide again. Both layouts are built from one list (`FIGURES` in `order-profit.tsx`), so a figure cannot be in one and missing in the other. A calculation that was opened stays open when the layout changes.
- **The lists under the products** (order summary, goods and VAT, refunds with what the customer paid) each have a frame of their own (`Panel`) and stand next to each other, as many as fit: three on a wide page, one on a phone.

No label, figure or rule changed with the layout.

### Orders from before the margin formula

An order placed before 7 December 2026 was priced by percentages on top of the buying price. The API answers it with `unit.basis: "markup"`, the rule of then (`fulfilmentPercent`, `extraPercent`, `extraAmount`, `markupPercent`) and figures with up to four decimals of a cent. The panel **converts and recalculates nothing**: it prints the figures as they come, and `ruleLabels` (`profit-format.ts`) names the two percentages in the words of their time:

| `unit.basis` | Row of the fulfilment | Row of the profit |
| ------------ | --------------------- | ----------------- |
| `margin` | "Fulfilment (10 %)" | "Margin (40 %)" |
| `markup` | "Fulfilment (on top, 10 %)", with "+ other expenses 2.5 % + €0.10 per pack" when the rule had some | "Markup (35 %)" |
| `null` (no rule on record) | "Fulfilment" | "Margin" |

The opened calculation of such an order carries the note "Ordered before the margin formula: priced by percentages on top of the buying price, and shown as it was worked out then." The API counts its other expenses inside the fulfilment cost.

## Rules and calculations

- **The panel adds no figures up.** Every total is the API's, because adding rounded figures gives other totals. Since 7 December 2026 this has no exception: the row the panel used to add up itself ("Cost after fulfilment") is the API's `buyingTotal`, shown as "Buying cost without VAT".
- **Units.** Amounts are cents. Buying prices and what follows from them may have up to four decimals of a cent (`FineCents`); what the customer pays is whole cents. Everything is without VAT unless a row says otherwise.
- **Printing** (`src/features/finance/profit-format.ts`): two decimals in the tables (`formatFine`), three decimals, always, in the three columns of a line that carry a tenth of a cent (`formatTenth`: 16.4 cents is `€0.164`, 35 is `€0.350`; halves round up), a cost of the summary and a discount as a negative amount (`formatCost`; the cost columns of the product table are plain amounts, as their headings name them), up to four decimals of a euro in the calculation of one pack (`formatExact`: 13.8 cents is `€0.138`), a percentage without needless zeros (`formatPercent`), and a dash for a figure that is not known.
- **Crossed-out figures** are compared as their column prints them (`differs`): to the cent, or to a tenth of a cent in the three columns of three decimals.
- The percentage of the fee is read with the VAT reader (0 to 100, two decimals) and sent as a plain percentage (`1.5`). The VAT rate of the delivery service is read with the same reader and sent in hundredths of a percent (`1900`), or `null` when the field is empty.
- A change of the settings counts for orders placed afterwards. Each order keeps a copy of the costs, buying prices and price rules it was placed with; this is the API's rule.

## API calls

| Call | Used for | Endpoint function (`src/lib/api/endpoints/finance.ts`) |
| ---- | -------- | ------------------------------------------------------ |
| `GET /v1/admin/finance/settings` | The form | `api.finance.getSettings` |
| `PUT /v1/admin/finance/settings` | Saving the whole document | `api.finance.putSettings` |
| `GET /v1/admin/finance/orders/{id}/profit` | The card of an order | `api.finance.orderProfit` |

Query keys: `finance.settings` and `orders.profit(id)`. The second is a key of the orders on purpose: whatever invalidates `orders.all` loads the breakdown again. A save writes the answer into `finance.settings` and invalidates nothing else. Field errors of the `PUT` land on their fields through `useSubmit`; a failed load shows a notice with "Try again".

## Source files

| File | Role |
| ---- | ---- |
| `src/features/settings/order-costs-section.tsx` | `OrderCostsSection`, the form. |
| `src/features/finance/order-costs.ts` | Schema, defaults, `feeExample`, `feeExampleText`. |
| `src/features/finance/queries.ts` | `useOrderCostSettings`, `useSaveOrderCostSettings`, `useOrderProfit`. |
| `src/features/finance/profit-format.ts` | How the figures are printed; `ruleLabels` for the two ways of pricing. |
| `src/features/orders/order-profit.tsx` | `OrderProfitCard` and its parts. |
| `src/lib/api/types/finance.ts` | `OrderCostSettings`, `OrderProfit` and their parts. |
| `src/features/finance/order-costs.test.ts`, `profit-format.test.ts` | The conversions, the limits, the example, the printing. |
| `src/features/orders/order-profit.test.tsx` | The card: figures, notes, the VAT in the delivery fees and in the delivery cost, the VAT of goods and delivery (with a rate, "not on record", a free delivery, 0 %), the opened calculation, permissions, reload after a correction. |
| `src/features/settings/settings-flows.test.tsx` ("the order costs") | The form and its permissions. |
| `mocks/modules/finance.ts` | The mock, a port of the API's `order-profit.ts`. |

## Not built, limits and known gaps

- **No profit beyond one order.** No report, export or list of orders by profit; the API has none.
- **Not shown although the answer has it:** `ordered.vat` (the card shows the VAT as the order ended), `final.vat.customer` and `final.vat.supplier` (the two parts and the total net VAT are shown), `costs.deliveryVat` of `ordered` and `final` (the summary shows `summary.deliveryCostVat`, the card of the VAT `vat.delivery.supplier`), `vat.delivery.supplierVatRate` (its percentage is shown), `paymentFee.estimate`, `actual`, `percent`, `fixed` and `reportedAt` (only `source` and the amount in the summary are shown), `customer.bill`, `unit.supplierVatRate` (its percentage is shown), `costUnits` and `handledUnits`, `quantity.delivered`, `returned` and `restocked`, and the snapshot `costs` of the order (only whether it is `null`).
- **Boxes, not parcels.** Under the box rules the delivery cost counts the calculated boxes. If the order leaves in another number of parcels the profit is not corrected (limit 3 of [`reference/backend/box-based-shipping.md`](../reference/backend/box-based-shipping.md)).
- The mock derives buying prices, rules and fees for the demo orders from their numbers, prices every seventh order by the markup rule of before (`pricedByMarkup`) so that both ways of pricing are in the demo data, and gives every third order no VAT rate of the delivery service and the others 19 % (`deliveryVatRateOf`) so that "not on record" and a rate are both in it (a demo order is recorded with a delivery cost of €4.50, which holds €0.72 at 19 %); a real order carries them from the day it was placed ([`DECISIONS.md`](../../DECISIONS.md)).
