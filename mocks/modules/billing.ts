// Billing & Accounting (40): quotations, delivery notes and invoices written
// by hand, the documents that correct an invoice, expenses and other income
// with their receipts, the VAT return, the reports and the exports.
//
// The arithmetic and the rules are the API's own (see `mocks/billing/`).
// Where the mock is simpler, the place says so.

import { z } from "zod";
import type {
  BillingContact,
  BillingContactLookupRow,
  BillingEInvoiceResult,
  BillingEntryInput,
  BillingProductRow,
  BillingSettingsResult,
  BillingVatIdCheck,
} from "../../src/lib/api/types/index.ts";
import {
  assertOpen,
  audit,
  detectContentType,
  fileView,
  sendFile,
  storeFile,
  todayOf,
  uploadedFile,
  type Scope,
} from "../billing/common.ts";
import { DAY_PATTERN, printedDay } from "../billing/dates.ts";
import {
  blankDocument,
  carriesEInvoice,
  convertDocument,
  documentById,
  documentPdf,
  documentResult,
  documentRow,
  documentXml,
  draftFromInput,
  issueCorrecting,
  issueDocument,
  labelOf,
  linesOf,
  lockedError,
  outstandingOf,
  parseVatId,
  pdfNameOf,
  recordPayment,
  remainingBill,
  reminderPdf,
  totalsOf,
  viesCheck,
  xrechnungMissing,
  type DocumentInput,
} from "../billing/documents.ts";
import {
  addEntryPayment,
  createEntry,
  duplicateOf,
  entryById,
  entryResult,
  entryView,
  updateEntry,
  voidEntry,
  voidEntryPayment,
} from "../billing/entries.ts";
import {
  csvExport,
  dashboard,
  datevExport,
  datevPreview,
  eur,
  fileVatReturn,
  invoiceCheck,
  issueShopCancellation,
  numbering,
  ossReport,
  registerRows,
  reopenVatReturn,
  shopOrders,
  thresholds,
  vatPeriods,
  vatReturn,
} from "../billing/reports.ts";
import {
  changedKeys,
  fill,
  parseBillingSettings,
} from "../billing/settings.ts";
import type { ContactRecord, DocumentRecord } from "../billing/store.ts";
import { correctionOf, vatInGross } from "../billing/totals.ts";
import type { Db } from "../db.ts";
import { companyMissing } from "../domain.ts";
import {
  boolParam,
  enumParam,
  fail,
  idParam,
  intParam,
  json,
  newId,
  noContent,
  page,
  readJson,
  searchParam,
  validationFailed,
  wordsMatch,
  zId,
} from "../http.ts";
import type { Ctx, Router } from "../router.ts";
import { addDays, iso } from "../time.ts";

// --- Schema pieces -------------------------------------------------------------------

const MAX_AMOUNT = 10_000_000_000;

/** An optional field. Like the API, `null` counts as "not sent". */
const opt = <S extends z.ZodType>(schema: S) =>
  schema.nullish().transform((value) => value ?? undefined);

const zDay = z.string().regex(DAY_PATTERN, "must be a day, YYYY-MM-DD");
const zEmail = z
  .string()
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "must be an email");
const zCountry = z
  .string()
  .regex(/^[A-Za-z]{2}$/, "must be a country code of two letters")
  .transform((value) => value.toUpperCase());
const zMoney = z.number().int().min(-MAX_AMOUNT).max(MAX_AMOUNT);
const zReason = z.strictObject({ reason: z.string().min(1).max(500) });
const zLocale = z.enum(["en", "de"]);
const zCustomerType = z.enum(["b2b", "b2c"]);
const zMethod = z.enum(["bank_transfer", "cash", "card", "paypal", "other"]);

const decimals = (places: number) => (value: number) =>
  Math.abs(value * 10 ** places - Math.round(value * 10 ** places)) < 1e-6;

const zBuyer = z.strictObject({
  name: z.string().min(1).max(200),
  contactPerson: opt(z.string().max(200)),
  street: opt(z.string().max(200)),
  additionalLine: opt(z.string().max(200)),
  postalCode: opt(z.string().max(20)),
  city: opt(z.string().max(120)),
  countryCode: zCountry,
  email: opt(zEmail),
  vatId: opt(z.string().max(20)),
  buyerReference: opt(z.string().max(100)),
});

const zLine = z.strictObject({
  description: z.string().min(1).max(500),
  sku: opt(z.string().max(80)),
  productId: opt(zId),
  variantId: opt(zId),
  unit: opt(z.string().max(20)),
  quantity: z
    .number()
    .min(0.001)
    .max(1_000_000)
    .refine(decimals(3), "quantity has at most 3 decimal places"),
  unitPrice: zMoney,
  discountPercent: opt(
    z
      .number()
      .min(0)
      .max(100)
      .refine(decimals(2), "discountPercent has at most 2 decimal places"),
  ),
  vatRate: z.number().int().min(0).max(10_000),
});

const previewShape = {
  customerType: zCustomerType,
  taxTreatment: opt(z.enum(["domestic", "intra_community", "export", "oss"])),
  lines: z.array(zLine).min(1).max(200),
  shipping: opt(z.number().int().min(0).max(MAX_AMOUNT)),
};

const zPreview = z.strictObject(previewShape);

const zDocument = z.strictObject({
  ...previewShape,
  kind: z.enum(["quote", "delivery_note", "invoice"]),
  contactId: opt(zId),
  customerId: opt(zId),
  buyer: opt(zBuyer),
  language: opt(zLocale),
  serviceDate: opt(zDay),
  serviceTo: opt(zDay),
  paymentTermDays: opt(z.number().int().min(0).max(365)),
  validUntil: opt(zDay),
  reference: opt(z.string().max(100)),
  intro: opt(z.string().max(2000)),
  closing: opt(z.string().max(2000)),
  notes: opt(z.string().max(2000)),
  issue: opt(z.boolean()),
  vatIdConfirmation: opt(z.string().max(500)),
  idempotencyKey: opt(z.string().min(8).max(100)),
});

const zIssue = z.strictObject({
  vatIdConfirmation: opt(z.string().max(500)),
});

const zCorrect = z.strictObject({
  reason: z.string().min(1).max(500),
  lines: z
    .array(
      z.strictObject({
        line: z.number().int().min(0).max(199),
        quantity: z.number().min(0.001).max(1_000_000),
      }),
    )
    .max(200),
  shipping: opt(z.number().int().min(0).max(MAX_AMOUNT)),
});

const zPayment = z.strictObject({
  amount: zMoney.refine((value) => value !== 0, "amount must not be 0"),
  date: zDay,
  method: zMethod,
  reference: opt(z.string().max(200)),
  note: opt(z.string().max(1000)),
});

const zContact = z.strictObject({
  roles: z
    .array(z.enum(["customer", "supplier"]))
    .min(1)
    .max(2)
    .refine((roles) => new Set(roles).size === roles.length, {
      message: "every role once",
    }),
  customerType: zCustomerType,
  name: z.string().min(1).max(200),
  contactPerson: opt(z.string().max(200)),
  address: z.strictObject({
    street: opt(z.string().max(200)),
    additionalLine: opt(z.string().max(200)),
    postalCode: opt(z.string().max(20)),
    city: opt(z.string().max(120)),
    countryCode: zCountry,
  }),
  email: opt(zEmail),
  phone: opt(z.string().max(40)),
  vatId: opt(z.string().max(20)),
  taxNumber: opt(z.string().max(40)),
  buyerReference: opt(z.string().max(100)),
  paymentTermDays: opt(z.number().int().min(0).max(365)),
  language: opt(zLocale),
  customerId: opt(zId),
  cashAccounting: opt(z.boolean()),
  notes: opt(z.string().max(2000)),
});

