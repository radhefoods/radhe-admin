# Endpoints the panel calls

Every call the panel makes to the admin API, by the function that makes it. The table is taken from `src/lib/api/endpoints/*.ts`; when a function is added there, add its line here. For what a call takes and answers, see [`admin-api-reference.md`](admin-api-reference.md); for how calls are made, cached and how their errors are shown, see [the API integration guide](README.md).

Reading the table: `api.orders.list` in the code is the row `list` under `api.orders`. `:id` stands for an id put into the path. "(multipart)" is an upload sent as `multipart/form-data` with progress; "(raw answer)" is a file (a PDF) fetched with the session and shown in the panel.

The panel calls nothing else: no third-party service, no analytics, no fonts from another host (see [security headers](../security/headers-and-csp.md)).

### `api.referrals` (`src/lib/api/endpoints/accounts.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/referrals` |
| `count` | GET | `/v1/admin/referrals/count` |

### `api.reviews` (`src/lib/api/endpoints/accounts.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/reviews` |
| `count` | GET | `/v1/admin/reviews/count` |
| `get` | GET | `/v1/admin/reviews/:id` |
| `approve` | POST | `/v1/admin/reviews/:id/approve` |
| `reject` | POST | `/v1/admin/reviews/:id/reject` |
| `reply` | POST | `/v1/admin/reviews/:id/reply` |
| `removeReply` | DELETE | `/v1/admin/reviews/:id/reply` |
| `remove` | DELETE | `/v1/admin/reviews/:id` |

### `api.issues` (`src/lib/api/endpoints/accounts.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/issues` |
| `count` | GET | `/v1/admin/issues/count` |
| `get` | GET | `/v1/admin/issues/:id` |
| `review` | POST | `/v1/admin/issues/:id/review` |
| `resolve` | POST | `/v1/admin/issues/:id/resolve` |
| `reject` | POST | `/v1/admin/issues/:id/reject` |

### `api.analytics` (`src/lib/api/endpoints/analytics.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `summary` | GET | `/v1/admin/analytics/summary` |
| `sales` | GET | `/v1/admin/analytics/sales` |
| `products` | GET | `/v1/admin/analytics/products` |
| `customers` | GET | `/v1/admin/analytics/customers` |
| `payments` | GET | `/v1/admin/analytics/payments` |
| `inventory` | GET | `/v1/admin/analytics/inventory` |

### `api.auth` (`src/lib/api/endpoints/auth.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `login` | POST | `/v1/admin/auth/login` |
| `mfaSetup` | POST | `/v1/admin/auth/mfa/setup` |
| `mfaVerify` | POST | `/v1/admin/auth/mfa/verify` |
| `me` | GET | `/v1/admin/auth/me` |
| `logout` | POST | `/v1/admin/auth/logout` |
| `logoutAll` | POST | `/v1/admin/auth/logout-all` |
| `changePassword` | POST | `/v1/admin/auth/change-password` |

### `api.adminUsers` (`src/lib/api/endpoints/auth.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/admin-users` |
| `get` | GET | `/v1/admin/admin-users/:id` |
| `create` | POST | `/v1/admin/admin-users` |
| `update` | PATCH | `/v1/admin/admin-users/:id` |
| `resetPassword` | POST | `/v1/admin/admin-users/:id/reset-password` |
| `resetMfa` | POST | `/v1/admin/admin-users/:id/reset-mfa` |

### `api.roles` (`src/lib/api/endpoints/auth.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/roles` |
| `permissions` | GET | `/v1/admin/roles/permissions` |
| `create` | POST | `/v1/admin/roles` |
| `update` | PATCH | `/v1/admin/roles/:id` |
| `remove` | DELETE | `/v1/admin/roles/:id` |

### `api.banners` (`src/lib/api/endpoints/banners.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/banners` |
| `get` | GET | `/v1/admin/banners/:id` |
| `create` | POST | `/v1/admin/banners (multipart)` |
| `update` | PATCH | `/v1/admin/banners/:id` |
| `putImage` | PUT | `/v1/admin/banners/:id/image (multipart)` |
| `reorder` | PUT | `/v1/admin/banners/order` |
| `remove` | DELETE | `/v1/admin/banners/:id` |

