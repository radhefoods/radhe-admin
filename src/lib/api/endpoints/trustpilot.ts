// Section 36: Trustpilot. The account lives on the server; no call takes
// or answers a key or a secret.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  CountResult,
  CursorResult,
  Id,
  TrustpilotBusinessUnit,
  TrustpilotCheck,
  TrustpilotInvitation,
  TrustpilotInvitationQuery,
  TrustpilotSettings,
  TrustpilotStatistics,
  TrustpilotStatus,
  TrustpilotTemplate,
  TrustpilotTestInvitationInput,
  TrustpilotTestInvitationResult,
} from "../types";

export function trustpilotApi({ request }: SessionTransport) {
  const base = "/v1/admin/trustpilot";
  const invitations = `${base}/invitations`;
  return {
    getSettings: (signal?: AbortSignal) =>
      request<{ settings: TrustpilotSettings }>(`${base}/settings`, {
        signal,
      }),
    /**
     * The whole setting, every time. `503 TRUSTPILOT_NOT_CONFIGURED`,
     * `400` / `409 TRUSTPILOT_SETTINGS_INVALID`.
     */
    putSettings: (settings: TrustpilotSettings) =>
      request<{ settings: TrustpilotSettings }>(`${base}/settings`, {
        method: "PUT",
        body: settings,
      }),
    /** How the integration stands. Asks Trustpilot nothing. */
    status: (signal?: AbortSignal) =>
      request<TrustpilotStatus>(`${base}/status`, { signal }),
    /** Tests the connection with three calls to Trustpilot; the result is kept. */
    check: () =>
      request<{ check: TrustpilotCheck }>(`${base}/check`, { method: "POST" }),
    /** The business unit of a domain, or `null` when Trustpilot knows none. */
    lookup: (domain: string) =>
      request<{ businessUnit: TrustpilotBusinessUnit | null }>(
        `${base}/lookup`,
        { method: "POST", body: { domain } },
      ),
    /** The templates for service reviews, read from Trustpilot; `503`, `502`. */
    templates: (signal?: AbortSignal) =>
      request<{ items: TrustpilotTemplate[] }>(`${base}/templates`, {
        signal,
      }),
    statistics: (signal?: AbortSignal) =>
      request<TrustpilotStatistics>(`${base}/statistics`, { signal }),
    /** Reads the figures from Trustpilot now; `502 TRUSTPILOT_ERROR`. */
    refresh: () =>
      request<TrustpilotStatistics>(`${base}/refresh`, { method: "POST" }),
    listInvitations: (
      query: TrustpilotInvitationQuery = {},
      signal?: AbortSignal,
    ) =>
      request<CursorResult<TrustpilotInvitation>>(invitations, {
        query: query as Query,
        signal,
      }),
    countInvitations: (
      query: TrustpilotInvitationQuery = {},
      signal?: AbortSignal,
    ) =>
      request<CountResult>(`${invitations}/count`, {
        query: query as Query,
        signal,
      }),
    /** `404 TRUSTPILOT_INVITATION_NOT_FOUND`. */
    getInvitation: (id: Id, signal?: AbortSignal) =>
      request<{ invitation: TrustpilotInvitation }>(`${invitations}/${id}`, {
        signal,
      }),
    /** One real invitation of Trustpilot to an address of the admin. */
    testInvitation: (input: TrustpilotTestInvitationInput) =>
      request<TrustpilotTestInvitationResult>(`${invitations}/test`, {
        method: "POST",
        body: input,
      }),
    /** Only for `failed`; `409 TRUSTPILOT_INVITATION_TRANSITION_NOT_ALLOWED` otherwise. */
    retryInvitation: (id: Id) =>
      request<{ invitation: TrustpilotInvitation }>(
        `${invitations}/${id}/retry`,
        { method: "POST" },
      ),
    /** Only for `scheduled`; `409 TRUSTPILOT_INVITATION_TRANSITION_NOT_ALLOWED` otherwise. */
    cancelInvitation: (id: Id) =>
      request<{ invitation: TrustpilotInvitation }>(
        `${invitations}/${id}/cancel`,
        { method: "POST" },
      ),
  };
}
