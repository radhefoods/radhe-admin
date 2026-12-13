// Section 38: Tax & Accounting, who gets in and what the books are kept by
// (docs/reference/backend/tax-accounting.md, sections 1 to 3): access and
// its requests, the history of changes, the settings with the day each
// version counts from, the two lists of options, and the categories with
// their subcategories. The categories and options start as the API's own
// defaults do, plus what the owner of the demo made of them.

import { z } from "zod";
import type {
  AccountingAccess,
  AccountingAccessOverview,
  AccountingAccessRequest,
  AccountingAccessRequestResult,
  AccountingAccessRequestStatus,
  AccountingAdviser,
  AccountingAdviserResult,
  AccountingAuditAuthorization,
  AccountingAuditEntry,
  AccountingCategory,
  AccountingCategoryList,
  AccountingCategoryResult,
  AccountingChart,
  AccountingClassification,
  AccountingDatevAccounts,
  AccountingGrant,
  AccountingGrantablePermission,
  AccountingOption,
  AccountingOptionList,
  AccountingOptionResult,
  AccountingPermission,
  AccountingSection,
  AccountingSettings,
  AccountingSettingsChangeResult,
  AccountingSettingsVersion,
  AccountingSettingsView,
  AccountingSubcategory,
  AccountingTreatment,
  CursorResult,
  ListResult,
} from "../../src/lib/api/types/index.ts";
import {
  ACCOUNTING_ACCESS_DECISIONS,
  ACCOUNTING_ACCESS_REQUEST_STATUSES,
  ACCOUNTING_ACCESS_RULES,
  ACCOUNTING_AUDIT_ACTOR_ROLES,
  ACCOUNTING_CATEGORY_RULES,
  ACCOUNTING_CHARTS,
  ACCOUNTING_CLASSIFICATIONS,
  ACCOUNTING_COST_OF_GOODS_METHODS,
  ACCOUNTING_FEDERAL_STATES,
  ACCOUNTING_INVENTORY_OWNERSHIPS,
  ACCOUNTING_METHODS,
  ACCOUNTING_OPTION_LISTS,
  ACCOUNTING_OPTION_RULES,
  ACCOUNTING_PAYMENT_FEE_SOURCES,
  ACCOUNTING_SECTIONS,
  ACCOUNTING_SETTINGS_RULES,
  ACCOUNTING_TREATMENTS,
  ACCOUNTING_VAT_FILING_FREQUENCIES,
  ACCOUNTING_VAT_METHODS,
} from "../../src/lib/api/types/accounting-setup.ts";
import type { AdminRecord, Db } from "../db.ts";
import {
  boolParam,
  enumParam,
  fail,
  idParam,
  json,
  newId,
  noContent,
  validationFailed,
  zId,
} from "../http.ts";
import type { Ctx, Router } from "../router.ts";
import { DEMO_ADMINS } from "../seed.ts";
import { DAY, berlinDay, iso } from "../time.ts";
import {
  ADVISER_ROLE_KEY,
  GRANTABLE,
  activeGrants,
  cursorRows,
  guard,
  idsFrom,
  onlyParams,
  record,
  roleKeyOf,
} from "./core.ts";

/** A choice as stored: the list it belongs to is not part of the answer. */
export interface AccountingOptionRecord extends AccountingOption {
  list: AccountingOptionList;
}

/** A request as stored: the tax adviser is named on reading. */
interface AccessRequestRecord {
  id: string;
  adviserId: string;
  permissions: AccountingGrantablePermission[];
  reason: string | null;
  status: AccountingAccessRequestStatus;
  grantedPermissions: AccountingGrantablePermission[];
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
}

export interface SetupState {
  /** By admin id, ended grants included: `activeGrants` of core.ts leaves those out. */
  grants: Record<string, AccountingGrant[]>;
  /** Newest first. */
  requests: AccessRequestRecord[];
  /** Newest first; `record` of core.ts adds to it. */
  audit: AccountingAuditEntry[];
  /** The newest `validFrom` first. */
  versions: AccountingSettingsVersion[];
  /** Both lists; `list` says which. */
  options: AccountingOptionRecord[];
  /** In the owner's order, as `GET categories` lists them. */
  categories: AccountingCategory[];
  /** The clock of the last request to this part: "today" for `settingsOn` without a day. */
  seenAt: number;
}

// --- Small helpers -------------------------------------------------------------

type Plain = Record<string, unknown>;

const isPlain = (value: unknown): value is Plain =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Lays `changes` over `base`, group by group; `undefined` changes nothing. */
function merge<T>(base: T, changes: unknown): T {
  if (!isPlain(base) || !isPlain(changes)) {
    return (changes === undefined ? base : changes) as T;
  }
  const merged: Plain = { ...base };
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    merged[key] = merge(base[key], value);
  }
  return merged as T;
}

/** `{ tradeTax: { multiplier } }` as `{ "tradeTax/multiplier": … }`, as the history keeps settings. */
function flatten(value: unknown, prefix = ""): Plain {
  if (!isPlain(value)) return { [prefix]: value };
  return Object.entries(value).reduce<Plain>(
    (flat, [key, item]) => ({
      ...flat,
      ...flatten(item, prefix ? `${prefix}/${key}` : key),
    }),
    {},
  );
}

/** Only what differs between two flat records. */
function changed(before: Plain, after: Plain): { before: Plain; after: Plain } {
  const was: Plain = {};
  const is: Plain = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      was[key] = before[key] ?? null;
      is[key] = after[key] ?? null;
    }
  }
  return { before: was, after: is };
}

/** Whether an id is written anywhere in a part of the books. */
function refers(value: unknown, id: string, seen = new Set<object>()): boolean {
  if (typeof value === "string") return value === id;
  if (
    value === null ||
    typeof value !== "object" ||
    ArrayBuffer.isView(value)
  ) {
    return false;
  }
  if (seen.has(value)) return false;
  seen.add(value);
  const entries: unknown[] =
    value instanceof Map
      ? [...value.values()]
      : Array.isArray(value)
        ? value
        : Object.values(value);
  return entries.some((entry) => refers(entry, id, seen));
}

/** Whether a document, a movement, a campaign or an entry names the record. */
function inUse(db: Db, id: string): boolean {
  const { documents, money, figures, closing } = db.accounting;
  return [documents, money, figures, closing].some((part) => refers(part, id));
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isCalendarDay(value: string): boolean {
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1));
  return date.getUTCMonth() === (m ?? 1) - 1 && date.getUTCDate() === d;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The guard of every route here; it also keeps the clock for `settingsOn`. */
function enter(ctx: Ctx, permission: AccountingPermission): AccountingAccess {
  const access = guard(ctx, permission);
  ctx.db.accounting.setup.seenAt = ctx.now;
  return access;
}

// --- Access --------------------------------------------------------------------

const advisersOf = (db: Db) =>
  db.admins.filter((admin) => roleKeyOf(db, admin) === ADVISER_ROLE_KEY);

function adviserOf(db: Db, adminId: string): AdminRecord {
  const admin = advisersOf(db).find((entry) => entry.id === adminId);
  if (!admin) {
    throw fail(
      404,
      "ACCOUNTING_ADVISER_NOT_FOUND",
      "No tax adviser with this id. Permissions go to accounts with the role Steuerberater.",
    );
  }
  return admin;
}

const adviserView = (
  db: Db,
  admin: AdminRecord,
  now: number,
): AccountingAdviser => ({
  id: admin.id,
  name: admin.name,
  email: admin.email,
  status: admin.status,
  mfaEnabled: admin.totpSecret !== null,
  lastLoginAt: admin.lastLoginAt,
  grants: activeGrants(db, admin.id, now),
});

function requestView(
  db: Db,
  request: AccessRequestRecord,
): AccountingAccessRequest {
  const admin = db.admins.find((entry) => entry.id === request.adviserId);
  return {
    id: request.id,
    adviser: {
      id: request.adviserId,
      name: admin?.name ?? null,
      email: admin?.email ?? null,
    },
    permissions: request.permissions,
    reason: request.reason,
    status: request.status,
    grantedPermissions: request.grantedPermissions,
    decidedAt: request.decidedAt,
    decisionNote: request.decisionNote,
    createdAt: request.createdAt,
  };
}

