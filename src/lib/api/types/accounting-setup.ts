// Section 38: Tax & Accounting, who gets in and what the books are kept by
// (docs/reference/backend/tax-accounting.md, sections 1 to 3; the screens
// are sections 2, 17 and 18 of tax-accounting-admin-integration.md).
// Access and its requests, the history of changes, the accounting settings,
// the two lists of options, the categories and their subcategories.
// Every shape here is what radhe-api answers or accepts
// (src/modules/accounting/access, settings and categories).

import type { AdminStatus } from "./auth";
import type { Cents, CursorQuery, Id, IsoDateTime, VatRate } from "./common";
import type { AccountingDay, AccountingPermission } from "./accounting-common";

// --- Access -------------------------------------------------------------------

/** Who the signed-in person is to Tax & Accounting. Nobody else gets in. */
export const ACCOUNTING_ROLES = ["owner", "steuerberater"] as const;
export type AccountingRole = (typeof ACCOUNTING_ROLES)[number];

/** What every tax adviser may do without the owner allowing more. */
export type AccountingAlwaysPermission =
  "accounting.read" | "accounting.export";

/**
 * What the owner can allow a tax adviser, one by one: the 17 activities
 * that change something. `accounting.access` is never granted. The API
 * answers the list itself as `grantable`.
 */
export type AccountingGrantablePermission = Exclude<
  AccountingPermission,
  AccountingAlwaysPermission | "accounting.access"
>;

/** One activity the owner allowed a tax adviser. Only grants that still count are answered. */
export interface AccountingGrant {
  permission: AccountingGrantablePermission;
  /** The id of the admin who allowed it; no name comes with it. */
  grantedBy: Id;
  grantedAt: IsoDateTime;
  /** `null`: until the owner takes it back. */
  expiresAt: IsoDateTime | null;
  note: string | null;
}

/** `GET access/me`: what the signed-in person may do. */
export interface AccountingAccess {
  role: AccountingRole;
  /**
   * The activities open to this person now. The owner: all 20. A tax
   * adviser: read and export, plus the grants that have not run out.
   */
  permissions: AccountingPermission[];
  /** Tax adviser only; empty for the owner. */
  grants: AccountingGrant[];
  grantable: AccountingGrantablePermission[];
}

/** The status of the admin account of a tax adviser. */
export const ACCOUNTING_ADVISER_STATUSES = [
  "active",
  "disabled",
] as const satisfies readonly AdminStatus[];
export type AccountingAdviserStatus =
  (typeof ACCOUNTING_ADVISER_STATUSES)[number];

/** An admin with the role Steuerberater, and what the owner allowed. */
export interface AccountingAdviser {
  id: Id;
  name: string;
  email: string;
  status: AccountingAdviserStatus;
  mfaEnabled: boolean;
  lastLoginAt: IsoDateTime | null;
  grants: AccountingGrant[];
}

/** `GET access`: owner only. */
export interface AccountingAccessOverview {
  /** `id` is the role to give a new admin account so that it becomes a tax adviser. */
  role: { id: Id; key: string; name: string };
  always: AccountingAlwaysPermission[];
  grantable: AccountingGrantablePermission[];
  /** By name, A to Z. */
  advisers: AccountingAdviser[];
  /** Requests that wait for an answer. */
  pendingRequests: number;
}

/** The limits of the access routes (the DTOs of the API). */
export const ACCOUNTING_ACCESS_RULES = {
  /** Entries of one `PUT …/grants`. */
  grantsMax: 30,
  grantNoteMax: 500,
  requestReasonMax: 1000,
  decisionNoteMax: 1000,
} as const;

export interface AccountingGrantInput {
  permission: AccountingGrantablePermission;
  /** When it ends by itself. Left out: until taken back. */
  expiresAt?: IsoDateTime;
  /** At most 500 characters. */
  note?: string;
}

/**
 * `PUT access/advisers/{adminId}/grants`: the whole list. A permission
 * that is not in it is taken back at once; an empty list takes all back.
 * A permission that stays keeps the day it was given.
 */
export interface AccountingGrantsInput {
  grants: AccountingGrantInput[];
}

/** The answer of setting the grants and of taking one back. */
export interface AccountingAdviserResult {
  adviser: AccountingAdviser;
}

export const ACCOUNTING_ACCESS_REQUEST_STATUSES = [
  "pending",
  "approved",
  "declined",
] as const;
export type AccountingAccessRequestStatus =
  (typeof ACCOUNTING_ACCESS_REQUEST_STATUSES)[number];

