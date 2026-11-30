// Section 36: Trustpilot. Review invitations through Trustpilot after a
// delivery, and the figures of the Trustpilot profile for the shop. The long
// version is docs/reference/backend/trustpilot.md.
//
// The account (key, secret, business unit, business user) lives in the
// environment of the API. The panel is only ever told whether each part is
// set, never a value.

import type {
  AdminRef,
  CursorQuery,
  CustomerRef,
  Id,
  IsoDateTime,
  Locale,
  SortParam,
} from "./common";

/** What the API accepts for the settings (36). */
export const TRUSTPILOT_RULES = {
  delayDaysMax: 90,
  repeatAfterDaysMax: 365,
  templateIdMax: 64,
  senderNameMax: 80,
  emailMax: 254,
  reviewCountMin: 1,
  reviewCountMax: 20,
  cacheMinutesMin: 15,
  cacheMinutesMax: 1440,
  domainMax: 253,
  /** `q` of the invitations: the beginning of the address. */
  searchMin: 2,
  searchMax: 100,
} as const;

/** The setting, replaced as a whole. Off until an admin switches it on. */
export interface TrustpilotSettings {
  /** The integration as a whole. */
  enabled: boolean;
  invitations: {
    /** Whether a delivered order gets an invitation. */
    enabled: boolean;
    /** Days after the delivery (0 to 90). */
    delayDays: number;
    /** Days in which the same address is not invited again; 0: after every order (0 to 365). */
    repeatAfterDays: number;
    /** The id of the Trustpilot template per language; `null`: the default of the account. */
    templates: Record<Locale, string | null>;
    /** Who the invitation comes from; `null`: the name of the company. */
    senderName: string | null;
    /** Where a reply goes; `null`: the email address of the company. */
    replyTo: string | null;
  };
  display: {
    /** Whether the shop is given the newest reviews, besides the figures. */
    reviews: boolean;
    /** How many reviews (1 to 20). */
    reviewCount: number;
    /** Minutes the figures are kept before Trustpilot is asked again (15 to 1440). */
    cacheMinutes: number;
  };
}

/** Which parts of the account are set on the server. Booleans, never a value. */
export interface TrustpilotConfigured {
  apiKey: boolean;
  apiSecret: boolean;
  businessUnitId: boolean;
  businessUserId: boolean;
}

/** One part of the test of the connection. */
export interface TrustpilotProbe {
  ok: boolean;
  /** What Trustpilot answered when it did not work. */
  error: string | null;
}

/** The last test of the connection (`POST /trustpilot/check`). */
export interface TrustpilotCheck {
  at: IsoDateTime;
  /** The business unit, with the API key: needed for the figures. */
  publicData: TrustpilotProbe;
  /** An access token, with the key and the secret: needed for invitations. */
  authentication: TrustpilotProbe;
  /** The invitation templates, with the token: needed for invitations. */
  invitations: TrustpilotProbe;
  /** How many templates for service reviews the account has. */
  templates: number;
}

export const TRUSTPILOT_INVITATION_STATUSES = [
  "scheduled",
  "sending",
  "sent",
  "failed",
  "skipped",
  "cancelled",
] as const;
export type TrustpilotInvitationStatus =
  (typeof TRUSTPILOT_INVITATION_STATUSES)[number];

export type TrustpilotInvitationCounts = Record<
  TrustpilotInvitationStatus,
  number
>;

/** `GET /trustpilot/status`: how the integration stands. Asks Trustpilot nothing. */
export interface TrustpilotStatus {
  enabled: boolean;
  invitationsEnabled: boolean;
  configured: TrustpilotConfigured;
  /** The names of the server variables each part still needs. */
  missing: { display: string[]; invitations: string[] };
  /** `null`: never tested. */
  check: TrustpilotCheck | null;
  figures: {
    fetchedAt: IsoDateTime | null;
    /** Why the last reading failed, or `null`. */
    error: string | null;
    errorAt: IsoDateTime | null;
  };
  invitations: TrustpilotInvitationCounts;
}

/** A business unit as Trustpilot answers it (`POST /trustpilot/lookup`). */
export interface TrustpilotBusinessUnit {
  id: string;
  displayName: string | null;
  /** The domain the profile is about. */
  identifyingName: string | null;
  websiteUrl: string | null;
  country: string | null;
  status: string | null;
  trustScore: number | null;
  stars: number | null;
  numberOfReviews: {
    total: number;
    usedForTrustScoreCalculation: number;
    oneStar: number;
    twoStars: number;
    threeStars: number;
    fourStars: number;
    fiveStars: number;
  };
}

