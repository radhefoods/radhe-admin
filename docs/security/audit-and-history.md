# Audit and history

What the panel can show about who did what and when. Every history is recorded by the API; the panel reads and displays it and writes none of its own.

**There is no general audit log of admin actions in the panel.** The API reference documents no endpoint for one, and the code has no page for one. What exists are the histories of single records below. A request for "who changed this setting" cannot be answered from the panel today.

## Histories the panel shows

| History                                  | Where in the panel                                        | Feature document |
| ---------------------------------------- | --------------------------------------------------------- | ---------------- |
| Status history of an order               | The order page, "History" (`Timeline`)                    | [orders](../features/orders.md) |
| Status history of a return               | The return page                                           | [returns](../features/returns.md) |
| Status history of a problem report       | The report page                                           | [problem reports](../features/problem-reports.md) |
| Status history of a refund               | The refund page                                           | [payments, refunds, invoices](../features/payments-refunds-invoices.md) |
| Delivery attempts of a message           | The message page                                          | [notifications](../features/notifications.md) |
| Stock movements of a pack size           | The product page, stock panel                             | [products](../features/products.md) |
| Price history of a pack size             | The product page                                          | [products](../features/products.md) |
| Wholesale stock ledger                   | The wholesale product page                                | [wholesale catalogue](../features/wholesale-catalogue.md) |
| Fulfilment adjustments                   | `/fulfilment`, per pack size and as a whole               | [fulfilment tracker](../features/fulfilment-tracker.md) |
| Coin ledger                              | `/rewards` and the account page                           | [rewards](../features/rewards.md) |
| Uses of a discount code                  | The page of a code                                        | [discount codes](../features/discount-codes.md) |
| Versions of a legal text                 | `/settings/legal`                                         | [legal texts](../features/legal-texts.md) |
| Emails of a quotation                    | The quotation page                                        | [quotations](../features/quotations.md) |
| Invoices and credit notes                | `/payments/invoices`                                      | [payments, refunds, invoices](../features/payments-refunds-invoices.md) |
| Consent of the customer on an order      | The order page                                            | [orders](../features/orders.md) |

The exact fields of each entry are in the feature documents and in `src/lib/api/types/`.

## Reasons asked from the admin

Some actions ask for a reason or a note that the API stores with the record. The shared field `src/components/form/reason-field.tsx` is used when blocking a customer, adjusting the fulfilment figures, deciding a problem report, cancelling a message, rejecting a review and adjusting coins; other dialogs (a cancellation, a correction, a stock change) have their own note fields. Each feature document says whether its reason is required.

## Names next to ids

The API answers the name of the admin beside the id wherever a record names who acted (section 0.9 of the [API reference](../api/admin-api-reference.md)); the panel shows it with `AdminName` (`src/components/domain/values.tsx`). A closed customer account is shown as "Deleted account" with nothing personal.
