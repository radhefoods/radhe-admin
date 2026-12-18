# Costs and profit of an order

What every order earned. Two calculations meet:

- **Model A, the price of a product.** Buying price ÷ (1 − fulfilment) is what a pack costs; that ÷ (1 − margin) is the price without VAT; plus VAT. This sets the selling price in the catalogue ([supplier import and pricing](supplier-import-and-pricing.md)).
- **Model B, the profit of an order.** What the customer paid without VAT, less what the goods cost (Model A, per pack and quantity), less what the order itself cost: delivery (without the VAT in it, where that is on record), packaging, the fee of the payment and other costs, and with what refunds changed.

Next to the profit stands the VAT, both ways: what the supplier charged on the goods (Vorsteuer), what the customer paid (Umsatzsteuer), and the difference that goes to the tax office (Zahllast). It is stated for the goods and for the delivery apart, and then for the order as a whole.

Everything here is internal. No customer endpoint answers any of it, and the admin needs the permission `finance.read` to see it.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-11-11; margin formula and VAT figures since 2026-12-07; the VAT of the supplier rounded once per order since 2026-12-10; the VAT of goods and delivery apart since 2026-12-17; the VAT taken out of the delivery cost, which counts against the profit without it, since 2026-12-18 |
| **Code** | `src/modules/finance`; the calculation in `src/modules/finance/order-profit.ts` |
| **Data** | The setting `order_costs`; `unitCost` and `costing` on every order item; `costs` and `payment.feeAmount` on the order |
| **Permissions** | `finance.read`, `finance.manage` |
| **Admin panel** | Built. To do: the line "of which VAT" under the delivery cost, and the texts that say the delivery cost includes VAT ([prompt](../integration/prompts/admin-panel-order-delivery-cost-vat.md)) |
| **Tests** | `test/order-profit.e2e-spec.ts`, `src/modules/finance/order-profit.spec.ts` |

## The rules

