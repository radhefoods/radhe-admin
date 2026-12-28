// Section 47: Shopping Carts. One list for every view, one cart in full,
// the figures of a period, the periods of the module, and the reminder
// emails of abandoned carts.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  CartAnalytics,
  CartAnalyticsQuery,
  CartListResult,
  CartQuery,
  CartReminderDraft,
  CartReminderSettings,
  CartReminderSettingsInput,
  CartReminderTestInput,
  EmailPreview,
  EmailTestResult,
  Id,
  SentCartReminder,
  ShoppingCartDetail,
  ShoppingCartPeriods,
  ShoppingCartSettings,
} from "../types";

export function shoppingCartsApi({ request }: SessionTransport) {
  const base = "/v1/admin/shopping-carts";
  return {
    /**
     * The recorded carts, the last changed first. `status` narrows to what
     * a cart counts as now; left out, all carts. `counts` comes with the
     * first page. `400 ANALYTICS_RANGE_INVALID` for `from` without `to`.
     */
    list: (query: CartQuery = {}, signal?: AbortSignal) =>
      request<CartListResult>(base, { query: query as Query, signal }),
    /** `404 SHOPPING_CART_NOT_FOUND`: not recorded, or deleted when its time was up. */
    get: (id: Id, signal?: AbortSignal) =>
      request<{ cart: ShoppingCartDetail }>(`${base}/${id}`, { signal }),
    /** The carts created in a period, by what they count as now. */
    analytics: (query: CartAnalyticsQuery = {}, signal?: AbortSignal) =>
      request<CartAnalytics>(`${base}/analytics`, {
        query: query as Query,
        signal,
      }),
    /** Needs `carts.read`. */
    settings: (signal?: AbortSignal) =>
      request<{ shoppingCarts: ShoppingCartSettings }>(`${base}/settings`, {
        signal,
      }),
    /**
     * Any part; what is left out stays. Needs `settings.manage`.
     * `400 VALIDATION_FAILED` when the periods contradict each other.
     */
    putSettings: (input: Partial<ShoppingCartPeriods>) =>
      request<{ shoppingCarts: ShoppingCartSettings }>(`${base}/settings`, {
        method: "PUT",
        body: input,
      }),
    /** The settings of the reminder emails, with the fixed rules and the words of the consent. Needs `carts.read`. */
    reminderSettings: (signal?: AbortSignal) =>
      request<{ reminders: CartReminderSettings }>(
        `${base}/reminders/settings`,
        { signal },
      ),
    /**
     * Any part; what is left out stays. Needs `settings.manage`.
     * `400 VALIDATION_FAILED` for a text that is empty or too long, and
     * for hours that are not shorter than the retention.
     */
    putReminderSettings: (input: CartReminderSettingsInput) =>
      request<{ reminders: CartReminderSettings }>(
        `${base}/reminders/settings`,
        { method: "PUT", body: input },
      ),
    /**
     * The email as a reader gets it, with products of the shop in the
     * place of a cart and the pictures inside the HTML. Needs `carts.read`.
     */
    previewReminder: (input: CartReminderDraft) =>
      request<{ preview: EmailPreview }>(`${base}/reminders/preview`, {
        method: "POST",
        body: input,
      }),
    /**
     * Sends that email at once, with "[Test]" before the subject. Nothing
     * is recorded. Needs `settings.manage`. `503 EMAIL_TEST_FAILED`.
     */
    testReminder: (input: CartReminderTestInput) =>
      request<{ test: EmailTestResult }>(`${base}/reminders/test`, {
        method: "POST",
        body: input,
      }),
    /**
     * The button "Send reminder" of an abandoned cart. Needs `carts.manage`.
     * `409 CART_REMINDER_NOT_ALLOWED` with `details.reason`.
     */
    sendReminder: (id: Id) =>
      request<{ reminder: SentCartReminder }>(`${base}/${id}/reminder`, {
        method: "POST",
      }),
  };
}
