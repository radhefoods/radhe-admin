# Money, VAT, weights and time

How the panel holds, reads and prints amounts, VAT rates, weights and moments, and where it calculates anything at all. These rules span every feature; the feature documents link here instead of repeating them. The contract is section 0.7 of [`api/admin-api-reference.md`](../api/admin-api-reference.md); the decision is in [`DECISIONS.md`](../../DECISIONS.md) ("Money").

## The units at a glance

| Quantity | In the API and in the code | Typed by an admin | Printed | Helpers |
| -------- | -------------------------- | ----------------- | ------- | ------- |
| Money | whole cents, EUR (`Cents`) | euros: `19.99`, `19,99`, `1.234,56` | `€19.99`, `−€4.99`, `€5,842.60` | `src/lib/format/money.ts` |
| Buying prices and the steps of a price | cents with up to four decimals (`FineCents`) | euros with up to six decimals | two to four decimals of a euro | `src/features/supply/pricing.ts`, `src/features/finance/profit-format.ts` |
| VAT rate | hundredths of a percent: `700` is 7 % (`VatRate`) | percent: `7`, `10,7` | `7 %`, `10.7 %` | `money.ts` |
| Percentages of the price rule and of fees | plain numbers with up to two decimals: `35` is 35 % | percent | `35 %` | `pricing.ts`, `src/features/finance/order-costs.ts` |
| Weight | whole grams (`Grams`) | kilograms with up to three decimals: `5.1`, `5,1` | `5.1 kg`, `2,000 kg` | `src/lib/format/weight.ts` |
| Moments | ISO 8601 in UTC (`IsoDateTime`) | German wall-clock time | German time (Europe/Berlin) | `src/lib/format/dates.ts` |

The types are plain aliases of `number` and `string` (`src/lib/api/types/common.ts`, `supply.ts`, `shipping.ts`): the name says the unit, and the helpers are the only place where a unit is converted.

## Money: whole cents, never a float

`money.ts` reads and prints amounts digit by digit. No amount goes through a floating-point euro value.

| Function | Does |
| -------- | ---- |
| `formatMoney(cents)` | `1999` becomes `€19.99`; a negative amount gets a real minus sign in front; thousands are grouped with commas; a value that is not a safe integer prints as a dash. |
| `centsToInput(cents)` | The value of a euro field: `1999` becomes `19.99`; `null` becomes an empty field. |
| `parseEuros(text)` | What a person typed, as whole cents, or `null` when it is not an amount. |

How `parseEuros` reads:

- Spaces, `€` and a leading `EUR` are ignored.
- Both decimal separators are understood. The last separator is the decimal one when one or two digits follow it.
- A separator followed by **exactly three digits** groups thousands: `1.234` is 1,234 euros, because an amount has two decimals, never three. Any other count of digits after the last separator is refused.
- What stands before the decimal separator may only group thousands correctly (`1.234,56`, `1,234.56`).
- More than 15 digits are refused.

Forms validate with the zod pieces of `src/lib/validation.ts`, which turn the typed text into what the API takes and say what is wrong in the admin's words:

| Piece | Result | Notes |
| ----- | ------ | ----- |
| `zEuros({ min, max })` | whole cents | Default range €0.00 to €100,000.00 (`10_000_000` cents). |
| `zOptionalEuros` | whole cents or `null` | An empty field is `null`. |
| `zInt({ min, max })`, `zOptionalInt` | a whole number, or `null` | |
| `zVatRate` | hundredths of a percent | 0 to 100 percent. |
| `zBerlinDateTime` | ISO with the German offset | From a `datetime-local` field. |

The rule for code is in [`CONTRIBUTING.md`](../../CONTRIBUTING.md) ("Forms"): money is typed in euros and sent as integer cents, never a float in a payload.

## VAT

- A VAT rate is an integer in hundredths of a percent. `parseVatRate` reads a percentage with up to two decimals (`7`, `19`, `10,7`) and refuses anything above 100 %; `rateToInput` and `formatVatRate` print it without needless zeros.
- The API's amounts for customers are VAT included (prices, the delivery fee, totals). The VAT of a bill is given by the API per rate (`totals.vat[]`); the panel prints it and does not derive it.
- Cost and profit figures are without VAT unless a row says otherwise; see [`pricing-and-profit.md`](pricing-and-profit.md).
- The same reader is reused for other percentages from 0 to 100 with two decimals: the estimated payment fee (`parseFeePercent`) and the packaging allowance of the shipping rules. There the result is divided by 100 before it is sent, because those fields are plain percentages.
- `vatInside(gross, rate)` in `money.ts` computes the VAT inside a gross amount as the API does. No screen calls it; only its test does.

## Buying prices and steps of a price

