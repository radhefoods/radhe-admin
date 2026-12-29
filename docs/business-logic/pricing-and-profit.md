# Pricing and profit

How a selling price comes from a buying price, and how the profit of an order is worked out. Both calculations are the API's. The panel sets their inputs, shows their results and previews a price before a save. Backend rules: [`reference/backend/supplier-import.md`](../reference/backend/supplier-import.md) ("Prices") and [`reference/backend/order-profit.md`](../reference/backend/order-profit.md); contract: sections 31 and 32 of [`api/admin-api-reference.md`](../api/admin-api-reference.md). The screens are described in [`features/pricing-and-supplier.md`](../features/pricing-and-supplier.md) and [`features/order-costs-and-profit.md`](../features/order-costs-and-profit.md).

The backend calls the first calculation **Model A** (the price of a product) and the second **Model B** (the profit of an order). Model B uses Model A for the cost of the goods.

## From a buying price to a selling price (Model A)

```text
buying price      ÷ (1 − fulfilmentPercent / 100) = buying cost (what the pack costs, without VAT)
buying cost       ÷ (1 − marginPercent / 100)     = price without VAT
price without VAT × VAT rate of the product       = VAT
price without VAT + VAT                           = price
```

Fulfilment and margin are **shares of the result**, not percentages on top: a fulfilment of 10 % means that the fulfilment is 10 % of the buying cost, and a margin of 40 % that the profit is 40 % of the price without VAT. Every step is rounded to the cent (half up), and the buying cost is never below the buying price.

The owner's example, a pack bought for €100.00 with 10 % fulfilment, 40 % margin and 7 % VAT on both sides:

| Step | Amount |
| ---- | ------ |
| Buying price | 100.00 |
| Fulfilment (10 % of the buying cost) | 11.11 |
| Buying cost without VAT | 111.11 |
| VAT of the supplier (7 %, Vorsteuer) | 7.78 |
| Paid to the supplier | 118.89 |
| Margin (40 % of the price without VAT) | 74.07 |
| Price without VAT | 185.18 |
| VAT of the customer (7 %, Umsatzsteuer) | 12.96 |
| Price | **198.14** |
| VAT to pay (12.96 − 7.78, Zahllast) | 5.18 |

| Value of the rule | Meaning | Limit |
| ----------------- | ------- | ----- |
| `fulfilmentPercent` | What handling an order costs, as a share of the buying cost. | 0 to 99.99, two decimals |
| `marginPercent` | The profit, as a share of the price without VAT. | 0 to 99.99, two decimals |

- The buying price (`cost` on a pack size) is in cents with up to four decimals and is taken as it is.
- **A margin is not a markup.** 40 % of the price is two thirds on top of the costs. 100 % and more has no price and is refused ("A margin must be below 100 %.").
- VAT is not part of the rule: the price uses the `vatRate` of the product.
- **The VAT of the supplier** is a rate of its own (`costVatRate` on a pack size, hundredths of a percent; without one, the rate of the product). It changes no price: it says what the supplier is paid and what VAT is left to pay.
- Until 7 December 2026 the rule added percentages on top (fulfilment, other expenses, markup) and rounded once at the end. The fields `markupPercent`, `extraPercent` and `extraAmount` are gone and refused by the API. Orders of before keep that rule; see "Orders from before the margin formula" below.

The panel has the same arithmetic in `priceFromCost` (`src/features/supply/pricing.ts`) and the mock API in `mocks/pricing.ts`. In the panel it is used for previews only; see [`money-vat-and-units.md`](money-vat-and-units.md).

### Four levels set the rule

Each of the two values is taken from the nearest level that sets it:

1. the pack size (`priceRule` on the pack size),
2. its product (`pricing` on the product),
3. the category, the nearest one going up the tree that sets the value (`pricing` on a category),
4. the shop (`pricing` in the supply settings).

The levels are resolved value by value, so a pack size can set its own margin and still follow the shop's fulfilment. A level that sets nothing is not stored as zeros: an override holds only the values that are set, is replaced as a whole on every write, and `null` removes it. A value of 0 is a value.