/** Stores the grants of a tax adviser and writes the change into the history. */
function writeGrants(
  ctx: Ctx,
  adviser: AdminRecord,
  before: AccountingGrant[],
  next: AccountingGrant[],
  action: string,
): AccountingAdviser {
  ctx.db.accounting.setup.grants[adviser.id] = next;
  record(ctx, {
    action,
    entityType: "adviser",
    entityId: adviser.id,
    label: adviser.name,
    before: { permissions: before.map((grant) => grant.permission).sort() },
    after: { permissions: next.map((grant) => grant.permission).sort() },
    permission: "accounting.access",
  });
  return adviserView(ctx.db, adviser, ctx.now);
}

const zGrantable = z.enum(GRANTABLE);
const zMoment = z
  .string()
  .refine(
    (value) => !Number.isNaN(Date.parse(value)),
    "must be a Date instance",
  );
/** A list of permissions, each once. */
const zPermissions = (min: number) =>
  z
    .array(zGrantable)
    .min(min)
    .refine(
      (list) => new Set(list).size === list.length,
      "All permissions's elements must be unique",
    );

const grantsBody = z.strictObject({
  grants: z
    .array(
      z.strictObject({
        permission: zGrantable,
        expiresAt: zMoment.optional(),
        note: z.string().max(ACCOUNTING_ACCESS_RULES.grantNoteMax).optional(),
      }),
    )
    .max(ACCOUNTING_ACCESS_RULES.grantsMax),
});

const requestBody = z.strictObject({
  permissions: zPermissions(1),
  reason: z.string().max(ACCOUNTING_ACCESS_RULES.requestReasonMax).optional(),
});

const decisionBody = z.strictObject({
  decision: z.enum(ACCOUNTING_ACCESS_DECISIONS),
  permissions: zPermissions(0).optional(),
  expiresAt: zMoment.optional(),
  note: z.string().max(ACCOUNTING_ACCESS_RULES.decisionNoteMax).optional(),
});

// --- Settings ------------------------------------------------------------------

const DATEV_ACCOUNTS: Record<AccountingChart, AccountingDatevAccounts> = {
  skr03: {
    revenueStandard: "8400",
    revenueReduced: "8300",
    revenueExempt: "8120",
    bank: "1200",
    cash: "1000",
    transit: "1360",
    receivables: "1400",
    payables: "1600",
    privateContribution: "1890",
    privateWithdrawal: "1800",
    paymentFees: "4970",
    otherExpenses: "4900",
    vatPayments: "1780",
    tradeTax: "4320",
  },
  skr04: {
    revenueStandard: "4400",
    revenueReduced: "4300",
    revenueExempt: "4120",
    bank: "1800",
    cash: "1600",
    transit: "1460",
    receivables: "1200",
    payables: "3300",
    privateContribution: "2180",
    privateWithdrawal: "2100",
    paymentFees: "6855",
    otherExpenses: "6300",
    vatPayments: "3820",
    tradeTax: "7610",
  },
};

/** What the API starts with; a version keeps what the owner changed of it. */
const DEFAULT_SETTINGS: AccountingSettings = {
  businessType: "einzelunternehmen",
  currency: "EUR",
  financialYearStartMonth: 1,
  accountingMethod: "euer",
  vatMethod: "ist",
  vatFilingFrequency: "quarterly",
  vatPermanentExtension: false,
  vatRates: { standard: 1900, reduced: 700 },
  chart: "skr03",
  tradeTax: {
    allowance: 2_450_000,
    baseRate: 350,
    multiplier: 430,
    municipality: null,
  },
  deliveryVatAllocation: "proportional_net",
  inventoryValuation: "buying_price",
  inventoryOwnership: "supplier",
  costOfGoods: "order_costs",
  paymentFees: "from_orders",
  extraction: { enabled: true },
  federalState: null,
  annualReturnsDue: { month: 7, day: 31 },
  datev: {
    consultantNumber: null,
    clientNumber: null,
    accountLength: 4,
    accounts: { ...DATEV_ACCOUNTS.skr03 },
  },
  notifications: { email: false, emailTo: null },
};

/**
 * The settings valid on a day. Left out: today, by the clock of the last
 * request to this part (the day of seeding before any). A caller that has
 * `ctx.now` passes `berlinDay(ctx.now)`.
 */
export function settingsOn(db: Db, day?: string): AccountingSettings {
  const setup = db.accounting.setup;
  const on = day ?? berlinDay(setup.seenAt);
  const version = setup.versions.find((entry) => entry.validFrom <= on);
  return structuredClone(version?.settings ?? DEFAULT_SETTINGS);
}

const RULES = ACCOUNTING_SETTINGS_RULES;
const zRate = z.number().int().min(0).max(RULES.rateMax);
const zAccount = z.string().regex(RULES.account).optional();

const settingsBody = z.strictObject({
  validFrom: z
    .string()
    .regex(DAY_PATTERN, "validFrom must be YYYY-MM-DD")
    .optional(),
  note: z.string().max(RULES.noteMax).optional(),
  financialYearStartMonth: z.number().int().min(1).max(12).optional(),
  accountingMethod: z.enum(ACCOUNTING_METHODS).optional(),
  vatMethod: z.enum(ACCOUNTING_VAT_METHODS).optional(),
  vatFilingFrequency: z.enum(ACCOUNTING_VAT_FILING_FREQUENCIES).optional(),
  vatPermanentExtension: z.boolean().optional(),
  vatRates: z
    .strictObject({ standard: zRate.optional(), reduced: zRate.optional() })
    .optional(),
  chart: z.enum(ACCOUNTING_CHARTS).optional(),
  tradeTax: z
    .strictObject({
      allowance: z.number().int().min(0).max(RULES.allowanceMax).optional(),
      baseRate: zRate.optional(),
      multiplier: z.number().int().min(0).max(RULES.multiplierMax).optional(),
      municipality: z.string().max(RULES.municipalityMax).nullable().optional(),
    })
    .optional(),
  costOfGoods: z.enum(ACCOUNTING_COST_OF_GOODS_METHODS).optional(),
  inventoryOwnership: z.enum(ACCOUNTING_INVENTORY_OWNERSHIPS).optional(),
  paymentFees: z.enum(ACCOUNTING_PAYMENT_FEE_SOURCES).optional(),
  extraction: z.strictObject({ enabled: z.boolean() }).optional(),
  federalState: z.enum(ACCOUNTING_FEDERAL_STATES).nullable().optional(),
  annualReturnsDue: z
    .strictObject({
      month: z.number().int().min(1).max(12),
      day: z.number().int().min(1).max(31),
    })
    .optional(),
  datev: z
    .strictObject({
      consultantNumber: z
        .string()
        .regex(RULES.consultantNumber)
        .nullable()
        .optional(),
      clientNumber: z.string().regex(RULES.clientNumber).nullable().optional(),
      accountLength: z
        .number()
        .int()
        .min(RULES.accountLengthMin)
        .max(RULES.accountLengthMax)
        .optional(),
      accounts: z
        .strictObject({
          revenueStandard: zAccount,
          revenueReduced: zAccount,
          revenueExempt: zAccount,
          bank: zAccount,
          cash: zAccount,
          transit: zAccount,
          receivables: zAccount,
          payables: zAccount,
          privateContribution: zAccount,
          privateWithdrawal: zAccount,
          paymentFees: zAccount,
          otherExpenses: zAccount,
          vatPayments: zAccount,
          tradeTax: zAccount,
        })
        .optional(),
    })
    .optional(),
  notifications: z
    .strictObject({
      email: z.boolean().optional(),
      emailTo: z
        .string()
        .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "emailTo must be an email")
        .nullable()
        .optional(),
    })
    .optional(),
});