const zEntryPaid = {
  date: zDay,
  method: zMethod,
  reference: opt(z.string().max(200)),
};

const zEntry = z.strictObject({
  type: z.enum(["expense", "income"]),
  date: zDay,
  contactId: opt(zId),
  partyName: opt(z.string().max(200)),
  partyCountry: opt(zCountry),
  partyVatId: opt(z.string().max(20)),
  number: opt(z.string().max(100)),
  description: z.string().min(1).max(500),
  category: z.string().min(2).max(40),
  taxTreatment: opt(
    z.enum(["domestic", "eu_acquisition", "reverse_charge", "import", "none"]),
  ),
  amountsIncludeVat: opt(z.boolean()),
  lines: z
    .array(
      z.strictObject({
        vatRate: z.number().int().min(0).max(10_000),
        amount: zMoney.refine((value) => value !== 0, "amount must not be 0"),
        vat: opt(zMoney),
      }),
    )
    .min(1)
    .max(8),
  importVat: opt(z.number().int().min(0).max(MAX_AMOUNT)),
  goodsReceivedOn: opt(zDay),
  invoiceReceivedOn: opt(zDay),
  validInvoice: opt(z.boolean()),
  supplierCashAccounting: opt(z.boolean()),
  notes: opt(z.string().max(2000)),
  fileIds: opt(z.array(zId).max(10)),
  paid: opt(z.strictObject(zEntryPaid)),
});

const zEntryPayment = z.strictObject({
  ...zEntryPaid,
  amount: zMoney.refine((value) => value !== 0, "amount must not be 0"),
});

// --- Query pieces --------------------------------------------------------------------

/** A day of the query, or nothing. */
function dayParam(query: URLSearchParams, name: string): string | undefined {
  const raw = query.get(name);
  if (raw === null || raw === "") return undefined;
  if (!DAY_PATTERN.test(raw)) {
    throw validationFailed([
      { field: name, problems: [`${name} must be a day, YYYY-MM-DD`] },
    ]);
  }
  return raw;
}

/** `from` and `to`, both needed, in their order. */
function rangeParam(query: URLSearchParams): { from: string; to: string } {
  const from = dayParam(query, "from");
  const to = dayParam(query, "to");
  if (!from || !to) {
    throw validationFailed(
      [...(from ? [] : ["from"]), ...(to ? [] : ["to"])].map((field) => ({
        field,
        problems: [`${field} must be a day, YYYY-MM-DD`],
      })),
    );
  }
  assertOrder(from, to);
  return { from, to };
}

function assertOrder(from: string | undefined, to: string | undefined): void {
  if (from && to && to < from) {
    throw validationFailed([
      { field: "to", problems: ["to must not be before from"] },
    ]);
  }
}

const yearParam = (ctx: Ctx) =>
  intParam(ctx.query, "year", Number(todayOf(ctx.now).slice(0, 4)), 2000, 2100);