/** An invitation template of the Trustpilot account. */
export interface TrustpilotTemplate {
  id: string;
  name: string;
  isDefaultTemplate: boolean;
  locale: string | null;
  language: string | null;
  type: string | null;
}

/** A review as Trustpilot shows it: nothing left out or changed. */
export interface TrustpilotReview {
  id: string;
  stars: number;
  title: string | null;
  text: string | null;
  language: string | null;
  createdAt: IsoDateTime | null;
  /** The name the reviewer shows on Trustpilot. */
  consumerName: string | null;
  /** Trustpilot verified that the reviewer was a customer. */
  isVerified: boolean;
  /** The answer of the company on Trustpilot. */
  reply: { text: string; createdAt: IsoDateTime | null } | null;
}

export interface TrustpilotLinks {
  profileUrl: string | null;
  evaluateUrl: string | null;
}

/**
 * The figures of the profile (`GET /trustpilot/statistics`). With
 * `available: false` every figure is `null` and `reviews` is empty:
 * Trustpilot was never read.
 */
export interface TrustpilotStatistics {
  enabled: boolean;
  available: boolean;
  /** 1.0 to 5.0, as Trustpilot calculates it. */
  trustScore: number | null;
  /** The stars Trustpilot shows, in halves. */
  stars: number | null;
  reviewCount: number | null;
  distribution: Record<"1" | "2" | "3" | "4" | "5", number> | null;
  profileUrl: string | null;
  reviewUrl: string | null;
  /** The newest reviews, whatever their stars; up to 20. */
  reviews: TrustpilotReview[];
  fetchedAt: IsoDateTime | null;
  businessUnit: TrustpilotBusinessUnit | null;
  links: Partial<Record<Locale, TrustpilotLinks>> | null;
  /** Why the last reading failed, or `null`. */
  error: string | null;
  errorAt: IsoDateTime | null;
}

export const TRUSTPILOT_INVITATION_REASONS = [
  "recently_invited",
  "no_address",
  "not_paid",
  "order_cancelled",
  "order_not_delivered",
  "order_gone",
  "too_late",
  "account_closed",
  "by_admin",
] as const;
export type TrustpilotInvitationReason =
  (typeof TRUSTPILOT_INVITATION_REASONS)[number];

/** One invitation: one per delivered order. */
export interface TrustpilotInvitation {
  id: Id;
  orderId: Id;
  orderNumber: string;
  customerId: Id | null;
  customer: CustomerRef | null;
  isGuest: boolean;
  /** `null` once the account was closed. */
  email: string | null;
  name: string | null;
  locale: Locale;
  status: TrustpilotInvitationStatus;
  /** Why it was skipped or cancelled. */
  reason: TrustpilotInvitationReason | null;
  deliveredAt: IsoDateTime;
  /** When it is, or was, due. */
  sendAt: IsoDateTime;
  /** When the next attempt is due; `null` unless it waits. */
  nextAttemptAt: IsoDateTime | null;
  sentAt: IsoDateTime | null;
  attempts: number;
  templateId: string | null;
  lastError: string | null;
  /** The admin who withdrew it or sent it again. */
  changedBy: AdminRef | null;
  history: {
    at: IsoDateTime;
    ok: boolean;
    /** The HTTP status Trustpilot answered, when it answered. */
    status: number | null;
    error: string | null;
  }[];
  createdAt: IsoDateTime;
}

export const TRUSTPILOT_INVITATION_SORT_FIELDS = [
  "createdAt",
  "sendAt",
  "status",
] as const;
export type TrustpilotInvitationSortField =
  (typeof TRUSTPILOT_INVITATION_SORT_FIELDS)[number];

export interface TrustpilotInvitationQuery extends CursorQuery {
  status?: TrustpilotInvitationStatus;
  orderNumber?: string;
  customerId?: Id;
  /** The beginning of the address, 2 to 100 characters. */
  q?: string;
  /** Default `createdAt:desc`. */
  sort?: SortParam<TrustpilotInvitationSortField>;
}

/** `POST /trustpilot/invitations/test`: a real invitation to an address of the admin. */
export interface TrustpilotTestInvitationInput {
  email: string;
  name?: string;
  locale: Locale;
}

export interface TrustpilotTestInvitationResult {
  sent: true;
  templateId: string;
  /** `en-GB` or `de-DE`. */
  locale: string;
  referenceNumber: string;
}