/** A tax adviser asking the owner for permissions. Asking allows nothing. */
export interface AccountingAccessRequest {
  id: Id;
  /** `name` and `email` are `null` when the admin account no longer exists. */
  adviser: { id: Id; name: string | null; email: string | null };
  permissions: AccountingGrantablePermission[];
  reason: string | null;
  status: AccountingAccessRequestStatus;
  /** What the owner allowed of it: all, or a part. Empty while pending and when declined. */
  grantedPermissions: AccountingGrantablePermission[];
  /** `null` while pending. */
  decidedAt: IsoDateTime | null;
  decisionNote: string | null;
  createdAt: IsoDateTime;
}

/** `POST access/requests`: for a tax adviser. */
export interface AccountingAccessRequestInput {
  /** At least one, each once. */
  permissions: AccountingGrantablePermission[];
  /** Why it is needed, for the owner; at most 1000 characters. */
  reason?: string;
}

/** The owner sees all requests, a tax adviser the own ones; newest first. */
export interface AccountingAccessRequestQuery extends CursorQuery {
  status?: AccountingAccessRequestStatus;
}

export const ACCOUNTING_ACCESS_DECISIONS = ["approve", "decline"] as const;
export type AccountingAccessDecision =
  (typeof ACCOUNTING_ACCESS_DECISIONS)[number];

/** `POST access/requests/{id}/decide`: owner only, once per request. */
export interface AccountingAccessDecisionInput {
  decision: AccountingAccessDecision;
  /** On approval: the part that is allowed. Left out: everything asked for. */
  permissions?: AccountingGrantablePermission[];
  /** On approval: when the permissions end by themselves. */
  expiresAt?: IsoDateTime;
  /** At most 1000 characters. */
  note?: string;
}

/** The answer of asking and of deciding. */
export interface AccountingAccessRequestResult {
  request: AccountingAccessRequest;
}

// --- The history of changes ---------------------------------------------------

export const ACCOUNTING_AUDIT_ACTOR_ROLES = [
  "owner",
  "steuerberater",
  "system",
] as const;
export type AccountingAuditActorRole =
  (typeof ACCOUNTING_AUDIT_ACTOR_ROLES)[number];

/**
 * The kinds of record the API writes history for, for the filter. The
 * field itself is free text in the API, so an entry is typed `string`.
 */
export const ACCOUNTING_AUDIT_ENTITY_TYPES = [
  "document",
  "transaction",
  "account",
  "category",
  "marketing_channel",
  "payment_method",
  "campaign",
  "obligation",
  "trade_tax",
  "inventory",
  "period",
  "report",
  "settings",
  "adviser",
  "access_request",
] as const;
export type AccountingAuditEntityType =
  (typeof ACCOUNTING_AUDIT_ENTITY_TYPES)[number];

/** Tax adviser only: the permission of the owner a change was made under. */
export interface AccountingAuditAuthorization {
  /** The permission the route asked for. */
  permission: AccountingPermission;
  /** `null`: no grant was found any more when the change was written. */
  grantedBy: { id: Id; name: string | null } | null;
  grantedAt: IsoDateTime | null;
}

/** One change in Tax & Accounting. Written with every change, never edited. */
export interface AccountingAuditEntry {
  id: Id;
  at: IsoDateTime;
  /** `id` and `name` are `null` when the system did it (role `system`). */
  actor: {
    id: Id | null;
    name: string | null;
    role: AccountingAuditActorRole;
  };
  /** What was done, as `record.verb`: `document.approve`, `category.update`. */
  action: string;
  /** The kind of record: one of `ACCOUNTING_AUDIT_ENTITY_TYPES`. */
  entityType: string;
  /**
   * The record. Mostly an id; a day (`validFrom`) for `settings`, `all`
   * for the order of the categories.
   */
  entityId: string;
  /** How people name the record: a document reference, a category name. */
  label: string | null;
  /**
   * The values before and after, only those that differ where the API
   * compares. The keys depend on the record; a key of the settings is a
   * path with slashes (`tradeTax/multiplier`).
   */
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  /** `null` unless a tax adviser made the change. */
  authorization: AccountingAuditAuthorization | null;
  note: string | null;
}