### `api.blogPosts` (`src/lib/api/endpoints/blog.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/blog-posts` |
| `tags` | GET | `/v1/admin/blog-posts/tags` |
| `get` | GET | `/v1/admin/blog-posts/:id` |
| `create` | POST | `/v1/admin/blog-posts` |
| `update` | PATCH | `/v1/admin/blog-posts/:id` |
| `publish` | POST | `/v1/admin/blog-posts/:id/publish` |
| `unpublish` | POST | `/v1/admin/blog-posts/:id/unpublish` |
| `remove` | DELETE | `/v1/admin/blog-posts/:id` |
| `putFeaturedImage` | PUT | `/v1/admin/blog-posts/:id/featured-image (multipart)` |
| `patchFeaturedImage` | PATCH | `/v1/admin/blog-posts/:id/featured-image` |
| `removeFeaturedImage` | DELETE | `/v1/admin/blog-posts/:id/featured-image` |
| `uploadImages` | POST | `/v1/admin/blog-posts/:id/images (multipart)` |
| `removeImage` | DELETE | `/v1/admin/blog-posts/:id/images/:imageId` |

### `api.blogCategories` (`src/lib/api/endpoints/blog.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/blog-categories` |
| `get` | GET | `/v1/admin/blog-categories/:id` |
| `create` | POST | `/v1/admin/blog-categories` |
| `update` | PATCH | `/v1/admin/blog-categories/:id` |
| `reorder` | PUT | `/v1/admin/blog-categories/order` |
| `remove` | DELETE | `/v1/admin/blog-categories/:id` |

### `api.categories` (`src/lib/api/endpoints/catalog.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/categories` |
| `get` | GET | `/v1/admin/categories/:id` |
| `create` | POST | `/v1/admin/categories` |
| `update` | PATCH | `/v1/admin/categories/:id` |
| `reorder` | PUT | `/v1/admin/categories/order` |
| `remove` | DELETE | `/v1/admin/categories/:id` |
| `products` | GET | `/v1/admin/categories/:id/products` |
| `reorderProducts` | PUT | `/v1/admin/categories/:id/products/order` |
| `putImage` | PUT | `/v1/admin/categories/:id/image (multipart)` |
| `patchImage` | PATCH | `/v1/admin/categories/:id/image` |
| `removeImage` | DELETE | `/v1/admin/categories/:id/image` |

### `api.products` (`src/lib/api/endpoints/catalog.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/products` |
| `get` | GET | `/v1/admin/products/:id` |
| `create` | POST | `/v1/admin/products` |
| `update` | PATCH | `/v1/admin/products/:id` |
| `remove` | DELETE | `/v1/admin/products/:id` |
| `addVariant` | POST | `/v1/admin/products/:id/variants` |
| `updateVariant` | PATCH | `/v1/admin/products/:id/variants/:variantId` |
| `removeVariant` | DELETE | `/v1/admin/products/:id/variants/:variantId` |
| `priceHistory` | GET | `/v1/admin/products/:id/variants/:variantId/price-history` |
| `changeStock` | POST | `/v1/admin/products/:id/variants/:variantId/stock` |
| `stockMovements` | GET | `/v1/admin/products/:id/variants/:variantId/stock/movements` |
| `uploadImages` | POST | `/v1/admin/products/:id/variants/:variantId/images (multipart)` |
| `copyImages` | POST | `/v1/admin/products/:id/variants/:variantId/images/copy` |
| `reorderImages` | PUT | `/v1/admin/products/:id/variants/:variantId/images/order` |
| `replaceImage` | PUT | `/v1/admin/products/:id/variants/:variantId/images/:imageId (multipart)` |
| `patchImage` | PATCH | `/v1/admin/products/:id/variants/:variantId/images/:imageId` |
| `removeImage` | DELETE | `/v1/admin/products/:id/variants/:variantId/images/:imageId` |

### `api.catalogSheets` (`src/lib/api/endpoints/catalog.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `preview` | POST | `/v1/admin/catalog/import/preview` |
| `run` | POST | `/v1/admin/catalog/import` |
| `export` | GET | `/v1/admin/catalog/export` |

### `api.notifications` (`src/lib/api/endpoints/communication.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/notifications` |
| `count` | GET | `/v1/admin/notifications/count` |
| `summary` | GET | `/v1/admin/notifications/summary` |
| `get` | GET | `/v1/admin/notifications/:id` |
| `retry` | POST | `/v1/admin/notifications/:id/retry` |
| `cancel` | POST | `/v1/admin/notifications/:id/cancel` |
| `run` | POST | `/v1/admin/notifications/run` |

### `api.announcements` (`src/lib/api/endpoints/communication.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/announcements` |
| `get` | GET | `/v1/admin/announcements/:id` |
| `preview` | POST | `/v1/admin/announcements/preview` |
| `send` | POST | `/v1/admin/announcements` |
| `cancel` | POST | `/v1/admin/announcements/:id/cancel` |