// --- Options -------------------------------------------------------------------

function listOf(ctx: Ctx): AccountingOptionList {
  const list = ctx.params.list ?? "";
  if (!(ACCOUNTING_OPTION_LISTS as readonly string[]).includes(list)) {
    throw fail(
      400,
      "VALIDATION_FAILED",
      `The list is one of: ${ACCOUNTING_OPTION_LISTS.join(", ")}.`,
    );
  }
  return list as AccountingOptionList;
}

const optionsOf = (db: Db, list: AccountingOptionList) =>
  db.accounting.setup.options
    .filter((option) => option.list === list)
    .sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : 1));

function optionOf(
  db: Db,
  list: AccountingOptionList,
  id: string,
): AccountingOptionRecord {
  const option = db.accounting.setup.options.find(
    (entry) => entry.id === id && entry.list === list,
  );
  if (!option) {
    throw fail(
      404,
      "ACCOUNTING_OPTION_NOT_FOUND",
      "No such entry in this list.",
    );
  }
  return option;
}

function assertOptionName(
  db: Db,
  list: AccountingOptionList,
  name: string,
  except?: string,
): void {
  if (
    optionsOf(db, list).some(
      (option) => option.id !== except && sameName(option.name, name),
    )
  ) {
    throw fail(
      409,
      "ACCOUNTING_OPTION_NAME_TAKEN",
      `"${name}" is in this list already.`,
    );
  }
}

const optionView = (option: AccountingOptionRecord): AccountingOption => ({
  id: option.id,
  name: option.name,
  active: option.active,
  sortOrder: option.sortOrder,
});

const zOptionName = z
  .string()
  .min(ACCOUNTING_OPTION_RULES.nameMin)
  .max(ACCOUNTING_OPTION_RULES.nameMax);

const optionBody = z.strictObject({ name: zOptionName });
const optionUpdateBody = z.strictObject({
  name: zOptionName.optional(),
  active: z.boolean().optional(),
  sortOrder: z
    .number()
    .int()
    .min(0)
    .max(ACCOUNTING_OPTION_RULES.sortOrderMax)
    .optional(),
});

// --- Categories ----------------------------------------------------------------

/** Where a record shows besides the list of all documents. */
function sectionsOf(
  classification: AccountingClassification,
): AccountingSection[] {
  switch (classification) {
    case "product_purchase":
    case "cost_of_goods_sold":
      return ["purchases", "supplier", "expenses"];
    case "delivery_expense":
      return ["delivery", "expenses"];
    case "supplier_service_expense":
      return ["supplier", "expenses"];
    case "packaging_expense":
      return ["packaging", "expenses"];
    case "marketing_expense":
      return ["marketing", "expenses"];
    case "tax_document":
      return ["tax"];
    case "supporting_document":
      return ["supporting"];
    default:
      return ["expenses"];
  }
}

function categoryOf(db: Db, id: string): AccountingCategory {
  const category = db.accounting.setup.categories.find(
    (entry) => entry.id === id,
  );
  if (!category) {
    throw fail(404, "ACCOUNTING_CATEGORY_NOT_FOUND", "Category not found.");
  }
  return category;
}

function subcategoryOf(
  category: AccountingCategory,
  id: string,
): AccountingSubcategory {
  const subcategory = category.subcategories.find((entry) => entry.id === id);
  if (!subcategory) {
    throw fail(
      404,
      "ACCOUNTING_SUBCATEGORY_NOT_FOUND",
      `The category "${category.name}" has no such subcategory.`,
    );
  }
  return subcategory;
}

function assertCategoryName(db: Db, name: string, except?: string): void {
  if (
    db.accounting.setup.categories.some(
      (category) => category.id !== except && sameName(category.name, name),
    )
  ) {
    throw fail(
      409,
      "ACCOUNTING_CATEGORY_NAME_TAKEN",
      `A category named "${name}" exists already.`,
    );
  }
}

function assertSubcategoryName(
  category: AccountingCategory,
  name: string,
  except?: string,
): void {
  if (
    category.subcategories.some(
      (item) => item.id !== except && sameName(item.name, name),
    )
  ) {
    throw fail(
      409,
      "ACCOUNTING_CATEGORY_NAME_TAKEN",
      `"${category.name}" has a subcategory named "${name}" already.`,
    );
  }
}

/** What the history keeps of a category. */
const summary = (category: AccountingCategory): Plain => ({
  name: category.name,
  description: category.description,
  classification: category.classification,
  defaultTreatment: category.defaultTreatment,
  defaultVatRate: category.defaultVatRate,
  accountCode: category.accountCode,
  sortOrder: category.sortOrder,
});

const inOrder = <T extends { id: string; sortOrder: number }>(rows: T[]): T[] =>
  rows.sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : 1));

function categoryAnswer(category: AccountingCategory, status = 200): Response {
  const body: AccountingCategoryResult = { category };
  return json(body, status);
}

const CATEGORY = ACCOUNTING_CATEGORY_RULES;
const zCategoryName = z.string().min(CATEGORY.nameMin).max(CATEGORY.nameMax);
const zAccountCode = z
  .string()
  .regex(CATEGORY.accountCode, "accountCode is 3 to 10 digits");
const zVatRate = z.number().int().min(0).max(CATEGORY.vatRateMax);
const zSortOrder = z.number().int().min(0).max(CATEGORY.sortOrderMax);

const categoryBody = z.strictObject({
  name: zCategoryName,
  description: z.string().max(CATEGORY.descriptionMax).optional(),
  classification: z.enum(ACCOUNTING_CLASSIFICATIONS),
  defaultTreatment: z.enum(ACCOUNTING_TREATMENTS).optional(),
  defaultVatRate: zVatRate.optional(),
  accountCode: zAccountCode.optional(),
  subcategories: z
    .array(z.string().max(CATEGORY.nameMax))
    .max(CATEGORY.subcategoriesMax)
    .optional(),
});

const categoryUpdateBody = z.strictObject({
  name: zCategoryName.optional(),
  description: z.string().max(CATEGORY.descriptionMax).nullable().optional(),
  classification: z.enum(ACCOUNTING_CLASSIFICATIONS).optional(),
  defaultTreatment: z.enum(ACCOUNTING_TREATMENTS).optional(),
  defaultVatRate: zVatRate.nullable().optional(),
  accountCode: zAccountCode.nullable().optional(),
});

const orderBody = z.strictObject({
  ids: z.array(zId).min(1).max(CATEGORY.orderMax),
});

const subcategoryBody = z.strictObject({ name: zCategoryName });
const subcategoryUpdateBody = z.strictObject({
  name: zCategoryName.optional(),
  accountCode: zAccountCode.nullable().optional(),
  sortOrder: zSortOrder.optional(),
});

// --- Demo data -----------------------------------------------------------------

interface CategorySeed {
  name: string;
  description: string;
  classification: AccountingClassification;
  treatment?: AccountingTreatment;
  vatRate?: number;
  account?: string;
  subs: string[];
  system?: true;
  custom?: true;
  off?: true;
}