/** The filters of `GET audit`; newest first. */
export interface AccountingAuditQuery extends CursorQuery {
  /** At most 40 characters. With `entityId`: the history of one record. */
  entityType?: string;
  /** At most 80 characters. */
  entityId?: string;
  actorId?: Id;
  /** `steuerberater`: what the tax adviser changed. */
  actorRole?: AccountingAuditActorRole;
  /** From this moment on. A plain day is read as midnight UTC. */
  from?: IsoDateTime;
  /** Before this moment, itself not included. */
  to?: IsoDateTime;
}

// --- Accounting settings ------------------------------------------------------

export const ACCOUNTING_METHODS = ["euer", "bilanz"] as const;
export type AccountingMethod = (typeof ACCOUNTING_METHODS)[number];

/** `ist`: VAT counts when the money arrives. `soll`: when the invoice is issued. */
export const ACCOUNTING_VAT_METHODS = ["ist", "soll"] as const;
export type AccountingVatMethod = (typeof ACCOUNTING_VAT_METHODS)[number];

export const ACCOUNTING_VAT_FILING_FREQUENCIES = [
  "monthly",
  "quarterly",
  "yearly",
] as const;
export type AccountingVatFilingFrequency =
  (typeof ACCOUNTING_VAT_FILING_FREQUENCIES)[number];

export const ACCOUNTING_CHARTS = ["skr03", "skr04"] as const;
export type AccountingChart = (typeof ACCOUNTING_CHARTS)[number];

/**
 * `order_costs`: the goods of the orders that were sold, at the buying
 * price each order kept. `inventory_change`: opening stock plus purchases
 * less closing stock, from the stock counts.
 */
export const ACCOUNTING_COST_OF_GOODS_METHODS = [
  "order_costs",
  "inventory_change",
] as const;
export type AccountingCostOfGoodsMethod =
  (typeof ACCOUNTING_COST_OF_GOODS_METHODS)[number];

/**
 * `from_orders`: the fee the payment provider reported for every payment
 * is booked by itself. `from_documents`: only the statements that are
 * uploaded count.
 */
export const ACCOUNTING_PAYMENT_FEE_SOURCES = [
  "from_orders",
  "from_documents",
] as const;
export type AccountingPaymentFeeSource =
  (typeof ACCOUNTING_PAYMENT_FEE_SOURCES)[number];

/**
 * Whose the stock in the shop is. `supplier`: it lies with the fulfilment
 * supplier and is bought when an order arrives. `own`: the business bought
 * it and it counts as its inventory. Not part of `choices`.
 */
export const ACCOUNTING_INVENTORY_OWNERSHIPS = ["supplier", "own"] as const;
export type AccountingInventoryOwnership =
  (typeof ACCOUNTING_INVENTORY_OWNERSHIPS)[number];

/** Fixed: shown, not changeable. */
export const ACCOUNTING_INVENTORY_VALUATIONS = ["buying_price"] as const;
export type AccountingInventoryValuation =
  (typeof ACCOUNTING_INVENTORY_VALUATIONS)[number];

/** Fixed: shown, not changeable. */
export const ACCOUNTING_DELIVERY_VAT_ALLOCATIONS = [
  "proportional_net",
] as const;
export type AccountingDeliveryVatAllocation =
  (typeof ACCOUNTING_DELIVERY_VAT_ALLOCATIONS)[number];

/** The German states `federalState` can be. */
export const ACCOUNTING_FEDERAL_STATES = [
  "BW",
  "BY",
  "BE",
  "BB",
  "HB",
  "HH",
  "HE",
  "MV",
  "NI",
  "NW",
  "RP",
  "SL",
  "SN",
  "ST",
  "SH",
  "TH",
] as const;
export type AccountingFederalState = (typeof ACCOUNTING_FEDERAL_STATES)[number];

/** The accounts of the chart that the DATEV export books on: 3 to 10 digits each. */
export interface AccountingDatevAccounts {
  revenueStandard: string;
  revenueReduced: string;
  revenueExempt: string;
  bank: string;
  cash: string;
  /** Money on its way: the balance with Stripe or PayPal. */
  transit: string;
  receivables: string;
  payables: string;
  privateContribution: string;
  privateWithdrawal: string;
  paymentFees: string;
  /** Expenses whose category names no account. */
  otherExpenses: string;
  /** Umsatzsteuer-Vorauszahlungen: payments to and from the tax office. */
  vatPayments: string;
  /** Gewerbesteuer payments. */
  tradeTax: string;
}