/** A short text of the query, or nothing. */
function textParam(
  query: URLSearchParams,
  name: string,
  max: number,
): string | undefined {
  const raw = query.get(name)?.trim();
  if (!raw) return undefined;
  if (raw.length > max) {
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
}

const scopeOf = (ctx: Ctx): Scope => ({
  db: ctx.db,
  admin: ctx.admin,
  now: ctx.now,
});

// --- Contacts ------------------------------------------------------------------------

function contactById(db: Db, id: string): ContactRecord {
  const found = db.billing.contacts.find((entry) => entry.id === id);
  if (!found)
    throw fail(404, "BILLING_CONTACT_NOT_FOUND", "Contact not found.");
  return found;
}

type ContactFields = Omit<
  BillingContact,
  "id" | "vatIdCheck" | "archivedAt" | "createdAt" | "updatedAt"
>;

function contactFields(input: z.output<typeof zContact>): ContactFields {
  let vatId: string | null = null;
  if (input.vatId) {
    const parsed = parseVatId(input.vatId);
    if (!parsed) {
      throw fail(
        400,
        "BILLING_VAT_ID_INVALID",
        "This is not a VAT id of a member state of the EU.",
        { field: "vatId" },
      );
    }
    vatId = parsed.vatId;
  }
  return {
    roles: input.roles,
    customerType: input.customerType,
    name: input.name,
    contactPerson: input.contactPerson ?? null,
    address: {
      street: input.address.street ?? null,
      additionalLine: input.address.additionalLine ?? null,
      postalCode: input.address.postalCode ?? null,
      city: input.address.city ?? null,
      countryCode: input.address.countryCode,
    },
    email: input.email?.toLowerCase() ?? null,
    phone: input.phone ?? null,
    vatId,
    taxNumber: input.taxNumber ?? null,
    buyerReference: input.buyerReference ?? null,
    paymentTermDays: input.paymentTermDays ?? null,
    language: input.language ?? "de",
    customerId: input.customerId ?? null,
    cashAccounting: input.cashAccounting ?? false,
    notes: input.notes ?? null,
  };
}

/** The address as lines: street, a second line, postcode and town. */
const addressLinesOf = (address: {
  street: string | null;
  additionalLine: string | null;
  postalCode: string | null;
  city: string | null;
}) =>
  [
    address.street,
    address.additionalLine,
    [address.postalCode, address.city].filter(Boolean).join(" "),
  ].filter((line): line is string => Boolean(line));

/**
 * What the buyer field of a document offers: the contacts of billing that
 * are customers, then the customers of the webshop. A customer of the
 * webshop is always a consumer here.
 */
function contactLookup(
  db: Db,
  q: string | undefined,
): BillingContactLookupRow[] {
  const contacts = db.billing.contacts
    .filter(
      (entry) =>
        !entry.archivedAt &&
        entry.roles.includes("customer") &&
        wordsMatch(q, [
          entry.name,
          entry.contactPerson,
          entry.email,
          entry.address.city,
          entry.address.postalCode,
          entry.vatId,
        ]),
    )
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 10)
    .map((entry): BillingContactLookupRow => ({
      source: "contact",
      id: entry.id,
      customerType: entry.customerType,
      name: entry.name,
      contactPerson: entry.contactPerson,
      email: entry.email,
      addressLines: addressLinesOf(entry.address),
      countryCode: entry.address.countryCode,
      vatId: entry.vatId,
      paymentTermDays: entry.paymentTermDays,
      language: entry.language,
    }));
  const customers = db.customers
    .filter((entry) => !entry.deletedAt)
    .filter((entry) => {
      const address =
        entry.addresses.find((item) => item.isDefault) ?? entry.addresses[0];
      return wordsMatch(q, [
        entry.firstName,
        entry.lastName,
        entry.email,
        address?.company,
        address?.city,
      ]);
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 10)
    .map((entry): BillingContactLookupRow => {
      const address =
        entry.addresses.find((item) => item.isDefault) ?? entry.addresses[0];
      const person = [entry.firstName, entry.lastName]
        .filter(Boolean)
        .join(" ");
      return {
        source: "customer",
        id: entry.id,
        customerType: "b2c",
        name: address?.company || person || entry.email,
        contactPerson: address?.company && person ? person : null,
        email: entry.email,
        addressLines: address
          ? addressLinesOf({
              street: `${address.street} ${address.houseNumber}`.trim(),
              additionalLine: address.additionalLine,
              postalCode: address.postalCode,
              city: address.city,
            })
          : [],
        countryCode: address?.countryCode ?? "DE",
        vatId: null,
        paymentTermDays: null,
        language: entry.locale,
      };
    });
  return [...contacts, ...customers];
}

// --- Products for a line --------------------------------------------------------------

/**
 * What the line of a document offers: the pack sizes of the shop with
 * their selling price (net for a business, gross for a consumer), then the
 * SKUs of the wholesale catalogue, which have no price of their own.
 */
function productLookup(
  db: Db,
  q: string,
  customerType: "b2b" | "b2c",
  language: "en" | "de",
): BillingProductRow[] {
  const sku = q.trim().toLowerCase();
  const nameOf = (name: { en: string; de?: string | null }) =>
    (language === "de" ? name.de : null) || name.en;
  const rows: BillingProductRow[] = [];
  const retail = db.products
    .filter(
      (product) =>
        wordsMatch(q, [product.name.en, product.name.de]) ||
        product.variants.some((variant) => variant.sku.toLowerCase() === sku),
    )
    .slice(0, 12);
  for (const product of retail) {
    const exact = product.variants.filter(
      (variant) => variant.sku.toLowerCase() === sku,
    );
    for (const variant of exact.length > 0 ? exact : product.variants) {
      if (!variant.isEnabled) continue;
      const gross = variant.salePrice ?? variant.regularPrice;
      rows.push({
        source: "retail",
        productId: product.id,
        variantId: variant.id,
        sku: variant.sku,
        description: `${nameOf(product.name)}, ${variant.packSize.label}`,
        unit: language === "de" ? "Stk." : "pcs",
        vatRate: product.vatRate,
        unitPrice:
          customerType === "b2c"
            ? gross
            : gross - vatInGross(gross, product.vatRate),
      });
    }
  }
  const wholesale = db.wholesaleProducts
    .filter(
      (product) =>
        wordsMatch(q, [product.name.en, product.name.de]) ||
        product.skus.some((entry) => entry.sku.toLowerCase() === sku),
    )
    .slice(0, 12);
  for (const product of wholesale) {
    const exact = product.skus.filter(
      (entry) => entry.sku.toLowerCase() === sku,
    );
    for (const entry of exact.length > 0 ? exact : product.skus) {
      if (!entry.isEnabled) continue;
      rows.push({
        source: "wholesale",
        productId: product.id,
        variantId: null,
        sku: entry.sku,
        description: `${nameOf(product.name)}, ${entry.packSize.label}`,
        unit: language === "de" ? "Karton" : "carton",
        vatRate: product.vatRate,
        unitPrice: null,
        unitsPerCarton: entry.unitsPerCarton,
      });
    }
  }
  return rows;
}

// --- Documents ------------------------------------------------------------------------

/** An issued invoice, or `BILLING_DOCUMENT_STATE`. */
function issuedInvoice(db: Db, id: string, message: string): DocumentRecord {
  const document = documentById(db, id);
  if (document.kind !== "invoice" || document.status !== "issued") {
    throw fail(409, "BILLING_DOCUMENT_STATE", message, {
      kind: document.kind,
      status: document.status,
    });
  }
  return document;
}

/** An invoice that can still be cancelled or corrected. */
function correctableInvoice(db: Db, id: string): DocumentRecord {
  const invoice = issuedInvoice(
    db,
    id,
    "Only an issued invoice can be cancelled or corrected.",
  );
  if (invoice.cancelledAt) {
    throw fail(
      409,
      "BILLING_DOCUMENT_STATE",
      "This invoice is cancelled already.",
    );
  }
  return invoice;
}

const CORRECTION_MESSAGES = {
  unknown_line: "The invoice has no such line.",
  quantity_exceeds: "More is taken back than is left of the line.",
  shipping_exceeds: "More shipping is taken back than is left.",
  empty: "Name at least one line or shipping costs to take back.",
  takes_everything:
    "This would take back all that is left of the invoice: cancel the invoice instead.",
};

/** The fields of a draft that the form sets. Everything else stays as it is. */
function applyDraft(target: DocumentRecord, fresh: DocumentRecord): void {
  const {
    id: _id,
    createdAt: _createdAt,
    idempotencyKey: _key,
    sourceId: _sourceId,
    sourceNumber: _sourceNumber,
    quotationId: _quotationId,
    ...fields
  } = fresh;
  Object.assign(target, fields);
}

// --- Electronic invoices that come in --------------------------------------------------
//
// The API reads an XRechnung or a ZUGFeRD file. The mock reads nothing: a
// file that is XML and contains `CrossIndustryInvoice` or `Invoice` counts
// as an electronic invoice, and the answer is one of two fixed invoices.
//
//   - With `CrossIndustryInvoice` (the CII syntax): an invoice of
//     "Gewürzkontor Hamburg GmbH" (VAT id DE811234567, a seeded contact),
//     number RE-2026-0815, 150.00 at 7 % and 50.00 at 19 %, net 200.00,
//     VAT 20.00, gross 220.00. Nothing uncertain, nothing missing.
//   - With `Invoice` only (the UBL syntax): an invoice of "Cloudwerk B.V."
//     in Amsterdam without VAT and without a VAT id, number CW-2026-0042,
//     net 49.00: `taxTreatment` is `reverse_charge` and uncertain, and
//     `party.vatId` is missing.
//
// The day of the invoice is two days before today, its due day twelve days
// after today. Saving the entry and sending the same file again answers
// `duplicateOf` with that entry.

function readEInvoice(
  scope: Scope,
  upload: { bytes: Uint8Array; name: string },
): BillingEInvoiceResult {
  const { db, now } = scope;
  const text = new TextDecoder().decode(upload.bytes);
  const cii = text.includes("CrossIndustryInvoice");
  if (
    detectContentType(upload.bytes) !== "application/xml" ||
    (!cii && !text.includes("Invoice"))
  ) {
    throw fail(
      400,
      "BILLING_E_INVOICE_UNREADABLE",
      "This file is no electronic invoice: send an XRechnung (XML) or a ZUGFeRD PDF.",
    );
  }
  const file = storeFile(
    db,
    now,
    { bytes: upload.bytes, name: upload.name, contentType: "application/xml" },
    "e_invoice",
    db.billing.settings.retention.documentsYears,
  );
  const today = todayOf(now);
  const invoice = cii
    ? {
        name: "Gewürzkontor Hamburg GmbH",
        addressLines: ["Speicherstraße 12", "20457 Hamburg"],
        country: "DE",
        vatId: "DE811234567" as string | null,
        iban: "DE02120300000000202051",
        bic: "BYLADEM1001",
        number: "RE-2026-0815",
        description: "Gewürze und Trockenware",
        taxTreatment: "domestic" as const,
        lines: [
          { vatRate: 700, amount: 15000, vat: 1050 },
          { vatRate: 1900, amount: 5000, vat: 950 },
        ],
        totals: { net: 20000, vat: 2000, gross: 22000 },
      }
    : {
        name: "Cloudwerk B.V.",
        addressLines: ["Herengracht 420", "1017 BZ Amsterdam"],
        country: "NL",
        vatId: null,
        iban: "NL91ABNA0417164300",
        bic: "ABNANL2A",
        number: "CW-2026-0042",
        description: "Hosting",
        taxTreatment: "reverse_charge" as const,
        lines: [{ vatRate: 1900, amount: 4900 }],
        totals: { net: 4900, vat: 0, gross: 4900 },
      };
  const contact = invoice.vatId
    ? db.billing.contacts.find((entry) => entry.vatId === invoice.vatId)
    : undefined;
  const duplicate = duplicateOf(
    db,
    `${invoice.name.toLowerCase()}|${invoice.number.toLowerCase()}`,
  );
  audit(scope, "file.upload", {
    type: "file",
    id: file.id,
    label: file.name,
    details: { purpose: file.purpose, size: file.size },
  });
  return {
    file: fileView(file),
    uncertain: invoice.taxTreatment === "domestic" ? [] : ["taxTreatment"],
    missing: invoice.vatId ? [] : ["party.vatId"],
    duplicateOf: duplicate?.id ?? null,
    supplier: {
      name: invoice.name,
      addressLines: invoice.addressLines,
      vatId: invoice.vatId,
      taxNumber: null,
      iban: invoice.iban,
      bic: invoice.bic,
    },
    dueDate: addDays(today, 12),
    paymentReference: invoice.number,
    currency: "EUR",
    totals: invoice.totals,
    entry: {
      type: "expense",
      date: addDays(today, -2),
      contactId: contact?.id ?? null,
      partyName: invoice.name,
      partyCountry: invoice.country,
      partyVatId: invoice.vatId,
      number: invoice.number,
      description: invoice.description,
      category: null,
      taxTreatment: invoice.taxTreatment,
      amountsIncludeVat: false,
      lines: invoice.lines,
      goodsReceivedOn: null,
      fileIds: [file.id],
    },
  };
}

// --- Routes ------------------------------------------------------------------------------

export function registerBilling(router: Router): void {
  const base = "/v1/admin/billing";
  const documents = `${base}/documents`;
  const entries = `${base}/entries`;
  const contacts = `${base}/contacts`;
  const read = { permission: "billing.read" };
  const manage = { permission: "billing.manage" };

  // ---- Settings ----------------------------------------------------------------------

  const settingsResult = (db: Db): BillingSettingsResult => ({
    settings: db.billing.settings,
    // The mock's archive is always set up.
    archiveEnabled: true,
    companyMissing: companyMissing(db),
  });

  router.get(`${base}/settings`, read, (ctx) => json(settingsResult(ctx.db)));

  router.put(`${base}/settings`, manage, async (ctx) => {
    const current = ctx.db.billing.settings;
    const next = parseBillingSettings(await readJson(ctx.request), current);
    ctx.db.billing.settings = next;
    audit(scopeOf(ctx), "settings.update", {
      type: "settings",
      id: "billing",
      label: "Billing settings",
      details: { changed: changedKeys(current, next) },
    });
    return json(settingsResult(ctx.db));
  });

  // ---- Contacts ----------------------------------------------------------------------

  router.get(contacts, read, (ctx) => {
    const q = searchParam(ctx.query);
    const role = enumParam(ctx.query, "role", [
      "customer",
      "supplier",
    ] as const);
    const customerType = enumParam(ctx.query, "customerType", [
      "b2b",
      "b2c",
    ] as const);
    const archived = boolParam(ctx.query, "archived") === true;
    const rows = ctx.db.billing.contacts
      .filter((entry) => Boolean(entry.archivedAt) === archived)
      .filter((entry) => !role || entry.roles.includes(role))
      .filter((entry) => !customerType || entry.customerType === customerType)
      .filter((entry) =>
        wordsMatch(q, [
          entry.name,
          entry.contactPerson,
          entry.email,
          entry.address.city,
          entry.address.postalCode,
          entry.vatId,
        ]),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    return json(page(rows, ctx.query));
  });

  router.get(`${contacts}/lookup`, read, (ctx) =>
    json(contactLookup(ctx.db, searchParam(ctx.query))),
  );

  router.get(`${contacts}/:id`, read, (ctx) =>
    json(contactById(ctx.db, ctx.params.id ?? "")),
  );

  router.post(contacts, manage, async (ctx) => {
    const fields = contactFields(await ctx.body(zContact));
    const contact: ContactRecord = {
      id: newId(ctx.now),
      ...fields,
      vatIdCheck: null,
      archivedAt: null,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    ctx.db.billing.contacts.push(contact);
    audit(scopeOf(ctx), "contact.create", {
      type: "contact",
      id: contact.id,
      label: contact.name,
    });
    return json(contact, 201);
  });

  router.put(`${contacts}/:id`, manage, async (ctx) => {
    const contact = contactById(ctx.db, ctx.params.id ?? "");
    const fields = contactFields(await ctx.body(zContact));
    // A check belongs to the number it was made for.
    if (fields.vatId !== contact.vatId) contact.vatIdCheck = null;
    Object.assign(contact, fields, { updatedAt: iso(ctx.now) });
    audit(scopeOf(ctx), "contact.update", {
      type: "contact",
      id: contact.id,
      label: contact.name,
    });
    return json(contact);
  });

  router.post(`${contacts}/:id/archive`, manage, (ctx) => {
    const contact = contactById(ctx.db, ctx.params.id ?? "");
    contact.archivedAt ??= iso(ctx.now);
    contact.updatedAt = iso(ctx.now);
    audit(scopeOf(ctx), "contact.archive", {
      type: "contact",
      id: contact.id,
      label: contact.name,
    });
    return json(contact);
  });

  router.post(`${contacts}/:id/restore`, manage, (ctx) => {
    const contact = contactById(ctx.db, ctx.params.id ?? "");
    contact.archivedAt = null;
    contact.updatedAt = iso(ctx.now);
    audit(scopeOf(ctx), "contact.restore", {
      type: "contact",
      id: contact.id,
      label: contact.name,
    });
    return json(contact);
  });

  // The check of a VAT id. Always 200: the result is in `vatIdCheck`. The
  // mock's stand-in for the EU's service is described in
  // `mocks/billing/documents.ts`: `XX…` is unavailable, `…000` is invalid.
  router.post(`${contacts}/:id/vat-id-check`, manage, async (ctx) => {
    const contact = contactById(ctx.db, ctx.params.id ?? "");
    const input = await ctx.body(
      z.strictObject({
        manual: opt(z.boolean()),
        note: opt(z.string().max(500)),
      }),
    );
    if (!contact.vatId) {
      throw fail(409, "BILLING_VAT_ID_INVALID", "This contact has no VAT id.");
    }
    if (!parseVatId(contact.vatId)) {
      throw fail(
        400,
        "BILLING_VAT_ID_INVALID",
        "This is not a VAT id of a member state of the EU.",
        { field: "vatId" },
      );
    }
    let check: BillingVatIdCheck;
    if (input.manual) {
      if (!input.note) {
        throw validationFailed([
          { field: "note", problems: ["note is required with manual"] },
        ]);
      }
      check = {
        vatId: contact.vatId,
        status: "valid",
        checkedAt: iso(ctx.now),
        source: "manual",
        requestId: null,
        name: null,
        address: null,
        note: input.note,
      };
    } else {
      const answer = viesCheck(contact.vatId, ctx.now);
      // A valid answer of the EU's service names the business it knows.
      check =
        answer.status === "valid"
          ? {
              ...answer,
              name: contact.name,
              address: addressLinesOf(contact.address).join(", ") || null,
            }
          : answer;
    }
    contact.vatIdCheck = check;
    contact.updatedAt = iso(ctx.now);
    audit(scopeOf(ctx), "contact.vat_id_check", {
      type: "contact",
      id: contact.id,
      label: contact.name,
      details: {
        vatId: check.vatId,
        status: check.status,
        source: check.source,
        requestId: check.requestId,
      },
    });
    return json(contact);
  });

  // ---- Documents ---------------------------------------------------------------------

  router.get(documents, read, (ctx) => {
    const today = todayOf(ctx.now);
    const payment = enumParam(ctx.query, "payment", [
      "open",
      "overdue",
      "paid",
    ] as const);
    // A filter by payment means issued invoices, whatever else is asked.
    const kind = payment
      ? "invoice"
      : enumParam(ctx.query, "kind", [
          "quote",
          "delivery_note",
          "invoice",
          "cancellation",
          "correction",
        ] as const);
    const status = payment
      ? "issued"
      : enumParam(ctx.query, "status", [
          "draft",
          "issued",
          "accepted",
          "declined",
        ] as const);
    const customerType = enumParam(ctx.query, "customerType", [
      "b2b",
      "b2c",
    ] as const);
    const contactId = idParam(ctx.query, "contactId");
    const customerId = idParam(ctx.query, "customerId");
    const q = searchParam(ctx.query);
    const from = dayParam(ctx.query, "from");
    const to = dayParam(ctx.query, "to");
    const rows = ctx.db.billing.documents
      .filter((entry) => !kind || entry.kind === kind)
      .filter((entry) => !status || entry.status === status)
      .filter((entry) => !customerType || entry.customerType === customerType)
      .filter((entry) => !contactId || entry.contactId === contactId)
      .filter((entry) => !customerId || entry.customerId === customerId)
      .filter((entry) =>
        wordsMatch(q, [
          entry.number,
          entry.buyer.name,
          entry.buyer.contactPerson,
          entry.buyer.email,
          entry.buyer.city,
          entry.reference,
          entry.original?.number,
        ]),
      )
      // A range is one of days of issue: a draft has none.
      .filter(
        (entry) =>
          (!from && !to) ||
          (entry.issueDate !== null &&
            (!from || entry.issueDate >= from) &&
            (!to || entry.issueDate <= to)),
      )
      .filter((entry) => {
        if (!payment) return true;
        const owed = outstandingOf(entry);
        if (payment === "paid") return !entry.cancelledAt && owed <= 0;
        if (payment === "open") return owed > 0;
        return owed > 0 && entry.dueDate !== null && entry.dueDate < today;
      })
      .sort((a, b) => (a.id < b.id ? 1 : -1))
      .map((entry) => documentRow(entry, today));
    return json(page(rows, ctx.query));
  });

  router.get(`${documents}/products`, read, (ctx) => {
    const q = searchParam(ctx.query);
    const customerType = enumParam(ctx.query, "customerType", [
      "b2b",
      "b2c",
    ] as const);
    const language = enumParam(ctx.query, "language", ["en", "de"] as const);
    const problems = [
      ...(q
        ? []
        : [
            {
              field: "q",
              problems: ["q must be longer than or equal to 1 characters"],
            },
          ]),
      ...(customerType
        ? []
        : [
            {
              field: "customerType",
              problems: [
                "customerType must be one of the following values: b2b, b2c",
              ],
            },
          ]),
    ];
    if (!q || !customerType) throw validationFailed(problems);
    return json(productLookup(ctx.db, q, customerType, language ?? "de"));
  });

  // The bill of a form that is not saved yet: the page shows it while the
  // admin types. Reading is enough for it.
  router.post(`${documents}/preview`, read, async (ctx) => {
    const input = await ctx.body(zPreview);
    const taxTreatment = input.taxTreatment ?? "domestic";
    const taxFree =
      taxTreatment === "intra_community" || taxTreatment === "export";
    // Without a buyer there is no country: the rates of the One-Stop-Shop
    // are checked when the document is saved.
    const rates = taxFree
      ? [0]
      : taxTreatment === "oss"
        ? input.lines.map((line) => line.vatRate)
        : ctx.db.billing.settings.vatRates;
    const lines = linesOf(input.lines, taxTreatment, rates);
    const pricesIncludeVat = input.customerType === "b2c";
    return json({
      pricesIncludeVat,
      lines: lines.map((line, index) => ({
        line: index,
        vatRate: line.vatRate,
        lineTotal: line.lineTotal,
      })),
      totals: totalsOf(lines, input.shipping ?? 0, pricesIncludeVat),
    });
  });

  router.get(`${documents}/:id`, read, (ctx) =>
    json(
      documentResult(
        ctx.db,
        documentById(ctx.db, ctx.params.id ?? ""),
        ctx.now,
      ),
    ),
  );

  router.post(documents, manage, async (ctx) => {
    const { issue, vatIdConfirmation, idempotencyKey, ...input } =
      await ctx.body(zDocument);
    // The same key twice answers the first document: nothing is made twice.
    const earlier = idempotencyKey
      ? ctx.db.billing.documents.find(
          (entry) => entry.idempotencyKey === idempotencyKey,
        )
      : undefined;
    if (earlier) return json(documentResult(ctx.db, earlier, ctx.now), 201);
    const scope = scopeOf(ctx);
    const draft = draftFromInput(ctx.db, input as DocumentInput, ctx.now);
    draft.idempotencyKey = idempotencyKey ?? null;
    const created = {
      type: "document",
      id: draft.id,
      label: labelOf(draft),
      details: { kind: draft.kind },
    };
    if (issue) {
      // Issued in the same request, or nothing is kept: a refused issue
      // changes the draft not at all, and the draft is not stored.
      const before = ctx.db.billing.audit.length;
      audit(scope, "document.create", created);
      try {
        issueDocument(scope, draft, vatIdConfirmation);
      } catch (error) {
        ctx.db.billing.audit.length = before;
        throw error;
      }
    } else {
      audit(scope, "document.create", created);
    }
    ctx.db.billing.documents.push(draft);
    return json(documentResult(ctx.db, draft, ctx.now), 201);
  });

  // A draft from a priced request of the wholesale site (24): one line per
  // pack size, by the carton.
  router.post(
    `${documents}/from-quotation/:quotationId`,
    manage,
    async (ctx) => {
      const input = await ctx.body(
        z.strictObject({
          kind: opt(z.enum(["quote", "delivery_note", "invoice"])),
        }),
      );
      const quotation = ctx.db.quotations.find(
        (entry) => entry.id === ctx.params.quotationId,
      );
      if (!quotation) {
        throw fail(404, "QUOTATION_NOT_FOUND", "Quotation not found.");
      }
      if (quotation.items.some((item) => item.unitPrice === null)) {
        throw fail(
          409,
          "BILLING_DOCUMENT_STATE",
          "This request has no prices yet. Price it first.",
        );
      }
      const lines = linesOf(
        quotation.items.map((item) => ({
          description: [
            item.brand,
            item.name,
            `${item.packSize.value} ${item.packSize.unit}`,
            `(${item.carton.units} / Karton)`,
          ]
            .filter(Boolean)
            .join(" "),
          sku: item.sku,
          productId: item.productId,
          variantId: item.skuId,
          unit: "Karton",
          quantity: item.cartons,
          unitPrice: item.unitPrice ?? 0,
          vatRate: item.vatRate,
        })),
        "domestic",
        // The rates of the catalogue stand: the request was priced with them.
        quotation.items.map((item) => item.vatRate),
      );
      const draft = blankDocument(ctx.now, {
        kind: input.kind ?? "quote",
        customerType: "b2b",
        taxTreatment: "domestic",
        buyer: {
          name: quotation.contact.company,
          contactPerson: quotation.contact.name,
          street: null,
          additionalLine: null,
          postalCode: null,
          city: quotation.contact.city ?? null,
          countryCode: "DE",
          email: quotation.contact.email,
          phone: null,
          website: null,
          vatId: null,
          taxNumber: null,
          registration: null,
          buyerReference: null,
        },
        language: "de",
        reference: quotation.number,
        lines,
        shipping: 0,
        totals: totalsOf(lines, 0, false),
        quotationId: quotation.id,
      });
      ctx.db.billing.documents.push(draft);
      audit(scopeOf(ctx), "document.create", {
        type: "document",
        id: draft.id,
        label: labelOf(draft),
        details: { quotation: quotation.number },
      });
      return json(documentResult(ctx.db, draft, ctx.now), 201);
    },
  );

  router.put(`${documents}/:id`, manage, async (ctx) => {
    const document = documentById(ctx.db, ctx.params.id ?? "");
    // `issue` belongs to the creation; a saved draft is issued with its own step.
    const {
      issue: _issue,
      vatIdConfirmation: _confirmation,
      idempotencyKey: _key,
      ...input
    } = await ctx.body(zDocument);
    if (document.status !== "draft") throw lockedError();
    if (input.kind !== document.kind) {
      throw validationFailed([
        {
          field: "kind",
          problems: ["the kind of a document cannot be changed"],
        },
      ]);
    }
    applyDraft(
      document,
      draftFromInput(ctx.db, input as DocumentInput, ctx.now),
    );
    audit(scopeOf(ctx), "document.update", {
      type: "document",
      id: document.id,
      label: labelOf(document),
    });
    return json(documentResult(ctx.db, document, ctx.now));
  });

  router.delete(`${documents}/:id`, manage, (ctx) => {
    const document = documentById(ctx.db, ctx.params.id ?? "");
    if (document.status !== "draft") throw lockedError();
    ctx.db.billing.documents = ctx.db.billing.documents.filter(
      (entry) => entry.id !== document.id,
    );
    audit(scopeOf(ctx), "document.delete", {
      type: "document",
      id: document.id,
      label: labelOf(document),
    });
    return noContent();
  });

  router.post(`${documents}/:id/issue`, manage, async (ctx) => {
    const document = documentById(ctx.db, ctx.params.id ?? "");
    const input = await ctx.body(zIssue);
    issueDocument(scopeOf(ctx), document, input.vatIdConfirmation);
    return json(documentResult(ctx.db, document, ctx.now));
  });

  // A quotation becomes a delivery note or an invoice, a delivery note an
  // invoice: a new draft with the same buyer and lines.
  router.post(`${documents}/:id/convert`, manage, async (ctx) => {
    const source = documentById(ctx.db, ctx.params.id ?? "");
    const { to } = await ctx.body(
      z.strictObject({ to: z.enum(["delivery_note", "invoice"]) }),
    );
    const draft = convertDocument(scopeOf(ctx), source, to);
    return json(documentResult(ctx.db, draft, ctx.now), 201);
  });

  router.post(`${documents}/:id/status`, manage, async (ctx) => {
    const document = documentById(ctx.db, ctx.params.id ?? "");
    const { status } = await ctx.body(
      z.strictObject({ status: z.enum(["accepted", "declined"]) }),
    );
    if (document.kind !== "quote" || document.status === "draft") {
      throw fail(
        409,
        "BILLING_DOCUMENT_STATE",
        "Only an issued quotation is accepted or declined.",
        { kind: document.kind, status: document.status },
      );
    }
    document.status = status;
    document.updatedAt = iso(ctx.now);
    audit(scopeOf(ctx), "document.quote_status", {
      type: "document",
      id: document.id,
      label: labelOf(document),
      details: { status },
    });
    return json(documentResult(ctx.db, document, ctx.now));
  });

  // Cancelling and correcting answer the new document, not the invoice.
  router.post(`${documents}/:id/cancel`, manage, async (ctx) => {
    const invoice = correctableInvoice(ctx.db, ctx.params.id ?? "");
    const { reason } = await ctx.body(zReason);
    const created = issueCorrecting(
      scopeOf(ctx),
      invoice,
      "cancellation",
      remainingBill(ctx.db, invoice),
      reason,
    );
    return json(documentResult(ctx.db, created, ctx.now), 201);
  });

  router.post(`${documents}/:id/correct`, manage, async (ctx) => {
    const invoice = correctableInvoice(ctx.db, ctx.params.id ?? "");
    const input = await ctx.body(zCorrect);
    const result = correctionOf(
      remainingBill(ctx.db, invoice),
      invoice.lines.length,
      input.lines,
      input.shipping ?? 0,
    );
    if ("error" in result) {
      throw fail(
        400,
        "BILLING_CORRECTION_INVALID",
        CORRECTION_MESSAGES[result.error.problem],
        result.error,
      );
    }
    const created = issueCorrecting(
      scopeOf(ctx),
      invoice,
      "correction",
      result.bill,
      input.reason,
    );
    return json(documentResult(ctx.db, created, ctx.now), 201);
  });

  router.post(`${documents}/:id/payments`, manage, async (ctx) => {
    const invoice = issuedInvoice(
      ctx.db,
      ctx.params.id ?? "",
      "Payments and reminders belong to an issued invoice.",
    );
    const input = await ctx.body(zPayment);
    recordPayment(scopeOf(ctx), invoice, input);
    return json(documentResult(ctx.db, invoice, ctx.now), 201);
  });

  // A payment entered by mistake is voided, not deleted: it stays in the
  // list with the reason.
  router.post(`${documents}/payments/:paymentId/void`, manage, async (ctx) => {
    const payment = ctx.db.billing.payments.find(
      (entry) => entry.id === ctx.params.paymentId,
    );
    if (!payment) {
      throw fail(404, "BILLING_PAYMENT_NOT_FOUND", "Payment not found.");
    }
    const { reason } = await ctx.body(zReason);
    if (payment.voidedAt) {
      throw fail(
        409,
        "BILLING_PAYMENT_INVALID",
        "This payment is void already.",
      );
    }
    assertOpen(ctx.db, payment.date, "date");
    const invoice = documentById(ctx.db, payment.documentId);
    if (invoice.paidAmount - payment.amount < 0) {
      throw fail(
        409,
        "BILLING_PAYMENT_INVALID",
        "Without this payment more would be paid back than was received.",
      );
    }
    payment.voidedAt = iso(ctx.now);
    payment.voidReason = reason;
    invoice.paidAmount -= payment.amount;
    invoice.settledAt = outstandingOf(invoice) === 0 ? iso(ctx.now) : null;
    invoice.updatedAt = iso(ctx.now);
    audit(scopeOf(ctx), "payment.void", {
      type: "payment",
      id: payment.id,
      label: invoice.number,
      details: { amount: payment.amount, reason },
    });
    return json(documentResult(ctx.db, invoice, ctx.now));
  });

  // The next reminder of an overdue invoice. Its level, its fee and its
  // texts come from the settings; each level has its earliest day.
  router.post(`${documents}/:id/reminders`, manage, async (ctx) => {
    const invoice = issuedInvoice(
      ctx.db,
      ctx.params.id ?? "",
      "Payments and reminders belong to an issued invoice.",
    );
    const input = await ctx.body(z.strictObject({ send: opt(z.boolean()) }));
    const settings = ctx.db.billing.settings;
    const today = todayOf(ctx.now);
    const outstanding = outstandingOf(invoice);
    const dueDate = invoice.dueDate;
    if (outstanding <= 0 || !dueDate || dueDate >= today) {
      throw fail(
        409,
        "BILLING_DOCUMENT_STATE",
        "Only an invoice that is overdue gets a reminder.",
        { outstanding: Math.max(0, outstanding), dueDate },
      );
    }
    const level = invoice.reminders.length + 1;
    const rule = settings.reminders[level - 1];
    if (!rule) {
      throw fail(
        409,
        "BILLING_DOCUMENT_STATE",
        "This invoice has had every reminder of the settings.",
        { levels: settings.reminders.length },
      );
    }
    const earliest = addDays(dueDate, rule.afterDays);
    if (today < earliest) {
      throw fail(
        409,
        "BILLING_DOCUMENT_STATE",
        `This reminder can be written from ${earliest}.`,
        { level, from: earliest },
      );
    }
    const recipient = invoice.buyer.email;
    if (input.send && !recipient) {
      throw validationFailed([
        { field: "to", problems: ["to is required: the buyer has no email"] },
      ]);
    }
    const language = invoice.language;
    const payBy = addDays(today, rule.payWithinDays);
    invoice.reminders.push({
      level,
      date: today,
      dueDate: payBy,
      outstanding,
      fee: rule.fee,
      title: rule.title[language],
      text: fill(rule.text[language], {
        number: invoice.number ?? "",
        date: invoice.issueDate ? printedDay(invoice.issueDate, language) : "",
        dueDate: printedDay(payBy, language),
      }),
      sentAt: input.send ? iso(ctx.now) : null,
    });
    invoice.updatedAt = iso(ctx.now);
    audit(scopeOf(ctx), "document.remind", {
      type: "document",
      id: invoice.id,
      label: invoice.number,
      details: {
        level,
        outstanding,
        ...(input.send && recipient ? { sentTo: recipient } : {}),
      },
    });
    return json(documentResult(ctx.db, invoice, ctx.now), 201);
  });

  // Sends the PDF by email. The mock sends nothing and notes the address.
  router.post(`${documents}/:id/send`, manage, async (ctx) => {
    const document = documentById(ctx.db, ctx.params.id ?? "");
    const input = await ctx.body(
      z.strictObject({
        to: opt(zEmail),
        message: opt(z.string().max(2000)),
      }),
    );
    if (document.status === "draft") {
      throw fail(
        409,
        "BILLING_DOCUMENT_STATE",
        "Issue the document before sending it.",
      );
    }
    const to = input.to ?? document.buyer.email;
    if (!to) {
      throw validationFailed([
        { field: "to", problems: ["to is required: the buyer has no email"] },
      ]);
    }
    document.sentAt = iso(ctx.now);
    document.sentTo = to;
    document.updatedAt = iso(ctx.now);
    audit(scopeOf(ctx), "document.send", {
      type: "document",
      id: document.id,
      label: labelOf(document),
      details: { to },
    });
    return json(documentResult(ctx.db, document, ctx.now));
  });

  router.get(`${documents}/:id/pdf`, read, (ctx) => {
    const document = documentById(ctx.db, ctx.params.id ?? "");
    return sendFile(
      documentPdf(ctx.db, document),
      pdfNameOf(document),
      "application/pdf",
      "inline",
    );
  });

  router.get(`${documents}/:id/reminders/:level/pdf`, read, (ctx) => {
    const document = documentById(ctx.db, ctx.params.id ?? "");
    const level = Number(ctx.params.level);
    const reminder = document.reminders.find((entry) => entry.level === level);
    if (!reminder) {
      throw fail(
        404,
        "BILLING_DOCUMENT_NOT_FOUND",
        "This invoice has no reminder of that level.",
      );
    }
    return sendFile(
      reminderPdf(document, level),
      `${reminder.title}-${document.number ?? ""}.pdf`.replace(/\s+/g, "-"),
      "application/pdf",
      "inline",
    );
  });

  // The XRechnung of an issued invoice for a business. The copy for the
  // archive is kept at the first download.
  router.get(`${documents}/:id/xml`, read, (ctx) => {
    const document = documentById(ctx.db, ctx.params.id ?? "");
    if (!carriesEInvoice(document) || !document.number) {
      throw fail(
        409,
        "BILLING_DOCUMENT_STATE",
        "Only an issued invoice for a business customer can be written as an electronic invoice.",
      );
    }
    const missing = xrechnungMissing(document);
    if (missing.length > 0) {
      throw fail(
        409,
        "BILLING_DOCUMENT_INCOMPLETE",
        "The XRechnung needs details this invoice does not have.",
        { missing },
      );
    }
    const xml = documentXml(document);
    const name = `${document.number}.xml`;
    const kept = ctx.db.billing.files.some(
      (file) => file.ownerId === document.id && file.purpose === "issued_xml",
    );
    if (!kept) {
      storeFile(
        ctx.db,
        ctx.now,
        {
          bytes: new TextEncoder().encode(xml),
          name,
          contentType: "application/xml",
        },
        "issued_xml",
        ctx.db.billing.settings.retention.documentsYears,
        { type: "document", id: document.id },
      );
    }
    return sendFile(xml, name, "application/xml", "attachment");
  });

  // ---- Entries -----------------------------------------------------------------------

  router.get(entries, read, (ctx) => {
    const type = enumParam(ctx.query, "type", ["expense", "income"] as const);
    const category = textParam(ctx.query, "category", 40);
    const state = enumParam(ctx.query, "state", [
      "open",
      "paid",
      "void",
    ] as const);
    const contactId = idParam(ctx.query, "contactId");
    const q = searchParam(ctx.query);
    const from = dayParam(ctx.query, "from");
    const to = dayParam(ctx.query, "to");
    const rows = ctx.db.billing.entries
      .filter((entry) => !type || entry.type === type)
      .filter((entry) => !category || entry.category === category)
      .filter((entry) => !contactId || entry.contactId === contactId)
      .filter((entry) => !from || entry.date >= from)
      .filter((entry) => !to || entry.date <= to)
      .filter((entry) =>
        wordsMatch(q, [
          entry.partyName,
          entry.number,
          entry.description,
          entry.partyVatId,
        ]),
      )
      // Void entries show only when they are asked for.
      .filter((entry) => {
        if (state === "void") return Boolean(entry.voidedAt);
        if (entry.voidedAt) return false;
        if (state === "paid") return entry.gross === entry.paidAmount;
        if (state === "open") return entry.gross !== entry.paidAmount;
        return true;
      })
      .sort((a, b) =>
        a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1,
      )
      .map((entry) => entryView(ctx.db, entry));
    return json(page(rows, ctx.query));
  });

  router.post(`${entries}/e-invoice`, manage, async (ctx) =>
    json(readEInvoice(scopeOf(ctx), await uploadedFile(ctx.request))),
  );

  router.get(`${entries}/:id`, read, (ctx) =>
    json(entryResult(ctx.db, entryById(ctx.db, ctx.params.id ?? ""))),
  );

  router.post(entries, manage, async (ctx) => {
    const input = (await ctx.body(zEntry)) as BillingEntryInput;
    return json(entryResult(ctx.db, createEntry(scopeOf(ctx), input)), 201);
  });

  router.put(`${entries}/:id`, manage, async (ctx) => {
    const entry = entryById(ctx.db, ctx.params.id ?? "");
    // `paid` is read when creating only: a payment has its own step.
    const input = (await ctx.body(zEntry)) as BillingEntryInput;
    updateEntry(scopeOf(ctx), entry, input);
    return json(entryResult(ctx.db, entry));
  });

  router.post(`${entries}/:id/void`, manage, async (ctx) => {
    const entry = entryById(ctx.db, ctx.params.id ?? "");
    const { reason } = await ctx.body(zReason);
    voidEntry(scopeOf(ctx), entry, reason);
    return json(entryResult(ctx.db, entry));
  });

  router.post(`${entries}/:id/payments`, manage, async (ctx) => {
    const entry = entryById(ctx.db, ctx.params.id ?? "");
    addEntryPayment(scopeOf(ctx), entry, await ctx.body(zEntryPayment));
    return json(entryResult(ctx.db, entry), 201);
  });

  router.post(
    `${entries}/:id/payments/:paymentId/void`,
    manage,
    async (ctx) => {
      const entry = entryById(ctx.db, ctx.params.id ?? "");
      const { reason } = await ctx.body(zReason);
      voidEntryPayment(scopeOf(ctx), entry, ctx.params.paymentId ?? "", reason);
      return json(entryResult(ctx.db, entry));
    },
  );

  // ---- Files -------------------------------------------------------------------------

  const fileById = (db: Db, id: string) => {
    const found = db.billing.files.find((entry) => entry.id === id);
    if (!found) throw fail(404, "BILLING_FILE_NOT_FOUND", "File not found.");
    return found;
  };

  // A receipt: a PDF, a picture or an XML file. What it is, its first
  // bytes say; the name and the browser's claim are not trusted.
  router.post(`${base}/files`, manage, async (ctx) => {
    const upload = await uploadedFile(ctx.request);
    const contentType = detectContentType(upload.bytes);
    if (!contentType) {
      throw fail(
        400,
        "BILLING_FILE_INVALID",
        "Only PDF, JPEG, PNG, WebP and XML files are kept.",
      );
    }
    const file = storeFile(
      ctx.db,
      ctx.now,
      { ...upload, contentType },
      "receipt",
      ctx.db.billing.settings.retention.documentsYears,
    );
    audit(scopeOf(ctx), "file.upload", {
      type: "file",
      id: file.id,
      label: file.name,
      details: { purpose: file.purpose, size: file.size },
    });
    return json(fileView(file), 201);
  });

  router.get(`${base}/files/:id`, read, (ctx) => {
    const file = fileById(ctx.db, ctx.params.id ?? "");
    return sendFile(file.bytes, file.name, file.contentType, "inline");
  });

  // An upload that belongs to no record yet can go. A file of a record
  // stays until the law lets it go.
  router.delete(`${base}/files/:id`, manage, (ctx) => {
    const file = fileById(ctx.db, ctx.params.id ?? "");
    if (file.ownerId && todayOf(ctx.now) <= file.retainUntil) {
      throw fail(
        409,
        "BILLING_RETENTION_ACTIVE",
        `This file must be kept until ${file.retainUntil}.`,
        { retainUntil: file.retainUntil },
      );
    }
    ctx.db.billing.files = ctx.db.billing.files.filter(
      (entry) => entry.id !== file.id,
    );
    audit(scopeOf(ctx), "file.delete", {
      type: "file",
      id: file.id,
      label: file.name,
    });
    return noContent();
  });

  // ---- Dashboard and reports ---------------------------------------------------------

  router.get(`${base}/dashboard`, read, (ctx) => {
    const from = dayParam(ctx.query, "from");
    const to = dayParam(ctx.query, "to");
    const segment = enumParam(ctx.query, "segment", [
      "all",
      "b2b",
      "b2c",
    ] as const);
    const today = todayOf(ctx.now);
    assertOrder(from ?? `${today.slice(0, 7)}-01`, to ?? today);
    return json(dashboard(ctx.db, { from, to, segment }, ctx.now));
  });

  router.get(`${base}/vat-returns`, read, (ctx) =>
    json(vatPeriods(ctx.db, yearParam(ctx), ctx.now)),
  );

  router.get(`${base}/vat-returns/:period`, read, (ctx) =>
    json(vatReturn(ctx.db, ctx.params.period ?? "", ctx.now)),
  );

  router.post(`${base}/vat-returns/:period/file`, manage, (ctx) =>
    json(fileVatReturn(scopeOf(ctx), ctx.params.period ?? "")),
  );

  router.post(`${base}/vat-returns/:period/reopen`, manage, async (ctx) => {
    const { reason } = await ctx.body(zReason);
    return json(reopenVatReturn(scopeOf(ctx), ctx.params.period ?? "", reason));
  });

  router.get(`${base}/reports/eur`, read, (ctx) =>
    json(eur(ctx.db, rangeParam(ctx.query))),
  );

  router.get(`${base}/reports/oss`, read, (ctx) => {
    const quarter = ctx.query.get("quarter")
      ? intParam(ctx.query, "quarter", 1, 1, 4)
      : undefined;
    return json(ossReport(ctx.db, yearParam(ctx), quarter));
  });

  router.get(`${base}/reports/thresholds`, read, (ctx) =>
    json(thresholds(ctx.db, yearParam(ctx))),
  );

  // ---- Exports -----------------------------------------------------------------------

  router.get(`${base}/exports/csv`, read, (ctx) => {
    const type = enumParam(ctx.query, "type", [
      "invoices",
      "income",
      "expenses",
      "vat",
    ] as const);
    if (!type) {
      throw validationFailed([
        {
          field: "type",
          problems: [
            "type must be one of the following values: invoices, income, expenses, vat",
          ],
        },
      ]);
    }
    const file = csvExport(ctx.db, type, rangeParam(ctx.query));
    return sendFile(
      file.content,
      file.name,
      "text/csv; charset=utf-8",
      "attachment",
    );
  });

  /** A DATEV batch covers days of one calendar year. */
  const datevRange = (query: URLSearchParams) => {
    const range = rangeParam(query);
    if (range.from.slice(0, 4) !== range.to.slice(0, 4)) {
      throw validationFailed([
        {
          field: "to",
          problems: ["a DATEV batch covers days of one calendar year"],
        },
      ]);
    }
    return range;
  };

  router.get(`${base}/exports/datev/preview`, read, (ctx) =>
    json(datevPreview(ctx.db, datevRange(ctx.query))),
  );

  router.get(`${base}/exports/datev`, read, (ctx) => {
    const file = datevExport(ctx.db, datevRange(ctx.query));
    return sendFile(
      file.content,
      file.name,
      "text/csv; charset=windows-1252",
      "attachment",
    );
  });

  // ---- Register ----------------------------------------------------------------------

  router.get(`${base}/register`, read, (ctx) => {
    const from = dayParam(ctx.query, "from");
    const to = dayParam(ctx.query, "to");
    const { rows, sums } = registerRows(ctx.db, {
      source: enumParam(ctx.query, "source", ["shop", "billing"] as const),
      type: enumParam(ctx.query, "type", [
        "invoice",
        "cancellation",
        "correction",
      ] as const),
      q: textParam(ctx.query, "q", 40),
      from,
      to,
    });
    // The sums are those of everything the filters match, not of the page.
    return json({ ...page(rows, ctx.query), sums });
  });

  router.get(`${base}/register/numbering`, read, (ctx) =>
    json(numbering(ctx.db, yearParam(ctx))),
  );

  // ---- Webshop -----------------------------------------------------------------------

  router.get(`${base}/shop/orders`, read, (ctx) => {
    const { rows, summary } = shopOrders(ctx.db, {
      from: dayParam(ctx.query, "from"),
      to: dayParam(ctx.query, "to"),
      state: enumParam(ctx.query, "state", ["all", "attention"] as const),
      orderNumber: textParam(ctx.query, "orderNumber", 40),
    });
    return json({ ...page(rows, ctx.query), summary });
  });

  router.post(
    `${base}/shop/orders/:orderId/cancellation-invoice`,
    manage,
    (ctx) =>
      json(issueShopCancellation(scopeOf(ctx), ctx.params.orderId ?? ""), 201),
  );

  router.get(`${base}/shop/invoice-check`, read, (ctx) => {
    const from = dayParam(ctx.query, "from");
    const to = dayParam(ctx.query, "to");
    return json(invoiceCheck(ctx.db, { from, to }, ctx.now));
  });

  // ---- Audit -------------------------------------------------------------------------

  router.get(`${base}/audit`, read, (ctx) => {
    const entityType = textParam(ctx.query, "entityType", 40);
    const entityId = textParam(ctx.query, "entityId", 100);
    const action = textParam(ctx.query, "action", 60);
    const rows = ctx.db.billing.audit
      .filter((entry) => !entityType || entry.entityType === entityType)
      .filter((entry) => !entityId || entry.entityId === entityId)
      .filter((entry) => !action || entry.action === action)
      .sort((a, b) =>
        a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1,
      );
    return json(page(rows, ctx.query));
  });
}