**A copy is not a rule.** A product or a pack size that stores the same value as the level above stops following it: a later change above would not reach it. The forms of a product and of a pack size therefore send nothing for a rule the admin did not touch, leave out a value that equals the level above (compared at two decimals), and send `null` when nothing of its own is left (`overrideChange` in `src/features/supply/pricing.ts`). A category is saved as typed.

The API reports who set each value (`sources`: `shop`, `category`, `product`, `variant`), and the block "Pricing" prints it. The panel resolves the same chain itself (`resolveRule`, `categoryOverrides`, `inheritedRule`) for one purpose: to show under an empty field what counts instead, and to preview a price.

### Fulfilment and margin per pack size (SKU)

A pack size is one article number. Since 11 November 2026 it can set values of the rule itself, below its product. The backend's example: a 5 kg bag of rice sets nothing and follows the shop (10 % and 40 %): 8.00 → 8.89 → 14.82 → **15.86** euros. The 10 kg bag has `priceRule: { fulfilmentPercent: 12, marginPercent: 30 }`: 15.00 → 17.05 → 24.36 → **26.07** euros; by the rule of the shop it would be 29.72. In the panel the two optional fields stand in every pack-size row of the product form ([`DECISIONS.md`](../../DECISIONS.md), "A price rule per pack size").

### Price mode: `auto` or `manual`

Each pack size has a price mode (`priceMode`).

| Mode | Who sets the regular price | When it changes |
| ---- | -------------------------- | --------------- |
| `auto` | The API, from the buying price and the rule of the pack size. | Whenever the buying price, a rule on any of the four levels, the category or the VAT rate of the product changes; and on every upload of the supplier's file. |
| `manual` | The admin. | Only when the admin types another price. A rule of its own then changes nothing about the price: it only says what the price earns. |

Rules of the API the panel is built around:

- Sending a `regularPrice` without a `priceMode` makes a pack size `manual`. So for a saved pack size whose switch "Price follows the buying price" is on, the form sends a regular price only when the admin typed it last, and then **always together with `priceMode: "auto"`**: the pack size keeps following, and the API sets its margin to the one that gives the price (since 2026-12-28). The margin and the price are worked out by the API, never by the panel; see [`pricing-and-supplier.md`](../features/pricing-and-supplier.md#regular-price-and-margin-while-the-switch-is-on).
- A new pack size needs a regular price even in `auto`; the API keeps it and calculates over it. The form sends what its preview gives.
- Without a buying price nothing can be calculated: an `auto` price stays as it is.
- A sale price stays while it is below the regular price; if a new regular price falls to or below it, the sale ends. Every change is in the price history.
- Saving the rule of the shop recalculates every `auto` price at once; the answer says how many changed (`repriced`), and the panel asks before sending a changed rule.

## What a price earns: product-level profitability

For every pack size the API answers what the price customers pay now earns (`profit` in `GET /supply/products/{id}/pricing`):

| Figure | Meaning |
| ------ | ------- |
| `net` | The selling price without its VAT, whole cents. |
| `costs` | The buying cost: buying price plus the fulfilment of the rule. |
| `profit` | `net` less `costs`; negative for a loss. |
| `marginPercent` | The margin really made: the profit in percent of the net price. |
| `vat`, `supplierVat`, `netVat` | The VAT of the customer in the price, the VAT of the supplier on the buying cost, and the first less the second (the VAT to pay). |

For a pack bought for 138 cents and sold by the rule for 273: net 255, costs 153, profit 102 cents, a margin of 40 %; VAT 18, VAT of the supplier 11, VAT to pay 7.

This is profit **per pack, before anything an order costs**: no delivery, no packaging, no payment fee, no discount code. It uses the current price (the sale price when the pack is on sale) and the rule as it is today. The panel shows it in the block "Pricing" of a product, and warns when it is negative ("This price is below what the pack costs"), which can happen with a price set by hand or a sale. There is no list or report of products by profit.

## The profit of an order (Model B)

Worked out by the API per order (`GET /finance/orders/{id}/profit`) and shown in the card "Cost & profit". All figures are without VAT unless a row says otherwise: VAT is collected for the tax office and is neither revenue nor cost.

```text
revenue   = selling prices of the lines before VAT, after discounts
          + the delivery fee the customer paid, without its VAT
costs     = buying price x units that are not back on the shelf
          + fulfilment of one pack (buying cost less buying price) x units that were packed
          + delivery cost, without the VAT in it where the order has a VAT rate of the delivery service on record
          + packaging cost + other costs of the order
          + payment fee
          + goodwill (money given back beyond the bill)
profit    = revenue - costs
margin    = profit in percent of the revenue
```

Beside the profit the answer shows two more groups, per line and for the order, and the card prints them as "Goods and VAT":

- **The goods alone** (`goods`): what they cost without VAT (`buyingTotal`), what the supplier is paid for them (`supplierPayment`), and what they earn before the costs of the order itself (`grossProfit`, `marginPercent`).
- **The VAT of both sides** (`vat`), since 17 December 2026 in two parts that share nothing. `vat.goods`: `customer` (Umsatzsteuer: the VAT of the bill without the VAT in the delivery fees), `supplier` (Vorsteuer, on the buying cost at the supplier's rate) and `net`, the first less the second (Zahllast). `vat.delivery`: `customer` (the VAT in the delivery fees; 0 for a free delivery), `supplier` (the VAT included in the delivery cost of the order, taken out of it at the VAT rate of the delivery service, a setting of Order costs that is copied into the order when it is placed: 6.99 € at 19 % hold 1.12 €) and `net`. **No rate is assumed**: an order placed while none was stated, and every order from before that day, has `delivery.supplier: null`, nothing is taken off for it, and the card says "not on record". The delivery part does not depend on what the customer paid: a free delivery has 0 from the customer and still the VAT of the delivery service, so its net is negative. At the top, `vat.customer` is the VAT of the whole bill, `vat.supplier` the Vorsteuer on record and `vat.net` the total Zahllast, the two net figures together. The API works all of them out; the panel prints them. **The VAT of the supplier of the goods is rounded once, for the order** (since 10 December 2026): the API adds the VAT of every line up unrounded and then rounds to the cent, so an order whose goods all carry 7 % shows 7 % of what they cost. A line shows its share to a tenth of a cent (`supplierVat`, `supplierPayment`, `netVat`: `16.4` is 0.164 €), printed with three decimals; the sum of the lines can be less than a cent away from the figure of the order. Before, every line was rounded to the cent first: an order of thirteen lines that cost 36.89 showed 2.55 where 7 % is 2.58. The VAT in what packaging and the payment cost the shop is not on record and not in it.

### A snapshot per order

When an order is placed the API copies into it: the buying price of every pack, the price rule of its pack size put together from all four levels, whether the price followed the rule, the VAT rate of the supplier for it, and the costs of an order from the settings, with the VAT rate of the delivery service where one is stated. The profit is worked out from these copies only. A later change of a buying price, a rule or a cost setting changes the orders that follow and never an earlier one. An order from before the costs were kept has `costs: null` and counts 0 for them; the card says so.

### Orders from before the margin formula

An order placed before 7 December 2026 was priced by a markup: percentages on top of the buying price, with other expenses in between. It keeps that rule. The API marks each of its lines with `unit.basis: "markup"` and works it out exactly as it was then; its other expenses are counted inside the fulfilment cost. The panel never converts or recalculates such an order: it prints the figures of the API and names the percentages "Fulfilment (on top, …)" and "Markup (…)" ([`features/order-costs-and-profit.md`](../features/order-costs-and-profit.md)).

### Costs of the order: per order or per box

The three costs of Settings → Order costs are whole cents without VAT.

| Setting | Under the flat delivery fee | Under box-based shipping |
| ------- | --------------------------- | ------------------------ |
| Delivery cost | once per order | once **per box** of the order |
| Packaging cost | once per order | once **per box** of the order |
| Other costs | once per order | once per order |

Two boxes at a delivery cost of €6.50 are recorded as €13.00, also when the customer paid nothing for the delivery. **The delivery cost includes VAT, and the profit counts it without** (since 18 December 2026): it is what the delivery service is paid, as it is invoiced. Where the order has a VAT rate of the delivery service on record, the API takes the VAT out of the cost at that rate (`costs.deliveryVat`, `summary.deliveryCostVat`: 112 for 699 at 19 %, never 133 on top), shows the cost as it is paid and counts 5.87 € against the profit; that VAT comes back from the tax office and is the same figure as `vat.delivery.supplier`. Without a rate (`null`) nothing is taken out and the whole cost counts; a rate of 0 takes out 0. The delivery fees of an order (`deliveryFees`, since 12 December 2026) are what the customer was charged for the delivery as it stands in the bill, VAT included: 4.99 € is `499`, a free delivery `0`. The VAT in them (`deliveryFeesVat`) is stated beside them and is no revenue: the revenue and the profit hold the fees without it, so no profit figure changed when the earlier "delivery revenue" (the fee without its VAT) was given up. These costs count for every order that was not cancelled, and for a cancelled one only if it had left already. See [`delivery-and-shipping.md`](delivery-and-shipping.md).

### Payment fee: estimate, then actual

The fee of the payment provider starts as an **estimate** from the settings: a percentage of what the customer pays plus an amount per payment (default 1.5 % and 25 cents). The API asks Stripe for the real fee when the money is captured, and again with its scheduled jobs for up to 14 days. From then on the **actual** fee is used. Stripe keeps its fee when a payment is refunded, so it stays a cost. The answer says which one the figures use (`paymentFee.source`: `actual`, `estimate`, or `none` without a payment), and the card shows it as a badge next to "Stripe processing fee".

### As ordered, and as it ended

Two bills are compared: the order as the customer agreed to it (`ordered`) and as it ended after corrections, returns and a cancellation (`final`). `profitAsOrdered + refundAdjustment = netProfit`.

- **Costs follow the stock.** A unit that went back on the shelf was not spent: one corrected away, one returned and put back, every unit of a cancelled order. A unit that came back and was not put back stays a cost. A unit that was delivered and came back still cost its handling.
- **Goodwill.** Money refunded beyond what the bill called for is a cost.
- **Not paid yet** (`state: "not_paid"`): the figures are what is expected.
- **Incomplete** (`complete: false`): a line has no buying price, so its cost is missing and the profit shown is too high.

The card prints the final figures, with the ordered figure crossed out where it differs. For each line it can also open the Model A calculation of one pack with the rule of the snapshot, and says when the price charged was not the calculated one (set by hand, or reduced).

## Product level and order level side by side

| | Product level | Order level |
| - | ------------- | ----------- |
| Question | What does one pack earn at today's price? | What did this order earn? |
| API call | `GET /supply/products/{id}/pricing` | `GET /finance/orders/{id}/profit` |
| Screen | Block "Pricing" on the product page | Card "Cost & profit" on the order page |
| Permission | `catalog.read` | `finance.read` |
| Costs counted | Buying price and fulfilment of the rule | The same per unit, plus delivery, packaging, other costs, the payment fee, goodwill |
| Rule and buying price used | Today's | The snapshot of the day the order was placed |
| Discounts and refunds | Not counted (the current price only) | Counted |
| Panel code | `src/features/catalogue/pricing-panel.tsx` | `src/features/orders/order-profit.tsx` |

The panel computes neither, and adds nothing up in either screen. Where it calculates a price itself it is a preview; see [`money-vat-and-units.md`](money-vat-and-units.md).

## What the panel does not have

- No profit across orders, products, brands or periods: the API has no such call.
- The supplier's file, which brings the buying prices in daily, cannot be uploaded from the panel yet. A buying price can be typed on a pack size. See the list in [`features/pricing-and-supplier.md`](../features/pricing-and-supplier.md).