export interface AccountingTradeTaxSettings {
  /** Freibetrag, in cents. */
  allowance: Cents;
  /** Steuermesszahl, in hundredths of a percent: 350 is 3.5 %. */
  baseRate: number;
  /** Hebesatz of the municipality, in plain percent: 430. */
  multiplier: number;
  municipality: string | null;
}

/** The settings as they count on one day. */
export interface AccountingSettings {
  /** Fixed. */
  businessType: "einzelunternehmen";
  /** Fixed. */
  currency: "EUR";
  /** The month the financial year begins with: 1 is January. */
  financialYearStartMonth: number;
  accountingMethod: AccountingMethod;
  vatMethod: AccountingVatMethod;
  vatFilingFrequency: AccountingVatFilingFrequency;
  /** Dauerfristverlängerung: the advance return is due a month later. */
  vatPermanentExtension: boolean;
  /** In hundredths of a percent. */
  vatRates: { standard: VatRate; reduced: VatRate };
  chart: AccountingChart;
  tradeTax: AccountingTradeTaxSettings;
  deliveryVatAllocation: AccountingDeliveryVatAllocation;
  inventoryValuation: AccountingInventoryValuation;
  inventoryOwnership: AccountingInventoryOwnership;
  costOfGoods: AccountingCostOfGoodsMethod;
  paymentFees: AccountingPaymentFeeSource;
  /** Reading the fields of an uploaded invoice by itself. */
  extraction: { enabled: boolean };
  /** The state whose public holidays move a deadline; `null`: none chosen. */
  federalState: AccountingFederalState | null;
  /** When the yearly returns are due: day and month of the year after. */
  annualReturnsDue: { month: number; day: number };
  datev: {
    /** Beraternummer. */
    consultantNumber: string | null;
    /** Mandantennummer. */
    clientNumber: string | null;
    /** Digits of a general ledger account: 4 to 8. */
    accountLength: number;
    accounts: AccountingDatevAccounts;
  };
  notifications: { email: boolean; emailTo: string | null };
}

/** What each select of the settings can be, as the API lists it. */
export interface AccountingSettingsChoices {
  accountingMethod: AccountingMethod[];
  vatMethod: AccountingVatMethod[];
  vatFilingFrequency: AccountingVatFilingFrequency[];
  chart: AccountingChart[];
  costOfGoods: AccountingCostOfGoodsMethod[];
  paymentFees: AccountingPaymentFeeSource[];
}

/** `GET settings`: as they count today, or on the day `at`. */
export interface AccountingSettingsView {
  /** The day the settings are those of. */
  at: AccountingDay;
  settings: AccountingSettings;
  choices: AccountingSettingsChoices;
}

/** One version of the settings; `GET settings/history` lists them newest first. */
export interface AccountingSettingsVersion {
  id: Id;
  /** The first day the version counts. */
  validFrom: AccountingDay;
  note: string | null;
  /** The id of the admin who set it; no name comes with it. */
  updatedBy: Id;
  updatedAt: IsoDateTime;
  /** The settings that result, defaults filled in. */
  settings: AccountingSettings;
}

/** The limits of `PATCH settings` (the DTO of the API). */
export const ACCOUNTING_SETTINGS_RULES = {
  noteMax: 500,
  /** `vatRates.*` and `tradeTax.baseRate`, in hundredths of a percent. */
  rateMax: 10_000,
  /** `tradeTax.allowance`, in cents. */
  allowanceMax: 100_000_000,
  /** `tradeTax.multiplier`, in plain percent. */
  multiplierMax: 2000,
  municipalityMax: 80,
  accountLengthMin: 4,
  accountLengthMax: 8,
  /** An account of `datev.accounts`. */
  account: /^[0-9]{3,10}$/,
  consultantNumber: /^[0-9]{4,7}$/,
  clientNumber: /^[0-9]{1,5}$/,
} as const;

/**
 * `PATCH settings`: only what is sent changes. `businessType`, `currency`,
 * `deliveryVatAllocation` and `inventoryValuation` are not accepted: the
 * API refuses a field it does not know.
 */