/** The 17 categories the API starts with (accounts of SKR03), and one of the owner's. */
const CATEGORY_SEEDS: CategorySeed[] = [
  {
    name: "Product Purchases",
    description: "Goods bought to be sold.",
    classification: "product_purchase",
    vatRate: 700,
    account: "3200",
    subs: ["Wholesale groceries", "Merchandise"],
    system: true,
  },
  {
    name: "Delivery",
    description: "What carriers charge for shipping orders and returns.",
    classification: "delivery_expense",
    vatRate: 1900,
    account: "4730",
    subs: ["DHL", "DPD", "GLS", "UPS", "Return shipping"],
  },
  {
    name: "Supplier Services",
    description: "Fulfilment, handling and other charges of suppliers.",
    classification: "supplier_service_expense",
    vatRate: 1900,
    account: "3100",
    subs: ["Fulfilment", "Handling", "Supplier charges"],
  },
  {
    name: "Packaging",
    description: "Cartons, labels, tape and other packing material.",
    classification: "packaging_expense",
    vatRate: 1900,
    account: "4710",
    subs: ["Cartons", "Labels", "Tape"],
  },
  {
    name: "Marketing",
    description: "Advertising and promotion.",
    classification: "marketing_expense",
    vatRate: 1900,
    account: "4600",
    subs: ["Google Ads", "Meta Ads", "Influencers", "Flyers"],
  },
  {
    name: "Payment Processing",
    description: "Fees of payment providers.",
    classification: "payment_fee_expense",
    treatment: "exempt",
    account: "4970",
    subs: ["Stripe", "PayPal"],
    system: true,
  },
  {
    name: "Software & IT",
    description: "Hosting, domains and subscriptions.",
    classification: "administrative_expense",
    vatRate: 1900,
    account: "4964",
    subs: ["Hosting", "Domains", "Subscriptions"],
  },
  {
    name: "Rent & Utilities",
    description: "Warehouse, office, electricity and internet.",
    classification: "operating_expense",
    vatRate: 1900,
    account: "4210",
    subs: ["Warehouse", "Office", "Electricity", "Internet"],
  },
  {
    name: "Professional Services",
    description: "Tax adviser and legal services.",
    classification: "administrative_expense",
    vatRate: 1900,
    account: "4950",
    subs: ["Steuerberater", "Legal services", "Jahresabschluss"],
  },
  {
    name: "Labour Costs",
    description: "Wages and what is paid for work.",
    classification: "labour_expense",
    treatment: "no_vat",
    account: "4120",
    subs: [
      "Packing labour",
      "Warehouse labour",
      "Salaries",
      "Temporary workers",
    ],
  },
  {
    name: "Transportation",
    description: "Fuel, vehicle rental and transport services.",
    classification: "operating_expense",
    vatRate: 1900,
    account: "4500",
    subs: ["Fuel", "Vehicle rental", "Transportation services"],
    off: true,
  },
  {
    name: "Insurance",
    description: "Insurance of the business.",
    classification: "operating_expense",
    treatment: "exempt",
    account: "4360",
    subs: ["Business insurance"],
  },
  {
    name: "Banking",
    description: "Fees of the bank.",
    classification: "administrative_expense",
    treatment: "exempt",
    account: "4970",
    subs: ["Bank fees"],
  },
  {
    name: "Equipment",
    description:
      "Things bought to be used for years. Not an expense of the month: the tax adviser writes them off.",
    classification: "asset_purchase",
    vatRate: 1900,
    account: "0420",
    subs: ["Business equipment purchases"],
  },
  {
    name: "Other Business Expenses",
    description: "What fits nowhere else.",
    classification: "operating_expense",
    vatRate: 1900,
    account: "4980",
    subs: ["Miscellaneous expenses"],
  },
  {
    name: "Business Tax Documents",
    description:
      "Notices and confirmations of the tax office. Kept, not booked.",
    classification: "tax_document",
    treatment: "no_vat",
    subs: ["Finanzamt notices", "Tax confirmations"],
  },
  {
    name: "Other Documents",
    description:
      "Bank statements and other supporting records. Kept, not booked.",
    classification: "supporting_document",
    treatment: "no_vat",
    subs: ["Bank statements", "Supporting records"],
  },
  {
    name: "Wareneinsatz Direktimport",
    description:
      "Cost of the goods imported directly, entered as cost of goods: buying price, sea freight and customs.",
    classification: "cost_of_goods_sold",
    vatRate: 700,
    account: "3400",
    subs: ["Seefracht", "Zoll & Einfuhrabgaben"],
    custom: true,
  },
];

const SUBCATEGORIES_OFF = new Set(["UPS", "Flyers"]);
const SUBCATEGORY_ACCOUNTS: Record<string, string> = {
  Electricity: "4240",
  Internet: "4925",
  Jahresabschluss: "4957",
};

const OPTION_SEEDS: Record<AccountingOptionList, string[]> = {
  marketing_channel: [
    "Google Ads",
    "Facebook Ads",
    "Instagram Ads",
    "TikTok Ads",
    "Influencer marketing",
    "Affiliate marketing",
    "Email marketing",
    "WhatsApp marketing",
    "Printed flyers",
    "Sponsorships",
    "Promotional campaigns",
    "Other marketing channels",
    "Wochenmarkt",
  ],
  payment_method: [
    "Bank transfer",
    "Stripe",
    "PayPal",
    "Cash",
    "Card",
    "Direct debit",
  ],
};
const OPTIONS_OFF = new Set(["TikTok Ads", "Sponsorships", "Direct debit"]);

const NO_ADMIN = "000000000000000000000000";