### `api.discounts` (`src/lib/api/endpoints/discounts.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/discounts` |
| `get` | GET | `/v1/admin/discounts/:id` |
| `create` | POST | `/v1/admin/discounts` |
| `update` | PATCH | `/v1/admin/discounts/:id` |
| `remove` | DELETE | `/v1/admin/discounts/:id` |
| `uses` | GET | `/v1/admin/discounts/:id/uses` |

### `api.emailTesting` (`src/lib/api/endpoints/email-testing.ts`)

Temporary (section 37): removed once the design of the emails is chosen. See [shop settings](../features/shop-settings.md), "Email testing (temporary)".

| Function | Method | Path |
| --- | --- | --- |
| `options` | GET | `/v1/admin/email-testing/options` |
| `preview` | POST | `/v1/admin/email-testing/preview` |
| `send` | POST | `/v1/admin/email-testing/send` |

### `api.faqGroups` (`src/lib/api/endpoints/faq.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/faq-groups` |
| `get` | GET | `/v1/admin/faq-groups/:id` |
| `create` | POST | `/v1/admin/faq-groups` |
| `update` | PATCH | `/v1/admin/faq-groups/:id` |
| `reorder` | PUT | `/v1/admin/faq-groups/order` |
| `remove` | DELETE | `/v1/admin/faq-groups/:id` |

### `api.faqs` (`src/lib/api/endpoints/faq.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/faqs` |
| `get` | GET | `/v1/admin/faqs/:id` |
| `create` | POST | `/v1/admin/faqs` |
| `update` | PATCH | `/v1/admin/faqs/:id` |
| `reorder` | PUT | `/v1/admin/faqs/order` |
| `remove` | DELETE | `/v1/admin/faqs/:id` |

### `api.finance` (`src/lib/api/endpoints/finance.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `getSettings` | GET | `/v1/admin/finance/settings` |
| `putSettings` | PUT | `/v1/admin/finance/settings` |
| `orderProfit` | GET | `/v1/admin/finance/orders/:orderId/profit` |

### `api.fulfilment` (`src/lib/api/endpoints/fulfilment.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `report` | GET | `/v1/admin/fulfilment-tracker` |
| `brands` | GET | `/v1/admin/fulfilment-tracker/brands` |
| `variant` | GET | `/v1/admin/fulfilment-tracker/variants/:variantId` |
| `export` | GET | `/v1/admin/fulfilment-tracker/export` |
| `adjustments` | GET | `/v1/admin/fulfilment-tracker/adjustments` |
| `adjust` | POST | `/v1/admin/fulfilment-tracker/adjustments` |

### `api.homepage` (`src/lib/api/endpoints/homepage.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `overview` | GET | `/v1/admin/homepage` |
| `setStatus` | PUT | `/v1/admin/homepage/status` |
| `preview` | GET | `/v1/admin/homepage/preview` |
| `brands` | GET | `/v1/admin/homepage/brands` |
| `create` | POST | `/v1/admin/homepage/sections` |
| `reorder` | PUT | `/v1/admin/homepage/sections/order` |
| `get` | GET | `/v1/admin/homepage/sections/:id` |
| `update` | PATCH | `/v1/admin/homepage/sections/:id` |
| `setItems` | PUT | `/v1/admin/homepage/sections/:id/items` |
| `remove` | DELETE | `/v1/admin/homepage/sections/:id` |

### `api.orders` (`src/lib/api/endpoints/orders.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/orders` |
| `count` | GET | `/v1/admin/orders/count` |
| `bulkStatus` | POST | `/v1/admin/orders/bulk/status` |
| `bulkDeliveryMethod` | POST | `/v1/admin/orders/bulk/delivery-method` |
| `get` | GET | `/v1/admin/orders/:id` |
| `setStatus` | POST | `/v1/admin/orders/:id/status` |
| `setDelivery` | PATCH | `/v1/admin/orders/:id/delivery` |
| `adjustItem` | PATCH | `/v1/admin/orders/:id/items/:variantId` |
| `cancel` | POST | `/v1/admin/orders/:id/cancel` |
| `packingList` | GET | `/v1/admin/orders/:id/packing-list (raw answer)` |
| `payment` | GET | `/v1/admin/orders/:id/payment` |
| `createRefund` | POST | `/v1/admin/orders/:id/payment/refunds` |

### `api.returns` (`src/lib/api/endpoints/orders.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/returns` |
| `count` | GET | `/v1/admin/returns/count` |
| `get` | GET | `/v1/admin/returns/:id` |
| `approve` | POST | `/v1/admin/returns/:id/approve` |
| `reject` | POST | `/v1/admin/returns/:id/reject` |
| `complete` | POST | `/v1/admin/returns/:id/complete` |