A buying price is the supplier's average and may read `0.662258` euros. `parseCost` takes euros with up to six decimals and returns cents with up to four (66.2258), going through an integer of millionths of a euro so that no digit is lost; `costToInput` prints it back. The steps of a price calculation and of a profit breakdown carry the same precision. They are printed by `formatFine` (two decimals, for tables), `formatExact` (up to four decimals of a euro, for the steps of one pack) and `formatPercent`. What the customer pays is always whole cents.

## Weights: whole grams, kilograms typed

`weight.ts` mirrors `money.ts`.

| Function | Does |
| -------- | ---- |
| `formatWeight(grams)` | `41050` becomes `41.05 kg`, `500` becomes `0.5 kg`; a dash for `null` or a value that cannot be a weight. |
| `gramsToInput(grams)` | The value of a kilogram field: `5100` becomes `5.1`. |
| `parseKilograms(text)` | Whole grams, or `null`. Up to seven digits before and three after the separator; a trailing `kg` is ignored. |

A weight has up to three decimals, so its one separator is always the decimal one: `1.234` is 1.234 kg, never 1,234 kg. This is the opposite of money, on purpose.

## Time: German time

The API speaks UTC; the business thinks in German time. `dates.ts` prints every moment in Europe/Berlin, whatever the device is set to, and reads every typed time as German time.

- **Printing**: `formatDateTime` (`28 Sep 2026, 12:15`), `formatDate`, `formatTime`, `formatDeadline` (with the weekday, for deadlines), `formatShortDateTime` (for lists: "Today, 12:15", else the day, with the year only when it is not this year), `formatDuration` and `formatRelative`. The `DateTime` component (`src/components/domain/values.tsx`) shows the full German time and the distance in a tooltip.
- **Calendar days** (`YYYY-MM-DD`) are printed as written (`formatDay`); `berlinDay` gives the German day of a moment.
- **Reading**: `berlinToDate` turns the value of a `datetime-local` field into the moment it stands for. A time that does not exist (the hour skipped in spring) moves forward by that hour; of a time that exists twice (the hour repeated in autumn) the first one is meant. `berlinToIso` and `toBerlinIso` give ISO with the German offset (`2026-09-26T23:59:00+02:00`), which is what the panel sends; `toLocalInput` fills a field.

## The panel never adds figures up

Totals come from the API. The panel prints `totals`, `finalTotals`, `refundable`, the profit breakdown, the boxes and fees of an order, and the counts of reports as they arrive. The reason is the same everywhere: adding rounded figures gives other totals than the API's, and two sources for one number will disagree one day ([`DECISIONS.md`](../../DECISIONS.md), "Cost & profit of an order", "Fulfilment & Returns", "Box-based shipping").

The panel does calculate in the places below. Each is a **preview**: it is shown before a request so that the admin sees what the request will do, and the API's answer replaces it.

| Where | What is calculated | Code | Why it is only a preview |
| ----- | ------------------ | ---- | ------------------------ |
| Sale of a pack size | "Customers will pay about €x" for a percentage, or "about n % less" for a sale price | `salePreview` in `src/features/catalogue/product-schema.ts` | The API sets the exact sale price of a percentage; the form then shows what the API saved. |
| Price from the price rule | The example on Settings → Pricing & supplier; "Calculated. After saving: about €2.19." under a regular price; the regular price a new pack size in `auto` is sent with | `priceFromCost`, `resolveRule` in `src/features/supply/pricing.ts` | The API calculates every price that counts, and calculates over the price sent for a new pack size. The panel's rule and category list may be older than the server's. |
| Payment fee example | "An order of €50.00 would cost €0.75 + €0.25 = €1.00 in payment fees." | `feeExample` in `src/features/finance/order-costs.ts` | An illustration of the two inputs for a made-up order; no order is involved. |
| Credit before a correction, a completed return or a refunded problem report | What the units are worth that will be credited, less their part of a discount code and of redeemed coins | `keptLineTotal`, `creditForUnits` in `src/features/orders/bill.ts` | The confirmation must restate the amount the credit note will carry. It repeats the API's arithmetic; the credit note and the new totals are the API's. |
| Shipping rules in words | What a box holds (maximum weight less the empty box); the threshold for two and three boxes | `boxCapacity`, `thresholdText` in `src/features/shipping/rules.ts` | Helper texts of the form. Fees and boxes are asked of `POST /shipping/preview`. |
| Flat delivery fee in words | "Below €50.00 delivery costs €4.99." | `tierSentences` in `src/features/settings/delivery-fee.ts` | A reading of the tiers as typed; no fee of an order is computed. |

Two smaller cases are display only:

- A credit note is shown with a minus (`-total`) in lists.
- The row "Cost after fulfilment" in the calculation of one pack on an order is `cost + fulfilment + extra` from the unrounded steps of the API, because the API does not name that row ([`../features/order-costs-and-profit.md`](../features/order-costs-and-profit.md)).

## Tests

`src/lib/format/money.test.ts`, `weight.test.ts` and `dates.test.ts` hold the reading and printing rules as examples; they are the quickest way to see what a helper accepts.