export function seedSetup(db: Db, now: number): SetupState {
  const byEmail = (email: string) =>
    db.admins.find((admin) => admin.email === email);
  const owner = byEmail(DEMO_ADMINS.owner.email);
  const adviser = byEmail(DEMO_ADMINS.adviser.email);
  const kanzlei = byEmail(DEMO_ADMINS.adviserGranted.email);
  const ownerId = owner?.id ?? NO_ADMIN;
  const ago = (days: number) => now - days * DAY;
  const year = Number(berlinDay(now).slice(0, 4));
  const start = ago(330);
  const nextId = idsFrom(start);

  // --- Categories and options ---------------------------------------------------
  const changedLater: Record<string, number> = {
    "Wareneinsatz Direktimport": 200,
    Transportation: 80,
    "Other Business Expenses": 33,
    "Professional Services": 21,
    Delivery: 5,
  };
  const categories = CATEGORY_SEEDS.map(
    (seed, sortOrder): AccountingCategory => {
      const created = seed.custom ? ago(200) : start;
      return {
        id: seed.custom ? newId(created) : nextId(),
        name: seed.name,
        description: seed.description,
        classification: seed.classification,
        sections: sectionsOf(seed.classification),
        defaultTreatment: seed.treatment ?? "taxable",
        defaultVatRate: seed.vatRate ?? null,
        accountCode: seed.account ?? null,
        active: !seed.off,
        sortOrder,
        system: Boolean(seed.system),
        custom: Boolean(seed.custom),
        subcategories: seed.subs.map((name, order) => ({
          id: nextId(),
          name,
          active: !SUBCATEGORIES_OFF.has(name),
          sortOrder: order,
          accountCode: SUBCATEGORY_ACCOUNTS[name] ?? null,
        })),
        createdAt: iso(created),
        updatedAt: iso(ago(changedLater[seed.name] ?? 330)),
      };
    },
  );
  const named = (name: string) =>
    categories.find((category) => category.name === name);

  const options = ACCOUNTING_OPTION_LISTS.flatMap((list) =>
    OPTION_SEEDS[list].map((name, sortOrder): AccountingOptionRecord => ({
      id: name === "Wochenmarkt" ? newId(ago(150)) : nextId(),
      list,
      name,
      active: !OPTIONS_OFF.has(name),
      sortOrder,
    })),
  );

  // --- Settings: last year, this year, and the Hebesatz of next year --------------
  const first = merge(DEFAULT_SETTINGS, {
    tradeTax: { multiplier: 440, municipality: "Düsseldorf" },
    federalState: "NW",
    datev: { consultantNumber: "284511" },
    notifications: { email: true, emailTo: DEMO_ADMINS.owner.email },
  });
  const second = merge(first, {
    vatPermanentExtension: true,
    datev: { clientNumber: "10432" },
  });
  const third = merge(second, { tradeTax: { multiplier: 452 } });
  const version = (
    validFrom: string,
    daysAgo: number,
    note: string,
    settings: AccountingSettings,
  ): AccountingSettingsVersion => ({
    id: newId(ago(daysAgo)),
    validFrom,
    note,
    updatedBy: ownerId,
    updatedAt: iso(ago(daysAgo)),
    settings,
  });
  const versions = [
    version(
      `${year + 1}-01-01`,
      9,
      "The city raises the Hebesatz from next year.",
      third,
    ),
    version(
      `${year}-01-01`,
      325,
      "Dauerfristverlängerung granted; client number of the Kanzlei.",
      second,
    ),
    version(
      `${year - 1}-01-01`,
      330,
      "First set-up of the books with the tax adviser.",
      first,
    ),
  ];

  // --- Grants and requests --------------------------------------------------------
  const grant = (
    permission: AccountingGrantablePermission,
    daysAgo: number,
    endsInDays: number | null,
    note: string | null,
  ): AccountingGrant => ({
    permission,
    grantedBy: ownerId,
    grantedAt: iso(ago(daysAgo)),
    expiresAt: endsInDays === null ? null : iso(now + endsInDays * DAY),
    note,
  });
  const editGrant = grant(
    "accounting.categories_edit",
    95,
    null,
    "Keeps the accounts of the categories.",
  );
  const createGrant = grant("accounting.categories_create", 95, null, null);
  const approvedNote =
    "Correcting and commenting until the annual accounts are done. Approving stays with me.";
  const grants: Record<string, AccountingGrant[]> = {};
  if (kanzlei) {
    grants[kanzlei.id] = [
      editGrant,
      createGrant,
      // Ended ten days ago: no longer answered, no longer counted.
      grant(
        "accounting.classify",
        95,
        -10,
        "For the clean-up of the third quarter.",
      ),
      grant("accounting.correct", 40, 45, approvedNote),
      grant("accounting.comment", 40, 45, approvedNote),
    ];
  }

  const requests: AccessRequestRecord[] = [];
  if (adviser) {
    requests.push({
      id: newId(ago(1)),
      adviserId: adviser.id,
      permissions: ["accounting.upload", "accounting.comment"],
      reason:
        "I would like to upload the notices of the Finanzamt myself and leave questions on the documents.",
      status: "pending",
      grantedPermissions: [],
      decidedAt: null,
      decisionNote: null,
      createdAt: iso(ago(1)),
    });
  }
  if (kanzlei) {
    requests.push(
      {
        id: newId(ago(42)),
        adviserId: kanzlei.id,
        permissions: [
          "accounting.correct",
          "accounting.comment",
          "accounting.approve",
        ],
        reason:
          "For preparing the annual accounts: fixing invoice fields and asking back.",
        status: "approved",
        grantedPermissions: ["accounting.correct", "accounting.comment"],
        decidedAt: iso(ago(40)),
        decisionNote: approvedNote,
        createdAt: iso(ago(42)),
      },
      {
        id: newId(ago(64)),
        adviserId: kanzlei.id,
        permissions: ["accounting.close", "accounting.reopen"],
        reason: "To close the months of the first half of the year for you.",
        status: "declined",
        grantedPermissions: [],
        decidedAt: iso(ago(62)),
        decisionNote: "Closing a month stays with me for now.",
        createdAt: iso(ago(64)),
      },
    );
  }

  // --- The history, oldest first; each call puts its entry on top -----------------
  const audit: AccountingAuditEntry[] = [];
  const log = (
    daysAgo: number,
    who: AdminRecord | null | undefined,
    entry: Pick<AccountingAuditEntry, "action" | "entityType" | "entityId"> &
      Partial<
        Pick<AccountingAuditEntry, "label" | "before" | "after" | "note">
      >,
    authorization: AccountingAuditAuthorization | null = null,
  ): void => {
    if (who === undefined) return;
    const at = ago(daysAgo);
    audit.unshift({
      id: newId(at),
      at: iso(at),
      actor: who
        ? {
            id: who.id,
            name: who.name,
            role: authorization ? "steuerberater" : "owner",
          }
        : { id: null, name: null, role: "system" },
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      label: entry.label ?? null,
      before: entry.before ?? null,
      after: entry.after ?? null,
      authorization,
      note: entry.note ?? null,
    });
  };
  const under = (
    permission: AccountingPermission,
    given: AccountingGrant | null,
  ): AccountingAuditAuthorization => ({
    permission,
    grantedBy: given
      ? { id: given.grantedBy, name: owner?.name ?? null }
      : null,
    grantedAt: given?.grantedAt ?? null,
  });
  const settingsEntry = (
    index: number,
    before: AccountingSettings,
  ): Parameters<typeof log>[2] => {
    const entry = versions[index];
    return {
      action: "settings.change",
      entityType: "settings",
      entityId: entry?.validFrom ?? "",
      label: `Settings from ${entry?.validFrom ?? ""}`,
      ...changed(flatten(before), flatten(entry?.settings)),
      note: entry?.note ?? null,
    };
  };
  const firstGrants = [
    "accounting.categories_create",
    "accounting.categories_edit",
    "accounting.classify",
  ];
  const custom = named("Wareneinsatz Direktimport");
  const transportation = named("Transportation");
  const other = named("Other Business Expenses");
  const professional = named("Professional Services");
  const delivery = named("Delivery");
  const market = options.find((option) => option.name === "Wochenmarkt");

  log(330, owner, settingsEntry(2, DEFAULT_SETTINGS));
  log(325, owner, settingsEntry(1, first));
  if (custom) {
    log(200, owner, {
      action: "category.create",
      entityType: "category",
      entityId: custom.id,
      label: custom.name,
      after: summary(custom),
    });
  }
  if (market) {
    log(150, owner, {
      action: "marketing_channel.create",
      entityType: "marketing_channel",
      entityId: market.id,
      label: market.name,
      after: { name: market.name },
    });
  }
  if (kanzlei) {
    log(95, owner, {
      action: "access.set",
      entityType: "adviser",
      entityId: kanzlei.id,
      label: kanzlei.name,
      before: { permissions: [] },
      after: { permissions: firstGrants },
    });
  }
  if (transportation) {
    log(80, owner, {
      action: "category.deactivate",
      entityType: "category",
      entityId: transportation.id,
      label: transportation.name,
      before: { active: true },
      after: { active: false },
    });
  }
  const [, approved, declined] = adviser ? requests : [undefined, ...requests];
  if (declined) {
    log(62, owner, {
      action: "access.decline",
      entityType: "access_request",
      entityId: declined.id,
      after: { permissions: declined.permissions },
      note: declined.decisionNote,
    });
  }
  if (kanzlei && approved) {
    log(40, owner, {
      action: "access.approve",
      entityType: "adviser",
      entityId: kanzlei.id,
      label: kanzlei.name,
      before: { permissions: firstGrants },
      after: {
        permissions: [...firstGrants, ...approved.grantedPermissions].sort(),
      },
    });
  }
  if (other) {
    log(
      33,
      kanzlei,
      {
        action: "category.update",
        entityType: "category",
        entityId: other.id,
        label: other.name,
        before: { accountCode: "4900" },
        after: { accountCode: other.accountCode },
      },
      under("accounting.categories_edit", editGrant),
    );
  }
  if (professional) {
    log(
      21,
      kanzlei,
      {
        action: "subcategory.create",
        entityType: "category",
        entityId: professional.id,
        label: `${professional.name} / Jahresabschluss`,
        after: { name: "Jahresabschluss" },
      },
      under("accounting.categories_create", createGrant),
    );
  }
  // What the system does by itself: a payment for a document that was paid privately.
  log(12, null, {
    action: "transaction.private_payment",
    entityType: "transaction",
    entityId: newId(ago(12)),
    label: "Paid privately",
    after: { amount: 4_590, date: berlinDay(ago(12)) },
  });
  log(9, owner, settingsEntry(0, second));
  if (delivery) {
    // A change whose grant was gone when it was written.
    log(
      5,
      kanzlei,
      {
        action: "subcategory.deactivate",
        entityType: "category",
        entityId: delivery.id,
        label: `${delivery.name} / UPS`,
        before: { active: true },
        after: { active: false },
      },
      under("accounting.categories_deactivate", null),
    );
  }

  return {
    grants,
    requests,
    audit,
    versions,
    options,
    categories,
    seenAt: now,
  };
}