### `api.refunds` (`src/lib/api/endpoints/orders.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/refunds` |
| `count` | GET | `/v1/admin/refunds/count` |
| `get` | GET | `/v1/admin/refunds/:id` |
| `complete` | POST | `/v1/admin/refunds/:id/complete` |
| `cancel` | POST | `/v1/admin/refunds/:id/cancel` |
| `sync` | POST | `/v1/admin/refunds/:id/sync` |

### `api.invoices` (`src/lib/api/endpoints/orders.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/invoices` |
| `get` | GET | `/v1/admin/invoices/:id` |
| `pdf` | GET | `/v1/admin/invoices/:id/pdf (raw answer)` |

### `api.attention` (`src/lib/api/endpoints/orders.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `get` | GET | `/v1/admin/attention` |

### `api.quotations` (`src/lib/api/endpoints/quotations.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/quotations` |
| `get` | GET | `/v1/admin/quotations/:id` |
| `pdf` | GET | `/v1/admin/quotations/:id/pdf (raw answer)` |
| `update` | PATCH | `/v1/admin/quotations/:id` |
| `send` | POST | `/v1/admin/quotations/:id/send` |
| `resend` | POST | `/v1/admin/quotations/:id/resend` |
| `accept` | POST | `/v1/admin/quotations/:id/accept` |
| `decline` | POST | `/v1/admin/quotations/:id/decline` |
| `cancel` | POST | `/v1/admin/quotations/:id/cancel` |

### `api.rewards` (`src/lib/api/endpoints/rewards.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `getSettings` | GET | `/v1/admin/rewards/settings` |
| `putSettings` | PUT | `/v1/admin/rewards/settings` |
| `summary` | GET | `/v1/admin/rewards/summary` |
| `accounts` | GET | `/v1/admin/rewards/accounts` |
| `account` | GET | `/v1/admin/rewards/accounts/:customerId` |
| `adjust` | POST | `/v1/admin/rewards/accounts/:customerId/adjust` |
| `transactions` | GET | `/v1/admin/rewards/transactions` |
| `transactionCount` | GET | `/v1/admin/rewards/transactions/count` |

### `api.shipping` (`src/lib/api/endpoints/shipping.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `preview` | POST | `/v1/admin/shipping/preview` |

### `api.customers` (`src/lib/api/endpoints/shop.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/customers` |
| `count` | GET | `/v1/admin/customers/count` |
| `get` | GET | `/v1/admin/customers/:id` |
| `setStatus` | PATCH | `/v1/admin/customers/:id/status` |

### `api.settings` (`src/lib/api/endpoints/shop.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `get` | GET | `/v1/admin/settings` |
| `putDeliveryFee` | PUT | `/v1/admin/settings/delivery-fee` |
| `putShipping` | PUT | `/v1/admin/settings/shipping` |
| `putOrderPolicy` | PUT | `/v1/admin/settings/order-policy` |
| `putDelivery` | PUT | `/v1/admin/settings/delivery` |
| `putReturnPolicy` | PUT | `/v1/admin/settings/return-policy` |
| `putCompany` | PUT | `/v1/admin/settings/company` |
| `putFooter` | PUT | `/v1/admin/settings/footer` |
| `putPayments` | PUT | `/v1/admin/settings/payments` |

### `api.legal` (`src/lib/api/endpoints/shop.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/legal-documents` |
| `pages` | GET | `/v1/admin/legal-documents/pages` |
| `setPage` | PUT | `/v1/admin/legal-documents/pages/:type` |
| `get` | GET | `/v1/admin/legal-documents/:id` |
| `create` | POST | `/v1/admin/legal-documents` |
| `update` | PATCH | `/v1/admin/legal-documents/:id` |
| `publish` | POST | `/v1/admin/legal-documents/:id/publish` |
| `remove` | DELETE | `/v1/admin/legal-documents/:id` |

### `api.stockAlerts` (`src/lib/api/endpoints/stock-alerts.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `getSettings` | GET | `/v1/admin/stock-alerts/settings` |
| `putSettings` | PUT | `/v1/admin/stock-alerts/settings` |
| `summary` | GET | `/v1/admin/stock-alerts/summary` |
| `demand` | GET | `/v1/admin/stock-alerts/demand` |
| `list` | GET | `/v1/admin/stock-alerts` |
| `count` | GET | `/v1/admin/stock-alerts/count` |
| `get` | GET | `/v1/admin/stock-alerts/:id` |
| `cancel` | POST | `/v1/admin/stock-alerts/:id/cancel` |
| `run` | POST | `/v1/admin/stock-alerts/run` |
| `notify` | POST | `/v1/admin/stock-alerts/variants/:variantId/notify` |