1. **Without VAT.** VAT is collected for the tax office. It is neither revenue nor cost and is left out of every figure of the profit. It is shown beside it: `supplierVat` is what the supplier adds to the buying cost at the supplier's own rate, `vat` what the customer pays at the rate of the product, `netVat` the second less the first. The two rates are kept apart and neither is assumed. **The VAT of the supplier is rounded once, for the order**: the VAT of every line is added up unrounded and then rounded to the cent, so that an order whose goods all carry 7 % shows 7 % of what they cost. A line shows its share to a tenth of a cent (three decimals of a euro: `16.4` is 0.164 €). Until 2026-12-10 every line was rounded to the cent first, which lost up to half a cent a line: an order of thirteen lines that cost 36.89 showed 2.55 where 7 % is 2.58. Nothing is stored, so earlier orders show the new figure too.
2. **Margin, not markup.** The price rule makes the fulfilment a share of the buying cost and the profit a share of the price without VAT: 100.00 at 10 % and 40 % is 111.11, then 185.18. `marginPercent` in the breakdown is the margin really made, after discounts. **An order placed before 2026-12-07 was priced by a markup** (percentages on top, with other expenses): it keeps that rule, says `unit.basis: "markup"`, and is worked out exactly as it was then.
3. **A snapshot per order.** When an order is placed, the API copies into it: the buying price of every pack, the price rule of its pack size (fulfilment, margin, and whether the price followed the rule; the pack size's own values where it has any, else those of its product, its category and the shop), the VAT rate of the supplier for it, and the costs of an order from the settings. The profit of an order is worked out from these only. Changing a buying price, a rule, a VAT rate or a cost setting later changes the orders that follow and never an earlier one.
4. **The fee of the payment** is an estimate from the settings (a percentage of what the customer pays, plus an amount) until Stripe reports what it really took. The API asks Stripe when the money is captured, and again with the scheduled jobs for up to 14 days if Stripe had not booked the payment yet. From then on the real fee is used. Stripe keeps its fee when a payment is refunded, so it stays a cost.
5. **Refunds.** Two bills are compared: the order as the customer agreed to it (`ordered`), and as it ended after corrections by the admin, returns and a cancellation (`final`). The difference between the two profits is the refund adjustment.
6. **Costs follow the stock.** A unit that went back on the shelf was not spent: one the admin corrected away as not delivered, one that was returned and put back, and every unit of a cancelled order. A unit that came back and was **not** put back on the shelf is gone: its buying price stays a cost. A unit that was delivered and came back still cost its handling.
7. **Costs of the order itself** (delivery, packaging, other) count for every order that was not cancelled, and for a cancelled one only if it had left already.
8. **Goodwill.** Money given back beyond what the bill called for is a cost, VAT and all.
9. **An order that is not paid yet** shows what is expected, with `state: "not_paid"`.
10. **Delivery fees, not delivery revenue.** Since 2026-12-12 the breakdown states what the customer was charged for the delivery, as it stands in the bill: `deliveryFees`, VAT included (4.99 € is `499`, a free delivery `0`). The earlier field `deliveryRevenue` (the fee without its VAT, `466`) and `revenue.delivery` are **gone**, not renamed. The VAT in the fees is stated beside them (`deliveryFeesVat`) and is the one part of them that is no profit: the revenue and the profit hold the fees without it, as they hold every other amount without VAT (rule 1), so no profit figure changed. What the delivery costs the shop (`deliveryCost`, from the settings) is a figure of its own and does not depend on the fees.
11. **The VAT of the goods and of the delivery, apart.** Since 2026-12-17 the VAT of an order has two parts that share nothing, `vat.goods` and `vat.delivery`, each with the VAT of the customer, the VAT of the supplier and the difference. The VAT in the delivery fees is taken out of the VAT of the bill and stands with the delivery only; what is left is the VAT of the goods, so the two add up to the bill and nothing is counted twice. **The VAT of the delivery service** (the Vorsteuer of the delivery) is the VAT in the delivery cost of the order, taken out of it at the VAT rate the delivery service puts on its invoice (rule 12). That rate is a setting (`deliveryCostVatRate`) and is copied into the order with the delivery cost. **No rate is assumed**: where the order has none on record (no rate was stated when it was placed, and every order from before 2026-12-17) the VAT of the delivery service is `null`, and nothing is taken off for it. It does not depend on what the customer paid: a free delivery has 0 from the customer and still the VAT of the delivery service. `vat.net` is the two differences together, the total owed to the tax office for the order.
12. **The delivery cost includes VAT, and the profit counts it without.** `deliveryCost` is what the delivery service is paid, as it is invoiced: 6.99 € is `699`. Since 2026-12-18 the VAT is **taken out of it**, at the rate kept with the order: 6.99 × 19 ÷ 119 = 1.12 of VAT, and 5.87 without. It is never put on top (on 2026-12-17 the breakdown said 19 % of 6.99, 1.33: that was wrong). The shop gets this VAT back from the tax office, so it is no cost: the breakdown still shows the delivery cost as it is paid (`costs.delivery`, `summary.deliveryCost`: `699`), states the VAT in it beside it (`costs.deliveryVat`, `summary.deliveryCostVat`: `112`), and counts **5.87** against the profit. `costs.total`, `netProfit`, `summary.profitAsOrdered`, `summary.netProfit` and the margin all hold the delivery cost without its VAT. **It is counted once**: taken off the costs in that one place, and stated in the VAT as `vat.delivery.supplier`, the same figure; the revenue and the VAT of the goods are not touched. **Only where a rate is on record.** Stating a rate in the settings is the owner's word that the delivery service invoices with VAT and that the shop may deduct it (a proper invoice in the name of the shop, § 15 UStG); the API cannot check an invoice. An order without a rate has `deliveryVat: null`: nothing is taken out and its whole delivery cost counts, as it always did. A rate of 0 is an invoice without VAT: `deliveryVat` is 0 and the whole cost counts too. Nothing is stored, so the orders placed with a rate on 2026-12-17 show the corrected figures as well.

## API

<!-- docs:routes /v1/admin/finance -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/finance/settings` | Admin: `finance.read` | What one order costs besides its goods |
| PUT | `/v1/admin/finance/settings` | Admin: `finance.manage` | Set what one order costs besides its goods |
| GET | `/v1/admin/finance/orders/{id}/profit` | Admin: `finance.read` | The cost and profit breakdown of an order |

<!-- docs:end -->

## Settings: what one order costs

`GET /v1/admin/finance/settings` (`finance.read`) answers `{ settings }`. `PUT /v1/admin/finance/settings` (`finance.manage`) takes the whole document and answers `{ settings }`.

```json
{
  "deliveryCost": 450,
  "deliveryCostVatRate": 1900,
  "packagingCost": 80,
  "otherCost": 20,
  "paymentFee": { "percent": 1.5, "fixed": 25 }
}
```

| Field | Meaning | Limits |
| --- | --- | --- |
| `deliveryCost` | What the delivery service is paid to deliver one order, as it is invoiced: cents, **VAT included**. For an order placed while delivery is priced by the box ([shipping](shipping/README.md)), this and `packagingCost` are recorded once per box of the order. | whole, 0 to 1,000,000 |
| `deliveryCostVatRate` | The VAT rate of the delivery service, which `deliveryCost` holds, in hundredths of a percent: `1900` is 19 %, `0` an invoice without VAT. The VAT is taken out of the delivery cost at this rate (`699` at `1900` holds `112`) and the profit counts the rest. `null`: not stated; the VAT of the delivery service is then not on record for the orders placed, and their whole delivery cost counts. Take it from the invoice of the delivery service; the API assumes none. | whole, 0 to 10,000, or `null`; may be left out |
| `packagingCost` | Box, filling and tape of one order. Cents without VAT. | whole, 0 to 1,000,000 |
| `otherCost` | Anything else that one order costs. Cents without VAT. | whole, 0 to 1,000,000 |
| `paymentFee.percent` | The estimate of the payment fee: percent of what the customer pays. | 0 to 100, 2 decimals |
| `paymentFee.fixed` | The estimate of the payment fee: cents per payment. | whole, 0 to 10,000 |

Until the admin saves something, the three costs are 0, the VAT rate of the delivery service is `null` and the payment fee is 1.5 % + 0.25 €: Stripe's price in Germany for a standard card from the European Economic Area (stripe.com/de/pricing, November 2026). Premium cards cost 2.8 % + 0.25 €, cards from the United Kingdom 2.5 % + 0.25 €, cards from elsewhere 3.15 % + 0.25 €; PayPal has its own rates. The estimate is only used until the real fee of a payment is known.

A change counts for orders placed from then on. `400 VALIDATION_FAILED` when a field is missing or out of its limits. `deliveryCostVatRate` is the one field that may be left out: the stored rate then stays as it is, so a screen that does not know the field cannot erase it. Send `null` to clear it.

The price rule of Model A (fulfilment, margin, safety buffer) is not here: it is in `GET` / `PUT /v1/admin/supply/settings`, with overrides per category, product and pack size.

## The breakdown of an order

`GET /v1/admin/finance/orders/{id}/profit` (`finance.read`). `{id}` is the id of the order, as in `GET /v1/admin/orders/{id}`. `404 ORDER_NOT_FOUND`.

Amounts are cents. A buying price can have up to four decimals; everything worked out from it is rounded to the cent (an order from before the margin formula keeps its four decimals).

```json
{
  "orderId": "66f1…",
  "orderNumber": "RF-1084",
  "status": "delivered",
  "paymentStatus": "paid",
  "placedAt": "2026-11-11T09:00:00.000Z",
  "currency": "EUR",
  "state": "paid",
  "complete": true,
  "linesWithoutCost": 0,
  "costs": {
    "delivery": 450,
    "packaging": 80,
    "other": 20,
    "paymentFeePercent": 1.5,
    "paymentFeeFixed": 25
  },
  "lines": [
    {
      "productId": "66f3…",
      "variantId": "66f4…",
      "sku": "RF-00001",
      "name": {
        "en": "AliBaba Black Pepper Powder",
        "de": "AliBaba Schwarzer Pfeffer gemahlen"
      },
      "packSize": { "value": 100, "unit": "g" },
      "vatRate": 700,
      "vatPercent": 7,
      "unit": {
        "cost": 138,
        "basis": "margin",
        "rule": {
          "fulfilmentPercent": 10,
          "marginPercent": 40
        },
        "supplierVatRate": 700,
        "supplierVatPercent": 7,
        "priceMode": "auto",
        "calculation": {
          "cost": 138,
          "fulfilment": 15,
          "buyingTotal": 153,
          "supplierVat": 11,
          "supplierPayment": 164,
          "margin": 102,
          "net": 255,
          "vat": 18,
          "price": 273,
          "netVat": 7
        },
        "price": 273,
        "regularPrice": null
      },
      "quantity": {
        "ordered": 2,
        "delivered": 2,
        "returned": 0,
        "restocked": 0,
        "kept": 2
      },
      "ordered": {
        "units": 2,
        "gross": 546,
        "discount": 0,
        "vat": 36,
        "costUnits": 2,
        "handledUnits": 2,
        "netRevenue": 510,
        "buyingCost": 276,
        "fulfilmentCost": 30,
        "buyingTotal": 306,
        "supplierVat": 21.4,
        "supplierPayment": 327.4,
        "profit": 204,
        "marginPercent": 40,
        "netVat": 14.6
      },
      "final": { "…the same fields, for the units that were kept…": "" }
    }
  ],
  "ordered": {
    "revenue": {
      "products": 760,
      "deliveryFees": 499,
      "deliveryFeesVat": 49,
      "vatRounding": 0,
      "total": 1210
    },
    "costs": {
      "buying": 410.75,
      "fulfilment": 45.25,
      "delivery": 450,
      "deliveryVat": 72,
      "packaging": 80,
      "paymentFee": 45,
      "other": 20,
      "goodwill": 0,
      "total": 979
    },
    "goods": {
      "buyingTotal": 456,
      "supplierPayment": 506,
      "grossProfit": 304,
      "marginPercent": 40
    },
    "vat": {
      "customer": 133,
      "supplier": 122,
      "net": 11,
      "goods": { "customer": 84, "supplier": 50, "net": 34 },
      "delivery": {
        "customer": 49,
        "supplier": 72,
        "net": -23,
        "supplierVatRate": 1900,
        "supplierVatPercent": 19
      }
    },
    "netProfit": 231,
    "marginPercent": 19.09
  },
  "final": {
    "…the same fields, after corrections, returns and a cancellation…": ""
  },
  "summary": {
    "productRevenue": 760,
    "buyingCosts": 410.75,
    "fulfilmentCosts": 45.25,
    "deliveryFees": 499,
    "deliveryFeesVat": 49,
    "deliveryCost": 450,
    "deliveryCostVat": 72,
    "packagingCost": 80,
    "paymentFee": 45,
    "otherCosts": 20,
    "profitAsOrdered": 231,
    "refundAdjustment": 0,
    "netProfit": 231,
    "marginPercent": 19.09
  },
  "refunds": { "revenue": 0, "costsRecovered": 0, "goodwill": 0, "profit": 0 },
  "paymentFee": {
    "amount": 45,
    "source": "actual",
    "estimate": 45.145,
    "actual": 45,
    "percent": 1.5,
    "fixed": 25,
    "reportedAt": "2026-11-11T09:01:10.000Z"
  },
  "customer": {
    "agreed": 1343,
    "paid": 1343,
    "refunded": 0,
    "kept": 1343,
    "bill": 1343,
    "vat": 133,
    "pendingRefund": 0
  }
}
```

The example is two packs of pepper (bought for 1.38, sold for 2.73 at 7 %) and one hair oil (bought for 1.3475, sold for 2.98 at 19 %), with 4.99 for delivery: `deliveryFees` is 499, and 0.49 of it is VAT (a part of the fees falls under each of the two rates: 3.23 at 7 % and 1.76 at 19 %, as the goods are 5.46 and 2.98). The VAT of the supplier is 0.2142 on the pepper (the line shows `21.4`) and 0.285 on the oil (`28.5`): 0.4992 together, `50` for the order.

The VAT in two parts: the bill holds 1.33 of VAT, of which 0.49 is in the delivery fees, so the goods carry 0.84. Less the 0.50 of their supplier, the goods leave 0.34 to pay. The delivery service is paid 4.50, and the order was placed while the settings stated 19 % for it: the 4.50 hold 4.50 × 19 ÷ 119 = 0.7185 of VAT, `72`, and are 3.78 without. The delivery leaves 0.49 − 0.72 = −0.23, and the order 0.34 − 0.23 = **0.11** to pay.

The profit: the costs add up to 10.51 as they are paid; the 0.72 of VAT in the delivery cost come back from the tax office, so `costs.total` is 9.79 and the profit 12.10 − 9.79 = **2.31**. Had no rate been stated, `costs.deliveryVat` and `delivery.supplier` would be `null`, `costs.total` 1051, the profit 159, `delivery.net` 49 and `net` 83.

### The whole answer

| Field | Meaning |
| --- | --- |
| `state` | `paid`; `not_paid` (the figures are what is expected); `cancelled`. |
| `complete` | False when a line has no buying price. The profit is then too high by that cost; `linesWithoutCost` says how many lines. |
| `costs` | The costs of an order as they were when it was placed. `null` on orders from before they were kept: such orders count 0 for them. |
| `lines` | Every pack size of the order. See below. |
| `ordered`, `final` | The order as agreed, and as it ended. The same fields in both. |
| `summary` | The table for the screen: the rows as ordered, then `refundAdjustment`, then `netProfit` and `marginPercent`. `profitAsOrdered + refundAdjustment = netProfit`. Two rows are stated VAT included, each with the VAT in it beside it: `deliveryFees` with `deliveryFeesVat`, and `deliveryCost` with `deliveryCostVat` (`null` where the order has no VAT rate of the delivery service on record). The profit holds both without their VAT. |
| `refunds` | How the refunds changed the result: `revenue` that went back (0 or negative), `costsRecovered` (0 or positive), `goodwill`, and `profit`, their sum. |
| `paymentFee` | `amount` is the fee the figures use. `source`: `actual` once Stripe reported it, `estimate` until then, `none` without a payment. |
| `customer` | What the customer agreed to, paid and got back, **VAT included**. `bill` is the final bill, `vat` the VAT in it, `pendingRefund` what is credited or cancelled and not paid back yet. |

### A line

| Field | Meaning |
| --- | --- |
| `unit.cost` | The buying price of one pack when it was ordered. `null`: not known. |
| `unit.basis` | `margin`: priced by the margin formula. `markup`: an order from before 2026-12-07, priced by percentages on top. `null` without a recorded rule. |
| `unit.rule` | The price rule of the pack size when it was ordered: `{ fulfilmentPercent, marginPercent }`, or for `markup` `{ fulfilmentPercent, extraPercent, extraAmount, markupPercent }`. |
| `unit.supplierVatRate`, `unit.supplierVatPercent` | The VAT rate of the supplier for this pack when it was ordered. Where none was recorded (older orders, pack sizes without a line of the supplier), the rate of the product. |
| `unit.priceMode` | `auto`: the price followed the rule. `manual`: the admin set it. |
| `unit.calculation` | Model A, step by step: `cost`, `fulfilment`, `buyingTotal` (what the pack costs without VAT), `supplierVat`, `supplierPayment`, `margin`, `net` (price before VAT), `vat`, `price` (what the rule gives), `netVat`. `null` without a buying price. |
| `unit.price` | What the customer was charged for one pack, VAT included. It differs from `calculation.price` when the price was set by hand or reduced; `regularPrice` is the crossed-out one. |
| `quantity` | `ordered`, `delivered` (after corrections), `returned`, `restocked` (of the returned, those put back on the shelf), `kept`. |
| `ordered`, `final` | The line as agreed and as it ended, for all its units. See the next table. The costs, the profit and the VAT of the supplier are `null` without a buying price. |

### The figures of a line (`ordered`, `final`)

| Field | The owner's row | Calculation |
| --- | --- | --- |
| `units` | Quantity | The units of the line; in `final` those that were kept. |
| `discount` | Discount | What a discount code took off this line, VAT included. |
| `buyingCost` | Buying price | Buying price of one pack times `costUnits`, the units that are not back on the shelf. |
| `fulfilmentCost` | Fulfilment cost | The fulfilment of one pack (buying cost less buying price) times `handledUnits`, the units that were packed. |
| `buyingTotal` | Total buying cost excl. VAT | `buyingCost` + `fulfilmentCost`. |
| `supplierVat` | Supplier VAT (Vorsteuer) | `buyingTotal` at the VAT rate of the supplier, rounded to a tenth of a cent: one decimal, three of a euro. |
| `supplierPayment` | Total supplier payment | `buyingTotal` + `supplierVat`. |
| `netRevenue` | Selling price excl. VAT | What the customer paid for the line without VAT, after discounts. |
| `vat` | Customer VAT (Umsatzsteuer) | The VAT in what the customer paid, at the rate of the product. |
| `gross` | Final price incl. VAT | What the customer paid for the line. |
| `profit` | Gross profit | `netRevenue` less `buyingTotal`. |
| `marginPercent` | Actual margin % | `profit` in percent of `netRevenue`. `null` without revenue. |
| `netVat` | Net VAT (Zahllast) | `vat` less `supplierVat`, so to a tenth of a cent too. |

Other expenses are not part of the calculation any more. On an order from before 2026-12-07 that had some, they are counted inside `fulfilmentCost`.

### An order as a whole (`ordered`, `final`)

| Field | Calculation |
| --- | --- |
| `revenue.products` | The sum of `netRevenue` of the lines: selling prices before VAT, after discounts. |
| `revenue.deliveryFees` | **The delivery fees the customer is charged, as they stand in the bill: VAT included.** 499 for a delivery of 4.99 €, 699 for 6.99 €, 0 for a free delivery (also one made free by a code or by the box rules). In `final`: 0 for a cancelled order. |
| `revenue.deliveryFeesVat` | The VAT in the delivery fees. It is collected for the tax office and is no revenue: `total` holds the fees without it. The fees are shared among the VAT rates of the goods, so this is the VAT of each share. |
| `revenue.vatRounding` | The invoice rounds VAT per VAT rate, the lines per line: the cent or two between them. Usually 0. |
| `revenue.total` | The net total of the invoice (or of the final bill): `products + deliveryFees − deliveryFeesVat + vatRounding`. |
| `costs.buying` | Buying price times the units that are not back on the shelf. |
| `costs.fulfilment` | The fulfilment of each pack, times the units that were packed. |
| `costs.delivery` | **What the delivery service is paid for the order, VAT included**, from the settings as they were when the order was placed: 699 for 6.99 €. 0 in `final` for an order cancelled before it left. |
| `costs.deliveryVat` | **The VAT in the delivery cost**: `costs.delivery × rate ÷ (100 % + rate)`, rounded to the cent (699 at 19 % is 112). It comes back from the tax office and is no cost. `null`: the order has no rate of the delivery service on record, and nothing is taken out. 0 for a rate of 0. The same figure as `vat.delivery.supplier`. |
| `costs.packaging`, `costs.other` | From the settings as they were when the order was placed. |
| `costs.paymentFee` | The real fee, or the estimate until it is known. |
| `costs.goodwill` | Money given back beyond the bill. Only in `final`. |
| `costs.total` | `buying + fulfilment + delivery − deliveryVat + packaging + paymentFee + other + goodwill`: every cost, the delivery cost without its VAT (where `deliveryVat` is `null`, nothing is taken off). |
| `goods.buyingTotal`, `goods.supplierPayment` | What the goods cost without VAT (the sum of the lines), and what the supplier is paid for them: `goods.buyingTotal` + `vat.goods.supplier`. |
| `goods.grossProfit`, `goods.marginPercent` | `revenue.products` less `goods.buyingTotal`, and that in percent of `revenue.products`: what the goods earn before the costs of the order itself. |
| `vat.goods.customer` | **Goods, Umsatzsteuer.** The VAT of the bill without the VAT in the delivery fees: `vat.customer − vat.delivery.customer`. |
| `vat.goods.supplier` | **Goods, Vorsteuer.** The VAT of the supplier of every line, added up unrounded and then rounded to the cent: whole cents. It can differ from the sum of the `supplierVat` shown on the lines by less than a cent. |
| `vat.goods.net` | **Net VAT of the goods (Zahllast).** `vat.goods.customer` less `vat.goods.supplier`. |
| `vat.delivery.customer` | **Delivery, Umsatzsteuer.** The VAT in the delivery fees, the same figure as `revenue.deliveryFeesVat`. 0 for a free delivery. |
| `vat.delivery.supplier` | **Delivery, Vorsteuer.** The VAT in `costs.delivery`, taken out of it at `vat.delivery.supplierVatRate` and rounded to the cent: the same figure as `costs.deliveryVat`. `null`: the order has no rate of the delivery service on record; nothing is assumed. 0 when the rate on record is 0, or when the order has no delivery cost (cancelled before it left). |
| `vat.delivery.net` | **Net VAT of the delivery (Zahllast).** `vat.delivery.customer` less `vat.delivery.supplier`; where that is `null`, nothing is taken off. Negative when the delivery service charged more VAT than the customer paid for the delivery, as with a free delivery. |
| `vat.delivery.supplierVatRate`, `supplierVatPercent` | The VAT rate of the delivery service kept with the order (`1900` and `19`), or `null`. |
| `vat.customer` | The VAT of the whole bill, delivery fees included: `vat.goods.customer + vat.delivery.customer` (the same figure as `customer.vat` for the final bill). 0 for a cancelled order. |
| `vat.supplier` | The Vorsteuer on record for the order: `vat.goods.supplier`, and `vat.delivery.supplier` where it is not `null`. Until 2026-12-17 this was the VAT of the goods alone; for an order without a rate of the delivery service it still is. The VAT in what packaging and the payment cost the shop is not on record and not in it. |
| `vat.net` | **Total net VAT (Zahllast).** `vat.goods.net + vat.delivery.net`, which is `vat.customer` less `vat.supplier`. |
| `netProfit` | `revenue.total` less `costs.total`. |
| `marginPercent` | `netProfit` in percent of `revenue.total`. `null` without revenue. |

## What happens when

| Event | Revenue | Buying cost of the units | Other costs |
| --- | --- | --- | --- |
| The admin corrects a quantity down (missing, damaged, …) | falls by the units | not spent | handling of those units not counted |
| A return is completed and the goods are put back on the shelf | falls by the units | not spent | handling stays; delivery, packaging, fee stay |
| A return is completed and the goods are **not** put back | falls by the units | stays a cost | handling stays; delivery, packaging, fee stay |
| Everything is returned | falls to 0, delivery fee too | as above, per unit | delivery, packaging, other and the fee stay |
| A paid order is cancelled before it left | 0 | not spent | only the fee of the payment stays |
| A paid order is cancelled after it left | 0 | not spent | handling, delivery, packaging, other and the fee stay |
| The admin refunds more than the bill calls for | unchanged | unchanged | the difference is `goodwill` |

A correction of a quantity puts the units back on the shelf whatever its reason, also when the reason is "damaged". The profit follows the stock, so such a unit counts as not spent. If damaged goods are thrown away, take them off the stock by hand; the order's profit will not show that loss.

## Where the figures are kept

- On every order item: `unitCost` (the buying price) and `costing` (`fulfilmentPercent`, `marginPercent`, `supplierVatRate`, `priceMode`). An order from before 2026-12-07 has `fulfilmentPercent`, `extraPercent`, `extraAmount`, `markupPercent`, `priceMode` there instead; nothing rewrites it.
- On the order: `costs` (`delivery`, which is VAT included, `packaging`, `other`, `paymentFeePercent`, `paymentFeeFixed`, and `deliveryVatRate` where the settings stated a VAT rate of the delivery service; absent otherwise and on every order from before 2026-12-17), and `payment.feeAmount` with `payment.feeAt` once Stripe reported the fee.
- In the settings: the key `order_costs`.

None of these fields is part of any answer about an order, neither to the customer nor to the admin: only the breakdown above shows them.

## Permissions

`finance.read` (the settings and the breakdown) and `finance.manage` (changing the settings). The role that holds everything holds them already; other roles get them in the roles screen. `GET /v1/admin/roles/permissions` lists them.

## Admin panel

1. **Settings → Order costs** (`finance.read` to see, `finance.manage` to save). Four inputs: delivery cost per order (**what the delivery service is paid, VAT included**), packaging cost per order, other costs per order (euros with two decimals, sent as whole cents), and the estimated payment fee (percent with up to two decimals, and an amount in euros sent as cents). Next to the delivery cost, **"VAT rate of the delivery service (%)"**: an input that may stay empty (`deliveryCostVatRate`: empty is `null`, 19 is sent as `1900`, 0 as `0`), with the hint "The VAT rate included in the delivery cost, as on the invoice of your delivery service. Leave empty if you do not know it: no VAT is then taken out." Say under the form: "Counts for orders placed from now on. Earlier orders keep the costs they were placed with." and "The payment fee is an estimate; the real fee of each payment replaces it once Stripe reports it." A line with the example helps: "An order of 50.00 € would cost 0.75 € + 0.25 € = 1.00 € in fees."
2. **Order page → "Cost & profit"**, a section shown only with `finance.read`, loaded from the breakdown when the order page opens and again after any correction, return, cancellation or refund.
   - **A table of the products**, one row per line: name and pack size, quantity (`quantity.ordered`; when `kept` differs, "2 ordered, 1 kept"), discount, then the figures of the line in the owner's order: buying price, fulfilment cost, total buying cost excl. VAT, supplier VAT (Vorsteuer), total supplier payment, selling price excl. VAT, customer VAT (Umsatzsteuer), final price incl. VAT, gross profit, actual margin %, net VAT (Zahllast). Show the `final` figures; when `ordered` differs from `final`, show the ordered value crossed out next to it. Supplier VAT, total supplier payment and net VAT of a line carry a tenth of a cent: show them with three decimals (`16.4` is 0.164 €), every other amount with two.
   - **A row opens to the calculation of one pack** (`unit.calculation`): buying price, fulfilment with its percentage, buying cost, VAT of the supplier with its rate, paid to the supplier, margin with its percentage, selling price before VAT, VAT with its percentage, final customer price. For `unit.basis: "markup"` (an order from before the margin formula) label the percentages "fulfilment (on top)" and "markup" and show them as they are. When `unit.price` differs from `calculation.price`, add "charged: 1.99 € (price set by hand)" or "(reduced)".
   - **The summary of the order** from `summary`, in this order: total product revenue; total buying costs; total fulfilment costs; **delivery fees** (`deliveryFees`: what the customer was charged for the delivery, VAT included; 0.00 € for a free delivery; with a small line under it "of which VAT 0.33 €" from `deliveryFeesVat` when that is above 0); **delivery cost** (`deliveryCost`: what the delivery service is paid, VAT included, shown as a negative amount; with the same small line under it, "of which VAT 1.12 €", from `deliveryCostVat` when that is a number above 0, and no line for `null` or 0; the line is text on the left only, with no amount of its own in the amount column and no second row); packaging cost; payment fee with a badge "actual" or "estimate" from `paymentFee.source`; other operational costs; profit as ordered; refund adjustments; **net profit**; **profit margin**. Costs are shown as negative amounts, the net profit in green or red. The rows do not add up to the profit by the eye any more where a VAT of the delivery cost is shown: the profit holds the delivery cost without it, and the note of the card says so: "All amounts without VAT, except the delivery fees and the delivery cost. The profit counts both without their VAT."
   - **Goods and VAT** from `final.goods` and `final.vat`: total buying cost, total supplier payment, gross profit of the goods with its margin; then the VAT in three groups. **Goods VAT** from `final.vat.goods`: Customer VAT (Umsatzsteuer), Supplier VAT (Vorsteuer), Net VAT – Goods (Zahllast). **Delivery VAT** from `final.vat.delivery`: Customer VAT (Umsatzsteuer), Supplier VAT (Vorsteuer), Net VAT – Delivery (Zahllast); where `supplier` is `null` the row says "not on record" and no amount, and where a rate is on record it is named beside the row ("19 %"). **Total Net VAT (Zahllast)** from `final.vat.net`. These are whole cents, two decimals; a net figure can be negative (the tax office then owes the shop). Show what the API answers and do not add anything up in the panel.
   - **Refunds**, when `refunds.profit` is not 0: revenue given back, costs recovered, goodwill.
   - **What the customer paid** from `customer`: agreed, paid, refunded, kept, of which VAT, and "still to refund" when `pendingRefund` is above 0.
   - **Notes**: `complete: false` → "The buying price of N product(s) is not known: the profit shown is too high."; `state: "not_paid"` → "Not paid yet: these figures are what is expected."; `costs: null` → "Placed before order costs were recorded.".
3. **Roles screen**: labels for `finance.read` ("See costs and profit") and `finance.manage` ("Change order costs").

Money is cents: divide by 100 and show two decimals. Never round and add again in the panel: every total comes from the API.

## Code map

<!-- docs:files src/modules/finance -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/finance/admin-finance.controller.ts` | Controller | What the shop earns. |
| `src/modules/finance/finance.module.ts` | Module | Costs and profit. |
| `src/modules/finance/finance.service.ts` | Service | What an order earned. |
| `src/modules/finance/order-profit.spec.ts` | Unit tests | 41 tests |
| `src/modules/finance/order-profit.ts` | Rules and helpers | What an order earned, free of database calls. |
| `src/modules/finance/dto/finance.dto.ts` | Requests | What one order costs the shop besides its goods. |

<!-- docs:end -->
