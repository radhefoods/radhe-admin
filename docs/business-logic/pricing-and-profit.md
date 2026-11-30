# Pricing and profit

How a selling price comes from a buying price, and how the profit of an order is worked out. Both calculations are the API's. The panel sets their inputs, shows their results and previews a price before a save. Backend rules: [`reference/backend/supplier-import.md`](../reference/backend/supplier-import.md) ("Prices") and [`reference/backend/order-profit.md`](../reference/backend/order-profit.md); contract: sections 31 and 32 of [`api/admin-api-reference.md`](../api/admin-api-reference.md). The screens are described in [`features/pricing-and-supplier.md`](../features/pricing-and-supplier.md) and [`features/order-costs-and-profit.md`](../features/order-costs-and-profit.md).

The backend calls the first calculation **Model A** (the price of a product) and the second **Model B** (the profit of an order). Model B uses Model A for the cost of the goods.

## From a buying price to a selling price (Model A)

```text
buying price
+ fulfilmentPercent of the buying price
+ extraPercent of the buying price + extraAmount      (other expenses)
+ markupPercent of all of the above
+ VAT of the product
= price, rounded to the cent at the end only
```

With 10 % fulfilment, 35 % markup and 7 % VAT, a pack bought for 138 cents: fulfilment 13.8, markup 53.13, price before VAT 204.93, VAT 14.3451, price **219 cents**.

| Value of the rule | Meaning | Limit |
| ----------------- | ------- | ----- |
| `fulfilmentPercent` | What handling an order costs, in percent of the buying price. | 0 to 1000, two decimals |
| `extraPercent` | Further costs, in percent of the buying price. | 0 to 1000, two decimals |
| `extraAmount` | A fixed amount per pack, whole cents. | 0 to 100,000 cents |
| `markupPercent` | The profit added on the buying price and all charges. | 0 to 1000, two decimals |

- The buying price (`cost` on a pack size) is in cents with up to four decimals and is taken as it is. Nothing is rounded before the end.
- **A markup is not a margin.** 35 % on top of the costs leaves 25.9 % of the price before VAT. The pricing answer of the API gives both figures.
- VAT is not part of the rule: it is the `vatRate` of the product.

The panel has the same arithmetic in `priceFromCost` (`src/features/supply/pricing.ts`) and the mock API in `mocks/pricing.ts`. In the panel it is used for previews only; see [`money-vat-and-units.md`](money-vat-and-units.md).

### Four levels set the rule

Each of the four values is taken from the nearest level that sets it:

1. the pack size (`priceRule` on the pack size),
2. its product (`pricing` on the product),
3. the category, the nearest one going up the tree that sets the value (`pricing` on a category),
4. the shop (`pricing` in the supply settings).

The levels are resolved value by value, so a pack size can set its own markup and still follow the shop's fulfilment cost. A level that sets nothing is not stored as zeros: an override holds only the values that are set, is replaced as a whole on every write, and `null` removes it. A value of 0 is a value.

The API reports who set each value (`sources`: `shop`, `category`, `product`, `variant`), and the block "Pricing" prints it. The panel resolves the same chain itself (`resolveRule`, `categoryOverrides`, `inheritedRule`) for one purpose: to show under an empty field what counts instead, and to preview a price.

### Fulfilment and markup per pack size (SKU)

A pack size is one article number. Since 11 November 2026 it can set values of the rule itself, below its product. The backend's example: a 5 kg bag of rice sets nothing and follows the shop (10 % and 35 %): 8.00 → 8.80 → 11.88 → **12.71** euros. The 10 kg bag has `priceRule: { fulfilmentPercent: 12, markupPercent: 40 }`: 15.00 → 16.80 → 23.52 → **25.17** euros; by the rule of the shop it would be 23.83. In the panel the four optional fields stand in every pack-size row of the product form ([`DECISIONS.md`](../../DECISIONS.md), "A price rule per pack size").

### Price mode: `auto` or `manual`

Each pack size has a price mode (`priceMode`).

| Mode | Who sets the regular price | When it changes |
| ---- | -------------------------- | --------------- |
| `auto` | The API, from the buying price and the rule of the pack size. | Whenever the buying price, a rule on any of the four levels, the category or the VAT rate of the product changes; and on every upload of the supplier's file. |
| `manual` | The admin. | Only when the admin types another price. A rule of its own then changes nothing about the price: it only says what the price earns. |