### `api.supply` (`src/lib/api/endpoints/supply.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `getSettings` | GET | `/v1/admin/supply/settings` |
| `putSettings` | PUT | `/v1/admin/supply/settings` |
| `productPricing` | GET | `/v1/admin/supply/products/:productId/pricing` |

### `api.trustpilot` (`src/lib/api/endpoints/trustpilot.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `getSettings` | GET | `/v1/admin/trustpilot/settings` |
| `putSettings` | PUT | `/v1/admin/trustpilot/settings` |
| `status` | GET | `/v1/admin/trustpilot/status` |
| `check` | POST | `/v1/admin/trustpilot/check` |
| `lookup` | POST | `/v1/admin/trustpilot/lookup` |
| `templates` | GET | `/v1/admin/trustpilot/templates` |
| `statistics` | GET | `/v1/admin/trustpilot/statistics` |
| `refresh` | POST | `/v1/admin/trustpilot/refresh` |
| `listInvitations` | GET | `/v1/admin/trustpilot/invitations` |
| `countInvitations` | GET | `/v1/admin/trustpilot/invitations/count` |
| `getInvitation` | GET | `/v1/admin/trustpilot/invitations/:id` |
| `testInvitation` | POST | `/v1/admin/trustpilot/invitations/test` |
| `retryInvitation` | POST | `/v1/admin/trustpilot/invitations/:id/retry` |
| `cancelInvitation` | POST | `/v1/admin/trustpilot/invitations/:id/cancel` |

### `api.withdrawals` (`src/lib/api/endpoints/withdrawals.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/withdrawals` |
| `count` | GET | `/v1/admin/withdrawals/count` |
| `get` | GET | `/v1/admin/withdrawals/{id}` |
| `setOrder` | PUT | `/v1/admin/withdrawals/{id}/order` |

### `api.wholesaleCategories` (`src/lib/api/endpoints/wholesale.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/wholesale/categories` |
| `get` | GET | `/v1/admin/wholesale/categories/:id` |
| `create` | POST | `/v1/admin/wholesale/categories` |
| `update` | PATCH | `/v1/admin/wholesale/categories/:id` |
| `remove` | DELETE | `/v1/admin/wholesale/categories/:id` |
| `reorder` | PUT | `/v1/admin/wholesale/categories/order` |
| `products` | GET | `/v1/admin/wholesale/categories/:id/products` |
| `reorderProducts` | PUT | `/v1/admin/wholesale/categories/:id/products/order` |
| `putImage` | PUT | `/v1/admin/wholesale/categories/:id/image (multipart)` |
| `patchImage` | PATCH | `/v1/admin/wholesale/categories/:id/image` |
| `removeImage` | DELETE | `/v1/admin/wholesale/categories/:id/image` |

### `api.wholesaleProducts` (`src/lib/api/endpoints/wholesale.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `list` | GET | `/v1/admin/wholesale/products` |
| `get` | GET | `/v1/admin/wholesale/products/:id` |
| `create` | POST | `/v1/admin/wholesale/products` |
| `update` | PATCH | `/v1/admin/wholesale/products/:id` |
| `remove` | DELETE | `/v1/admin/wholesale/products/:id` |
| `fromRetail` | POST | `/v1/admin/wholesale/products/from-retail` |
| `addSku` | POST | `/v1/admin/wholesale/products/:id/skus` |
| `updateSku` | PATCH | `/v1/admin/wholesale/products/:id/skus/:skuId` |
| `removeSku` | DELETE | `/v1/admin/wholesale/products/:id/skus/:skuId` |
| `setStock` | PUT | `/v1/admin/wholesale/products/:id/skus/:skuId/stock` |
| `stockMovements` | GET | `/v1/admin/wholesale/products/:id/stock-movements` |
| `uploadImages` | POST | `/v1/admin/wholesale/products/:id/images (multipart)` |
| `reorderImages` | PUT | `/v1/admin/wholesale/products/:id/images/order` |
| `replaceImage` | PUT | `/v1/admin/wholesale/products/:id/images/:imageId (multipart)` |
| `patchImage` | PATCH | `/v1/admin/wholesale/products/:id/images/:imageId` |
| `removeImage` | DELETE | `/v1/admin/wholesale/products/:id/images/:imageId` |

### `api.wholesaleSheets` (`src/lib/api/endpoints/wholesale.ts`)

| Function | Method | Path |
| --- | --- | --- |
| `preview` | POST | `/v1/admin/wholesale/import/preview` |
| `run` | POST | `/v1/admin/wholesale/import` |
| `export` | GET | `/v1/admin/wholesale/export` |
