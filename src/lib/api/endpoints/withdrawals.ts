// Section 43: declarations of withdrawal, as customers sent them from the shop.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  CountResult,
  CursorResult,
  Id,
  Withdrawal,
  WithdrawalAcceptInput,
  WithdrawalCompleteInput,
  WithdrawalDetail,
  WithdrawalFilters,
  WithdrawalLinkInput,
  WithdrawalQuery,
  WithdrawalRejectInput,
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
    /**
     * With `status: "received"`: how many declarations wait for a decision,
     * the number at the menu entry.
     */
    count: (query: WithdrawalFilters = {}, signal?: AbortSignal) =>
      request<CountResult>(`${base}/count`, {
        query: query as Query,
        signal,
      }),
    /** `404 WITHDRAWAL_NOT_FOUND`. */
    get: (id: Id, signal?: AbortSignal) =>
      request<{ withdrawal: WithdrawalDetail }>(`${base}/${id}`, { signal }),
    /**
     * Links a declaration to an order by hand, moves it to another one, or
     * takes the link away (`orderId: null`). `409 WITHDRAWAL_LINK_FIXED`
     * for a declaration that found its order by what the customer wrote;
     * `409 WITHDRAWAL_ALREADY_DECIDED` once it is decided;
     * `404 ORDER_NOT_FOUND`. No email is sent and the order stays as it is.
     */
    setOrder: (id: Id, input: WithdrawalLinkInput) =>
      request<{ withdrawal: WithdrawalDetail }>(`${base}/${id}/order`, {
        method: "PUT",
        body: input,
      }),
    /**
     * Accepts the withdrawal and settles it as chosen; the customer is
     * told by email. `409 WITHDRAWAL_ALREADY_DECIDED`,
     * `409 WITHDRAWAL_ORDER_MISSING`; when settling fails nothing is
     * decided: `409 ORDER_CANNOT_BE_CANCELLED`, `409 RETURN_NOT_POSSIBLE`,
     * `409 RETURN_QUANTITY_INVALID`, `400 ORDER_ITEM_NOT_FOUND`.
     */
    accept: (id: Id, input: WithdrawalAcceptInput) =>
      request<{ withdrawal: WithdrawalDetail }>(`${base}/${id}/accept`, {
        method: "POST",
        body: input,
      }),
    /**
     * Says that there is no right of withdrawal, and why; the customer is
     * told by email. `400 VALIDATION_FAILED` for `other` without a note;
     * `409 WITHDRAWAL_ALREADY_DECIDED`.
     */
    reject: (id: Id, input: WithdrawalRejectInput) =>
      request<{ withdrawal: WithdrawalDetail }>(`${base}/${id}/reject`, {
        method: "POST",
        body: input,
      }),
    /**
     * Marks an accepted withdrawal as settled. One that is completed
     * already is answered unchanged; `409 WITHDRAWAL_NOT_ACCEPTED` for one
     * that is `received` or `rejected`. No email.
     */
    complete: (id: Id, input: WithdrawalCompleteInput = {}) =>
      request<{ withdrawal: WithdrawalDetail }>(`${base}/${id}/complete`, {
        method: "POST",
        body: input,
      }),
  };
}