// --- Routes --------------------------------------------------------------------

export function registerAccountingSetup(router: Router): void {
  const base = "/v1/admin/accounting";
  const categories = `${base}/categories`;
  const subcategory = `${categories}/:id/subcategories/:subcategoryId`;

  // --- Access ---------------------------------------------------------------------

  router.get(`${base}/access/me`, {}, (ctx) => {
    const body: AccountingAccess = enter(ctx, "accounting.read");
    return json(body);
  });

  router.get(`${base}/access`, {}, (ctx) => {
    enter(ctx, "accounting.access");
    const role = ctx.db.roles.find((entry) => entry.key === ADVISER_ROLE_KEY);
    const body: AccountingAccessOverview = {
      role: {
        id: role?.id ?? NO_ADMIN,
        key: ADVISER_ROLE_KEY,
        name: role?.name ?? "Steuerberater",
      },
      always: ["accounting.read", "accounting.export"],
      grantable: [...GRANTABLE],
      advisers: advisersOf(ctx.db)
        .sort((a, b) => a.name.localeCompare(b.name, "de"))
        .map((admin) => adviserView(ctx.db, admin, ctx.now)),
      pendingRequests: ctx.db.accounting.setup.requests.filter(
        (request) => request.status === "pending",
      ).length,
    };
    return json(body);
  });

  router.put(`${base}/access/advisers/:adminId/grants`, {}, async (ctx) => {
    enter(ctx, "accounting.access");
    const input = await ctx.body(grantsBody);
    const adviser = adviserOf(ctx.db, ctx.params.adminId as string);
    const before = activeGrants(ctx.db, adviser.id, ctx.now);
    const wanted = [
      ...new Map(input.grants.map((item) => [item.permission, item])).values(),
    ];
    const next = wanted.map((item): AccountingGrant => {
      const kept = before.find((entry) => entry.permission === item.permission);
      return {
        permission: item.permission,
        grantedBy: kept?.grantedBy ?? ctx.admin.id,
        grantedAt: kept?.grantedAt ?? iso(ctx.now),
        expiresAt: item.expiresAt ? iso(Date.parse(item.expiresAt)) : null,
        note: item.note ?? null,
      };
    });
    const body: AccountingAdviserResult = {
      adviser: writeGrants(ctx, adviser, before, next, "access.set"),
    };
    return json(body);
  });

  router.delete(
    `${base}/access/advisers/:adminId/grants/:permission`,
    {},
    (ctx) => {
      enter(ctx, "accounting.access");
      const permission = ctx.params.permission ?? "";
      if (!(GRANTABLE as string[]).includes(permission)) {
        throw fail(
          400,
          "ACCOUNTING_GRANT_INVALID",
          "This is not a permission a tax adviser can be given.",
        );
      }
      const adviser = adviserOf(ctx.db, ctx.params.adminId as string);
      const before = activeGrants(ctx.db, adviser.id, ctx.now);
      const next = before.filter((entry) => entry.permission !== permission);
      const body: AccountingAdviserResult = {
        adviser: writeGrants(ctx, adviser, before, next, "access.revoke"),
      };
      return json(body);
    },
  );

  router.post(`${base}/access/requests`, {}, async (ctx) => {
    const access = enter(ctx, "accounting.read");
    const input = await ctx.body(requestBody);
    if (access.role !== "steuerberater") {
      throw fail(
        400,
        "ACCOUNTING_GRANT_INVALID",
        "Only a tax adviser asks for permissions; the owner has them all.",
      );
    }
    const request: AccessRequestRecord = {
      id: newId(ctx.now),
      adviserId: ctx.admin.id,
      permissions: input.permissions,
      reason: input.reason ?? null,
      status: "pending",
      grantedPermissions: [],
      decidedAt: null,
      decisionNote: null,
      createdAt: iso(ctx.now),
    };
    ctx.db.accounting.setup.requests.unshift(request);
    const body: AccountingAccessRequestResult = {
      request: requestView(ctx.db, request),
    };
    return json(body, 201);
  });

  router.get(`${base}/access/requests`, {}, (ctx) => {
    const access = enter(ctx, "accounting.read");
    onlyParams(ctx.query, ["status", "limit", "cursor"]);
    const status = enumParam(
      ctx.query,
      "status",
      ACCOUNTING_ACCESS_REQUEST_STATUSES,
    );
    const rows = ctx.db.accounting.setup.requests.filter(
      (request) =>
        (!status || request.status === status) &&
        (access.role === "owner" || request.adviserId === ctx.admin.id),
    );
    const page = cursorRows(rows, ctx.query);
    const body: CursorResult<AccountingAccessRequest> = {
      items: page.items.map((request) => requestView(ctx.db, request)),
      nextCursor: page.nextCursor,
    };
    return json(body);
  });

  router.post(`${base}/access/requests/:id/decide`, {}, async (ctx) => {
    enter(ctx, "accounting.access");
    const input = await ctx.body(decisionBody);
    const request = ctx.db.accounting.setup.requests.find(
      (entry) => entry.id === ctx.params.id,
    );
    if (!request) {
      throw fail(
        404,
        "ACCOUNTING_REQUEST_NOT_FOUND",
        "Permission request not found.",
      );
    }
    if (request.status !== "pending") {
      throw fail(
        409,
        "ACCOUNTING_REQUEST_DECIDED",
        "This request has been answered already.",
      );
    }
    const approve = input.decision === "approve";
    const granted = approve
      ? (input.permissions ?? request.permissions).filter((permission) =>
          request.permissions.includes(permission),
        )
      : [];
    if (approve && granted.length === 0) {
      throw fail(
        400,
        "ACCOUNTING_GRANT_INVALID",
        "Allow at least one of the permissions that were asked for, or decline.",
      );
    }
    const adviser = approve ? adviserOf(ctx.db, request.adviserId) : null;
    request.status = approve ? "approved" : "declined";
    request.grantedPermissions = granted;
    request.decidedAt = iso(ctx.now);
    request.decisionNote = input.note ?? null;
    if (adviser) {
      const before = activeGrants(ctx.db, adviser.id, ctx.now);
      const next = [
        ...before.filter((entry) => !granted.includes(entry.permission)),
        ...granted.map((permission): AccountingGrant => ({
          permission,
          grantedBy: ctx.admin.id,
          grantedAt: iso(ctx.now),
          expiresAt: input.expiresAt ? iso(Date.parse(input.expiresAt)) : null,
          note: input.note ?? null,
        })),
      ];
      writeGrants(ctx, adviser, before, next, "access.approve");
    } else {
      record(ctx, {
        action: "access.decline",
        entityType: "access_request",
        entityId: request.id,
        after: { permissions: request.permissions },
        note: input.note,
        permission: "accounting.access",
      });
    }
    const body: AccountingAccessRequestResult = {
      request: requestView(ctx.db, request),
    };
    return json(body);
  });

  // --- The history of changes -------------------------------------------------------

  router.get(`${base}/audit`, {}, (ctx) => {
    enter(ctx, "accounting.read");
    onlyParams(ctx.query, [
      "entityType",
      "entityId",
      "actorId",
      "actorRole",
      "from",
      "to",
      "limit",
      "cursor",
    ]);
    const text = (name: string, max: number) => {
      const raw = ctx.query.get(name) || undefined;
      if (raw && raw.length > max) {
        throw validationFailed([
          {
            field: name,
            problems: [
              `${name} must be shorter than or equal to ${max} characters`,
            ],
          },
        ]);
      }
      return raw;
    };
    const moment = (name: string) => {
      const raw = ctx.query.get(name);
      if (!raw) return null;
      const at = Date.parse(raw);
      if (Number.isNaN(at)) {
        throw validationFailed([
          { field: name, problems: [`${name} must be a Date instance`] },
        ]);
      }
      return at;
    };
    const entityType = text("entityType", 40);
    const entityId = text("entityId", 80);
    const actorId = idParam(ctx.query, "actorId");
    const actorRole = enumParam(
      ctx.query,
      "actorRole",
      ACCOUNTING_AUDIT_ACTOR_ROLES,
    );
    const from = moment("from");
    const to = moment("to");
    const rows = ctx.db.accounting.setup.audit.filter((entry) => {
      const at = Date.parse(entry.at);
      return (
        (!entityType || entry.entityType === entityType) &&
        (!entityId || entry.entityId === entityId) &&
        (!actorId || entry.actor.id === actorId) &&
        (!actorRole || entry.actor.role === actorRole) &&
        (from === null || at >= from) &&
        (to === null || at < to)
      );
    });
    const body: CursorResult<AccountingAuditEntry> = cursorRows(
      rows,
      ctx.query,
    );
    return json(body);
  });

  // --- Settings -------------------------------------------------------------------

  router.get(`${base}/settings`, {}, (ctx) => {
    enter(ctx, "accounting.read");
    onlyParams(ctx.query, ["at"]);
    const asked = ctx.query.get("at") || undefined;
    if (asked !== undefined && !DAY_PATTERN.test(asked)) {
      throw validationFailed([
        { field: "at", problems: ["at must be YYYY-MM-DD"] },
      ]);
    }
    const at = asked ?? berlinDay(ctx.now);
    const body: AccountingSettingsView = {
      at,
      settings: settingsOn(ctx.db, at),
      choices: {
        accountingMethod: [...ACCOUNTING_METHODS],
        vatMethod: [...ACCOUNTING_VAT_METHODS],
        vatFilingFrequency: [...ACCOUNTING_VAT_FILING_FREQUENCIES],
        chart: [...ACCOUNTING_CHARTS],
        costOfGoods: [...ACCOUNTING_COST_OF_GOODS_METHODS],
        paymentFees: [...ACCOUNTING_PAYMENT_FEE_SOURCES],
      },
    };
    return json(body);
  });

  router.get(`${base}/settings/history`, {}, (ctx) => {
    enter(ctx, "accounting.read");
    const body: ListResult<AccountingSettingsVersion> = {
      items: ctx.db.accounting.setup.versions,
    };
    return json(body);
  });

  router.patch(`${base}/settings`, {}, async (ctx) => {
    enter(ctx, "accounting.settings");
    const { validFrom: asked, note, ...changes } = await ctx.body(settingsBody);
    const validFrom = asked ?? berlinDay(ctx.now);
    if (!isCalendarDay(validFrom)) {
      throw fail(
        400,
        "ACCOUNTING_SETTINGS_INVALID",
        "`validFrom` is a day as YYYY-MM-DD.",
      );
    }
    const setup = ctx.db.accounting.setup;
    const before = settingsOn(ctx.db, validFrom);
    let after = merge(before, changes);
    // A new chart brings its own accounts, unless they are named as well.
    if (
      changes.chart &&
      changes.chart !== before.chart &&
      !changes.datev?.accounts
    ) {
      after = merge(after, {
        datev: { accounts: DATEV_ACCOUNTS[changes.chart] },
      });
    }
    // A version that begins on that day already is replaced.
    const existing = setup.versions.find(
      (entry) => entry.validFrom === validFrom,
    );
    if (existing) {
      existing.settings = after;
      existing.note = note ?? null;
      existing.updatedBy = ctx.admin.id;
      existing.updatedAt = iso(ctx.now);
    } else {
      setup.versions.push({
        id: newId(ctx.now),
        validFrom,
        note: note ?? null,
        updatedBy: ctx.admin.id,
        updatedAt: iso(ctx.now),
        settings: after,
      });
      setup.versions.sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1));
    }
    record(ctx, {
      action: "settings.change",
      entityType: "settings",
      entityId: validFrom,
      label: `Settings from ${validFrom}`,
      ...changed(flatten(before), flatten(after)),
      note,
      permission: "accounting.settings",
    });
    const body: AccountingSettingsChangeResult = { validFrom, settings: after };
    return json(body);
  });

  // --- Options --------------------------------------------------------------------

  router.get(`${base}/options/:list`, {}, (ctx) => {
    enter(ctx, "accounting.read");
    const body: ListResult<AccountingOption> = {
      items: optionsOf(ctx.db, listOf(ctx)).map(optionView),
    };
    return json(body);
  });

  router.post(`${base}/options/:list`, {}, async (ctx) => {
    enter(ctx, "accounting.settings");
    const list = listOf(ctx);
    const { name } = await ctx.body(optionBody);
    assertOptionName(ctx.db, list, name);
    const option: AccountingOptionRecord = {
      id: newId(ctx.now),
      list,
      name,
      active: true,
      sortOrder:
        Math.max(
          -1,
          ...optionsOf(ctx.db, list).map((entry) => entry.sortOrder),
        ) + 1,
    };
    ctx.db.accounting.setup.options.push(option);
    record(ctx, {
      action: `${list}.create`,
      entityType: list,
      entityId: option.id,
      label: name,
      after: { name },
      permission: "accounting.settings",
    });
    const body: AccountingOptionResult = { option: optionView(option) };
    return json(body, 201);
  });

  router.patch(`${base}/options/:list/:id`, {}, async (ctx) => {
    enter(ctx, "accounting.settings");
    const list = listOf(ctx);
    const input = await ctx.body(optionUpdateBody);
    const option = optionOf(ctx.db, list, ctx.params.id as string);
    if (input.name !== undefined && input.name !== option.name) {
      assertOptionName(ctx.db, list, input.name, option.id);
    }
    const before = optionView(option);
    if (input.name !== undefined) option.name = input.name;
    if (input.active !== undefined) option.active = input.active;
    if (input.sortOrder !== undefined) option.sortOrder = input.sortOrder;
    const after = optionView(option);
    record(ctx, {
      action: `${list}.update`,
      entityType: list,
      entityId: option.id,
      label: option.name,
      before: {
        name: before.name,
        active: before.active,
        sortOrder: before.sortOrder,
      },
      after: {
        name: after.name,
        active: after.active,
        sortOrder: after.sortOrder,
      },
      permission: "accounting.settings",
    });
    const body: AccountingOptionResult = { option: after };
    return json(body);
  });

  router.delete(`${base}/options/:list/:id`, {}, (ctx) => {
    enter(ctx, "accounting.settings");
    const list = listOf(ctx);
    const option = optionOf(ctx.db, list, ctx.params.id as string);
    if (inUse(ctx.db, option.id)) {
      throw fail(
        409,
        "ACCOUNTING_OPTION_IN_USE",
        `"${option.name}" is in use. Switch it off instead: what refers to it stays.`,
      );
    }
    const setup = ctx.db.accounting.setup;
    setup.options.splice(setup.options.indexOf(option), 1);
    record(ctx, {
      action: `${list}.delete`,
      entityType: list,
      entityId: option.id,
      label: option.name,
      before: { name: option.name },
      permission: "accounting.settings",
    });
    return noContent();
  });

  // --- Categories -----------------------------------------------------------------

  router.get(categories, {}, (ctx) => {
    enter(ctx, "accounting.read");
    onlyParams(ctx.query, ["activeOnly"]);
    const activeOnly = boolParam(ctx.query, "activeOnly") === true;
    const body: AccountingCategoryList = {
      items: ctx.db.accounting.setup.categories.filter(
        (category) => !activeOnly || category.active,
      ),
      options: {
        classifications: ACCOUNTING_CLASSIFICATIONS.map((key) => ({
          key,
          sections: sectionsOf(key),
        })),
        sections: [...ACCOUNTING_SECTIONS],
        treatments: [...ACCOUNTING_TREATMENTS],
      },
    };
    return json(body);
  });

  router.post(categories, {}, async (ctx) => {
    enter(ctx, "accounting.categories_create");
    const input = await ctx.body(categoryBody);
    assertCategoryName(ctx.db, input.name);
    const setup = ctx.db.accounting.setup;
    const seen = new Set<string>();
    const names = (input.subcategories ?? []).filter((name) => {
      const key = name.toLowerCase();
      if (key === "" || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const category: AccountingCategory = {
      id: newId(ctx.now),
      name: input.name,
      description: input.description ?? null,
      classification: input.classification,
      sections: sectionsOf(input.classification),
      defaultTreatment: input.defaultTreatment ?? "taxable",
      defaultVatRate: input.defaultVatRate ?? null,
      accountCode: input.accountCode ?? null,
      active: true,
      sortOrder:
        Math.max(-1, ...setup.categories.map((entry) => entry.sortOrder)) + 1,
      system: false,
      custom: true,
      subcategories: names.map((name, sortOrder) => ({
        id: newId(ctx.now),
        name,
        active: true,
        sortOrder,
        accountCode: null,
      })),
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    setup.categories.push(category);
    record(ctx, {
      action: "category.create",
      entityType: "category",
      entityId: category.id,
      label: category.name,
      after: summary(category),
      permission: "accounting.categories_create",
    });
    return categoryAnswer(category, 201);
  });

  router.put(`${categories}/order`, {}, async (ctx) => {
    enter(ctx, "accounting.categories_edit");
    const { ids } = await ctx.body(orderBody);
    const setup = ctx.db.accounting.setup;
    const current = setup.categories.map((category) => category.id);
    const first = [...new Set(ids)].filter((id) => current.includes(id));
    const order = [...first, ...current.filter((id) => !first.includes(id))];
    for (const category of setup.categories) {
      category.sortOrder = order.indexOf(category.id);
    }
    inOrder(setup.categories);
    record(ctx, {
      action: "category.reorder",
      entityType: "category",
      entityId: "all",
      after: { order: first },
      permission: "accounting.categories_edit",
    });
    const body: ListResult<AccountingCategory> = { items: setup.categories };
    return json(body);
  });

  router.patch(`${categories}/:id`, {}, async (ctx) => {
    enter(ctx, "accounting.categories_edit");
    const input = await ctx.body(categoryUpdateBody);
    const category = categoryOf(ctx.db, ctx.params.id as string);
    if (input.name !== undefined && input.name !== category.name) {
      assertCategoryName(ctx.db, input.name, category.id);
    }
    const before = summary(category);
    if (input.name !== undefined) category.name = input.name;
    if (input.description !== undefined)
      category.description = input.description;
    if (input.classification !== undefined) {
      category.classification = input.classification;
      category.sections = sectionsOf(input.classification);
    }
    if (input.defaultTreatment !== undefined) {
      category.defaultTreatment = input.defaultTreatment;
    }
    if (input.defaultVatRate !== undefined) {
      category.defaultVatRate = input.defaultVatRate;
    }
    if (input.accountCode !== undefined)
      category.accountCode = input.accountCode;
    category.updatedAt = iso(ctx.now);
    record(ctx, {
      action: "category.update",
      entityType: "category",
      entityId: category.id,
      label: category.name,
      ...changed(before, summary(category)),
      permission: "accounting.categories_edit",
    });
    return categoryAnswer(category);
  });

  for (const active of [true, false]) {
    const verb = active ? "activate" : "deactivate";

    router.post(`${categories}/:id/${verb}`, {}, (ctx) => {
      enter(ctx, "accounting.categories_deactivate");
      const category = categoryOf(ctx.db, ctx.params.id as string);
      const before = { active: category.active };
      category.active = active;
      category.updatedAt = iso(ctx.now);
      record(ctx, {
        action: `category.${verb}`,
        entityType: "category",
        entityId: category.id,
        label: category.name,
        before,
        after: { active },
        permission: "accounting.categories_deactivate",
      });
      return categoryAnswer(category);
    });

    router.post(`${subcategory}/${verb}`, {}, (ctx) => {
      enter(ctx, "accounting.categories_deactivate");
      const category = categoryOf(ctx.db, ctx.params.id as string);
      const item = subcategoryOf(category, ctx.params.subcategoryId as string);
      const before = { active: item.active };
      item.active = active;
      category.updatedAt = iso(ctx.now);
      record(ctx, {
        action: `subcategory.${verb}`,
        entityType: "category",
        entityId: category.id,
        label: `${category.name} / ${item.name}`,
        before,
        after: { active },
        permission: "accounting.categories_deactivate",
      });
      return categoryAnswer(category);
    });
  }

  router.delete(`${categories}/:id`, {}, (ctx) => {
    enter(ctx, "accounting.categories_delete");
    const category = categoryOf(ctx.db, ctx.params.id as string);
    if (category.system) {
      throw fail(
        409,
        "ACCOUNTING_CATEGORY_IN_USE",
        "The system books under this category by itself. It can be renamed or switched off, not deleted.",
      );
    }
    if (inUse(ctx.db, category.id)) {
      throw fail(
        409,
        "ACCOUNTING_CATEGORY_IN_USE",
        "Records are filed under this category. Switch it off instead: its records stay.",
      );
    }
    const setup = ctx.db.accounting.setup;
    setup.categories.splice(setup.categories.indexOf(category), 1);
    record(ctx, {
      action: "category.delete",
      entityType: "category",
      entityId: category.id,
      label: category.name,
      before: summary(category),
      permission: "accounting.categories_delete",
    });
    return noContent();
  });

  // --- Subcategories ----------------------------------------------------------------

  router.post(`${categories}/:id/subcategories`, {}, async (ctx) => {
    enter(ctx, "accounting.categories_create");
    const { name } = await ctx.body(subcategoryBody);
    const category = categoryOf(ctx.db, ctx.params.id as string);
    assertSubcategoryName(category, name);
    category.subcategories.push({
      id: newId(ctx.now),
      name,
      active: true,
      sortOrder:
        Math.max(-1, ...category.subcategories.map((item) => item.sortOrder)) +
        1,
      accountCode: null,
    });
    category.updatedAt = iso(ctx.now);
    record(ctx, {
      action: "subcategory.create",
      entityType: "category",
      entityId: category.id,
      label: `${category.name} / ${name}`,
      after: { name },
      permission: "accounting.categories_create",
    });
    return categoryAnswer(category, 201);
  });

  router.patch(subcategory, {}, async (ctx) => {
    enter(ctx, "accounting.categories_edit");
    const input = await ctx.body(subcategoryUpdateBody);
    const category = categoryOf(ctx.db, ctx.params.id as string);
    const item = subcategoryOf(category, ctx.params.subcategoryId as string);
    if (input.name !== undefined && input.name !== item.name) {
      assertSubcategoryName(category, input.name, item.id);
    }
    const before = { name: item.name, accountCode: item.accountCode };
    if (input.name !== undefined) item.name = input.name;
    if (input.accountCode !== undefined) item.accountCode = input.accountCode;
    if (input.sortOrder !== undefined) {
      item.sortOrder = input.sortOrder;
      inOrder(category.subcategories);
    }
    category.updatedAt = iso(ctx.now);
    record(ctx, {
      action: "subcategory.update",
      entityType: "category",
      entityId: category.id,
      label: `${category.name} / ${item.name}`,
      before,
      after: { ...input },
      permission: "accounting.categories_edit",
    });
    return categoryAnswer(category);
  });

  router.delete(subcategory, {}, (ctx) => {
    enter(ctx, "accounting.categories_delete");
    const category = categoryOf(ctx.db, ctx.params.id as string);
    const item = subcategoryOf(category, ctx.params.subcategoryId as string);
    if (inUse(ctx.db, item.id)) {
      throw fail(
        409,
        "ACCOUNTING_CATEGORY_IN_USE",
        "Records are filed under this subcategory. Switch it off instead: its records stay.",
      );
    }
    category.subcategories.splice(category.subcategories.indexOf(item), 1);
    category.updatedAt = iso(ctx.now);
    record(ctx, {
      action: "subcategory.delete",
      entityType: "category",
      entityId: category.id,
      label: `${category.name} / ${item.name}`,
      before: { name: item.name },
      permission: "accounting.categories_delete",
    });
    return categoryAnswer(category);
  });
}