export interface AccountingSettingsChange {
  /** The first day the change counts. Left out: today. */
  validFrom?: AccountingDay;
  /** Why, for the history; at most 500 characters. */
  note?: string;
  /** 1 to 12. */
  financialYearStartMonth?: number;
  accountingMethod?: AccountingMethod;
  vatMethod?: AccountingVatMethod;
  vatFilingFrequency?: AccountingVatFilingFrequency;
  vatPermanentExtension?: boolean;
  /** Whole numbers, 0 to 10000. */
  vatRates?: { standard?: VatRate; reduced?: VatRate };
  /** A new chart brings its own accounts unless `datev.accounts` is sent too. */
  chart?: AccountingChart;
  tradeTax?: {
    /** Cents, 0 to 100000000. */
    allowance?: Cents;
    /** Hundredths of a percent, 0 to 10000. */
    baseRate?: number;
    /** Plain percent, 0 to 2000. */
    multiplier?: number;
    /** At most 80 characters; `null` removes it. */
    municipality?: string | null;
  };
  costOfGoods?: AccountingCostOfGoodsMethod;
  inventoryOwnership?: AccountingInventoryOwnership;
  paymentFees?: AccountingPaymentFeeSource;
  extraction?: { enabled: boolean };
  /** `null` removes it. */
  federalState?: AccountingFederalState | null;
  /** Both together: month 1 to 12, day 1 to 31. */
  annualReturnsDue?: { month: number; day: number };
  datev?: {
    /** 4 to 7 digits; `null` removes it. */
    consultantNumber?: string | null;
    /** 1 to 5 digits; `null` removes it. */
    clientNumber?: string | null;
    /** 4 to 8. */
    accountLength?: number;
    /** 3 to 10 digits each. */
    accounts?: Partial<AccountingDatevAccounts>;
  };
  notifications?: {
    email?: boolean;
    /** An email address; `null` removes it. */
    emailTo?: string | null;
  };
}

/** The answer of `PATCH settings`: the version that was written. */
export interface AccountingSettingsChangeResult {
  validFrom: AccountingDay;
  settings: AccountingSettings;
}

// --- The two lists of options -------------------------------------------------

/** The lists the owner keeps besides the categories. */
export const ACCOUNTING_OPTION_LISTS = [
  "marketing_channel",
  "payment_method",
] as const;
export type AccountingOptionList = (typeof ACCOUNTING_OPTION_LISTS)[number];

/** One choice of a list: a marketing channel, a payment method. */
export interface AccountingOption {
  id: Id;
  name: string;
  /** `false`: switched off, no longer a choice for a new record. */
  active: boolean;
  sortOrder: number;
}

/** The limits of the option routes (the DTOs of the API). */
export const ACCOUNTING_OPTION_RULES = {
  nameMin: 2,
  nameMax: 80,
  sortOrderMax: 10_000,
} as const;

export interface AccountingOptionInput {
  /** 2 to 80 characters; once per list, whatever the letter case. */
  name: string;
}

/** Only the fields that are sent change. */
export interface AccountingOptionUpdate {
  name?: string;
  active?: boolean;
  /** A whole number, 0 to 10000. */
  sortOrder?: number;
}

export interface AccountingOptionResult {
  option: AccountingOption;
}

// --- Categories ---------------------------------------------------------------

/** What an amount under a category means to the books. */
export const ACCOUNTING_CLASSIFICATIONS = [
  "product_purchase",
  "cost_of_goods_sold",
  "operating_expense",
  "labour_expense",
  "marketing_expense",
  "delivery_expense",
  "supplier_service_expense",
  "packaging_expense",
  "administrative_expense",
  "payment_fee_expense",
  "asset_purchase",
  "tax_document",
  "supporting_document",
] as const;
export type AccountingClassification =
  (typeof ACCOUNTING_CLASSIFICATIONS)[number];

/** The sections of Tax & Accounting that show a record, by classification. */
export const ACCOUNTING_SECTIONS = [
  "purchases",
  "delivery",
  "supplier",
  "packaging",
  "marketing",
  "expenses",
  "tax",
  "supporting",
] as const;
export type AccountingSection = (typeof ACCOUNTING_SECTIONS)[number];

/**
 * How VAT is treated on a line.
 * `taxable`: VAT as the invoice states it, deductible in full.
 * `zero_rated`: taxable at 0 %. `exempt`: free of VAT by law.
 * `reverse_charge`: the supplier charged none; the business owes the VAT
 * itself and deducts it in the same return.
 * `non_deductible`: the VAT on the invoice cannot be deducted and is a cost.
 * `partially_deductible`: a part of it can.
 * `no_vat`: outside VAT altogether (wages, taxes, a small trader's invoice).
 */