Rules of the API the panel is built around:

- Sending a `regularPrice` without a `priceMode` makes a pack size `manual`. So the form **never sends a regular price** for a saved pack size whose switch "Price follows the buying price" is on.
- A new pack size needs a regular price even in `auto`; the API keeps it and calculates over it. The form sends what its preview gives.
- Without a buying price nothing can be calculated: an `auto` price stays as it is.
- A sale price stays while it is below the regular price; if a new regular price falls to or below it, the sale ends. Every change is in the price history.
- Saving the rule of the shop recalculates every `auto` price at once; the answer says how many changed (`repriced`), and the panel asks before sending a changed rule.

## What a price earns: product-level profitability

For every pack size the API answers what the price customers pay now earns (`profit` in `GET /supply/products/{id}/pricing`):

| Figure | Meaning |
| ------ | ------- |
| `net` | The selling price without its VAT, whole cents. |
| `costs` | Buying price plus the fulfilment charge and the other expenses of the rule. |
| `profit` | `net` less `costs`; negative for a loss. |
| `markupPercent` | The profit in percent of the costs. |
| `marginPercent` | The profit in percent of the net price. |

For the example pack: net 205, costs 151.8, profit 53.2 cents, a markup of 35.05 % and a margin of 25.95 %.

This is profit **per pack, before anything an order costs**: no delivery, no packaging, no payment fee, no discount code. It uses the current price (the sale price when the pack is on sale) and the rule as it is today. The panel shows it in the block "Pricing" of a product, and warns when it is negative ("This price is below what the pack costs"), which can happen with a price set by hand or a sale. There is no list or report of products by profit.

## The profit of an order (Model B)

Worked out by the API per order (`GET /finance/orders/{id}/profit`) and shown in the card "Cost & profit". All figures are without VAT unless a row says otherwise: VAT is collected for the tax office and is neither revenue nor cost.

```text
revenue   = selling prices of the lines before VAT, after discounts
          + the delivery fee the customer paid, without its VAT
costs     = buying price x units that are not back on the shelf
          + fulfilment percentage of the buying price x units that were packed
          + other expenses of the rule x units that were packed
          + delivery cost + packaging cost + other costs of the order
          + payment fee
          + goodwill (money given back beyond the bill)
profit    = revenue - costs
margin    = profit in percent of the revenue
```

### A snapshot per order

When an order is placed the API copies into it: the buying price of every pack, the price rule of its pack size put together from all four levels, whether the price followed the rule, and the costs of an order from the settings. The profit is worked out from these copies only. A later change of a buying price, a rule or a cost setting changes the orders that follow and never an earlier one. An order from before the costs were kept has `costs: null` and counts 0 for them; the card says so.

### Costs of the order: per order or per box

The three costs of Settings → Order costs are whole cents without VAT.

| Setting | Under the flat delivery fee | Under box-based shipping |
| ------- | --------------------------- | ------------------------ |
| Delivery cost | once per order | once **per box** of the order |
| Packaging cost | once per order | once **per box** of the order |
| Other costs | once per order | once per order |

Two boxes at a delivery cost of €6.50 are recorded as €13.00, also when the customer paid nothing for the delivery. Delivery revenue is what the customer paid for delivery without its VAT, so 0 for a free delivery. These costs count for every order that was not cancelled, and for a cancelled one only if it had left already. See [`delivery-and-shipping.md`](delivery-and-shipping.md).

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
| Costs counted | Buying price, fulfilment, other expenses of the rule | The same per unit, plus delivery, packaging, other costs, the payment fee, goodwill |
| Rule and buying price used | Today's | The snapshot of the day the order was placed |
| Discounts and refunds | Not counted (the current price only) | Counted |
| Panel code | `src/features/catalogue/pricing-panel.tsx` | `src/features/orders/order-profit.tsx` |

The panel computes neither. It adds nothing up in either screen, with the one exception named in [`money-vat-and-units.md`](money-vat-and-units.md).

## What the panel does not have

- No profit across orders, products, brands or periods: the API has no such call.
- The supplier's file, which brings the buying prices in daily, cannot be uploaded from the panel yet. A buying price can be typed on a pack size. See the list in [`features/pricing-and-supplier.md`](../features/pricing-and-supplier.md).
