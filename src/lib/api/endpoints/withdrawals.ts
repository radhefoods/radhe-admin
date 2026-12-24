// Section 43: declarations of withdrawal, as customers sent them from the shop.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  CountResult,
  CursorResult,
  Id,
  Withdrawal,
  WithdrawalFilters,
  WithdrawalLinkInput,
  WithdrawalQuery,
} from "../types";

export function withdrawalsApi({ request }: SessionTransport) {
  const base = "/v1/admin/withdrawals";
  return {
    /** Newest first. With `orderId`: the declarations of one order. */
    list: (query: WithdrawalQuery = {}, signal?: AbortSignal) =>
      request<CursorResult<Withdrawal>>(base, {
        query: query as Query,
        signal,
      }),
    /** With `linked: false`: how many declarations wait for an order. */
    count: (query: WithdrawalFilters = {}, signal?: AbortSignal) =>
      request<CountResult>(`${base}/count`, {
        query: query as Query,
        signal,
      }),
    /** `404 WITHDRAWAL_NOT_FOUND`. */
    get: (id: Id, signal?: AbortSignal) =>
      request<{ withdrawal: Withdrawal }>(`${base}/${id}`, { signal }),
    /**
     * Links a declaration to an order by hand, moves it to another one, or
     * takes the link away (`orderId: null`). `409 WITHDRAWAL_LINK_FIXED`
     * for a declaration that found its order by what the customer wrote;
     * `404 ORDER_NOT_FOUND`. No email is sent and the order stays as it is.
     */
    setOrder: (id: Id, input: WithdrawalLinkInput) =>
      request<{ withdrawal: Withdrawal }>(`${base}/${id}/order`, {
        method: "PUT",
        body: input,
      }),
  };
}