export const ACCOUNTING_TREATMENTS = [
  "taxable",
  "zero_rated",
  "exempt",
  "reverse_charge",
  "non_deductible",
  "partially_deductible",
  "no_vat",
] as const;
export type AccountingTreatment = (typeof ACCOUNTING_TREATMENTS)[number];

/** A category as the rows of other lists carry it. */
export interface AccountingCategoryRef {
  id: Id;
  name: string;
  classification: AccountingClassification;
}

export interface AccountingSubcategory {
  id: Id;
  name: string;
  /** `false`: switched off, takes no new records; its records stay. */
  active: boolean;
  sortOrder: number;
  /** An account of its own in the chart; `null`: the account of the category. */
  accountCode: string | null;
}

export interface AccountingCategory {
  id: Id;
  name: string;
  description: string | null;
  classification: AccountingClassification;
  /** Where its records show besides the list of all documents. */
  sections: AccountingSection[];
  /** How VAT is treated on a line unless the line says otherwise. */
  defaultTreatment: AccountingTreatment;
  /** The usual VAT rate, in hundredths of a percent; `null`: none is assumed. */
  defaultVatRate: VatRate | null;
  /** The account of the chart the DATEV export books it on; `null`: none. */
  accountCode: string | null;
  /** `false`: switched off, takes no new records; its records keep counting. */
  active: boolean;
  sortOrder: number;
  /** The system books under it by itself: it can be renamed and switched off, not deleted. */
  system: boolean;
  /** `true` when the owner created it; `false` on the ones the books start with. */
  custom: boolean;
  /** In their order. */
  subcategories: AccountingSubcategory[];
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** What the forms of a category can choose from, as `GET categories` lists it. */
export interface AccountingCategoryOptions {
  classifications: {
    key: AccountingClassification;
    sections: AccountingSection[];
  }[];
  sections: AccountingSection[];
  treatments: AccountingTreatment[];
}

/** `GET categories`: all of them in the owner's order, no pages. */
export interface AccountingCategoryList {
  items: AccountingCategory[];
  options: AccountingCategoryOptions;
}

export interface AccountingCategoryQuery {
  /** `true`: only the categories that take new records. */
  activeOnly?: boolean;
}

/** The limits of the category routes (the DTOs of the API). */
export const ACCOUNTING_CATEGORY_RULES = {
  nameMin: 2,
  nameMax: 80,
  descriptionMax: 500,
  /** `defaultVatRate`, in hundredths of a percent. */
  vatRateMax: 10_000,
  accountCode: /^[0-9]{3,10}$/,
  /** Names of first subcategories in one `POST categories`. */
  subcategoriesMax: 50,
  /** `sortOrder` of a subcategory. */
  sortOrderMax: 10_000,
  /** Ids in one `PUT categories/order`. */
  orderMax: 500,
} as const;

/** `POST categories`. A new category goes to the end of the list. */
export interface AccountingCategoryInput {
  /** 2 to 80 characters; once among the categories, whatever the letter case. */
  name: string;
  /** At most 500 characters. */
  description?: string;
  classification: AccountingClassification;
  /** Left out: `taxable`. */
  defaultTreatment?: AccountingTreatment;
  /** A whole number of hundredths of a percent, 0 to 10000. */
  defaultVatRate?: VatRate;
  /** 3 to 10 digits. */
  accountCode?: string;
  /** Names of the first subcategories: at most 50, each at most 80 characters. */
  subcategories?: string[];
}

/** `PATCH categories/{id}`: only the fields that are sent change. */
export interface AccountingCategoryUpdate {
  name?: string;
  /** `null` removes it. */
  description?: string | null;
  classification?: AccountingClassification;
  defaultTreatment?: AccountingTreatment;
  /** `null` removes it. */
  defaultVatRate?: VatRate | null;
  /** `null` removes it. */
  accountCode?: string | null;
}

/** `PUT categories/order`: 1 to 500 ids. Categories left out follow in the order they had. */
export interface AccountingCategoryOrderInput {
  ids: Id[];
}

export interface AccountingSubcategoryInput {
  /** 2 to 80 characters; once within its category, whatever the letter case. */
  name: string;
}

/** Only the fields that are sent change. */
export interface AccountingSubcategoryUpdate {
  name?: string;
  /** 3 to 10 digits; `null` goes back to the account of the category. */
  accountCode?: string | null;
  /** A whole number, 0 to 10000. */
  sortOrder?: number;
}

/** The answer of every change of a category or of one of its subcategories. */
export interface AccountingCategoryResult {
  category: AccountingCategory;
}
