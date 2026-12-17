import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/errors";
import type { BillingSettings } from "@/lib/api/types";
import { BILLING_TEXT } from "../text";
import {
  buildDocument,
  emptyLine,
  isBlankLine,
  lineField,
  lineOfProduct,
  newDraft,
  previewOf,
  sortProblems,
  taxTreatmentsOf,
  type DocumentDraft,
  type LineDraft,
} from "./document-model";

// The form of a document holds text; these are the rules that turn it into
// the body of the API and sort what the API refuses to the fields.

const settings = {
  vatRates: [0, 700, 1900],
  defaultVatRate: 700,
  paymentTermDays: 14,
} as unknown as BillingSettings;

const en = BILLING_TEXT.en;
const de = BILLING_TEXT.de;

function line(changes: Partial<LineDraft>): LineDraft {
  return { ...emptyLine(700), ...changes };
}

function draft(changes: Partial<DocumentDraft> = {}): DocumentDraft {
  return { ...newDraft("invoice", settings, "2026-12-17"), ...changes };
}

const contact = {
  source: "contact" as const,
  id: "c1",
  name: "Bio Markt Köln GmbH",
  contactPerson: null,
  addressLines: ["Aachener Str. 12", "50674 Köln"],
  countryCode: "DE",
  email: null,
  vatId: null,
  paymentTermDays: 30,
};

describe("a new document", () => {
  it("starts as section 17 says: German, delivered today, one line at the default rate", () => {
    const invoice = newDraft("invoice", settings, "2026-12-17");
    expect(invoice.kind).toBe("invoice");
    expect(invoice.language).toBe("de");
    expect(invoice.customerType).toBe("b2b");
    expect(invoice.serviceDate).toBe("2026-12-17");
    expect(invoice.paymentTermDays).toBe("");
    expect(invoice.lines).toHaveLength(1);
    expect(invoice.lines[0]?.vatRate).toBe(700);
    expect(isBlankLine(invoice.lines[0] as LineDraft)).toBe(true);
  });

  it("leaves the delivery date of a quotation empty", () => {
    expect(newDraft("quote", settings, "2026-12-17").serviceDate).toBe("");
  });

  it("offers the tax treatments of the customer type", () => {
    expect(taxTreatmentsOf("b2b")).toEqual([
      "domestic",
      "intra_community",
      "export",
    ]);
    expect(taxTreatmentsOf("b2c")).toEqual(["domestic", "export", "oss"]);
  });
});

describe("a picked product", () => {
  it("fills the line with the API's price; a wholesale article leaves the price open", () => {
    const retail = lineOfProduct(
      line({}),
      {
        source: "retail",
        productId: "p1",
        variantId: "v1",
        sku: "RF-ATTA-5",
        description: "Chakki Atta 5 kg",
        unit: "Stk",
        vatRate: 700,
        unitPrice: 1099,
      },
      "de",
    );
    expect(retail.unitPrice).toBe("10,99");
    expect(retail.variantId).toBe("v1");
    expect(retail.vatRate).toBe(700);

    const wholesale = lineOfProduct(
      line({ unitPrice: "3,00" }),
      {
        source: "wholesale",
        productId: "w1",
        variantId: null,
        sku: "WS-1",
        description: "Basmati 20 kg",
        unit: "Karton",
        vatRate: 700,
        unitPrice: null,
        unitsPerCarton: 4,
      },
      "de",
    );
    expect(wholesale.unitPrice).toBe("");
    expect(wholesale.variantId).toBeNull();
  });
});

describe("what the preview is asked", () => {
  it("is nothing while no line has a quantity and a price", () => {
    expect(previewOf(draft(), "de")).toBeNull();
    expect(
      previewOf(draft({ lines: [line({ description: "Reis" })] }), "de"),
    ).toBeNull();
  });

  it("sends the lines that are far enough, with the keys of the form lines", () => {
    const first = line({
      description: "Reis",
      quantity: "2",
      unitPrice: "25,00",
    });
    const blank = line({});
    const second = line({
      description: "Gewürze",
      quantity: "1,5",
      unitPrice: "50",
      discountPercent: "10",
      vatRate: 1900,
    });
    const asked = previewOf(
      draft({ lines: [first, blank, second], shipping: "10,00" }),
      "de",
    );
    expect(asked?.keys).toEqual([first.key, second.key]);
    expect(asked?.input).toEqual({
      customerType: "b2b",
      taxTreatment: "domestic",
      lines: [
        { description: "Reis", quantity: 2, unitPrice: 2500, vatRate: 700 },
        {
          description: "Gewürze",
          quantity: 1.5,
          unitPrice: 5000,
          vatRate: 1900,
          discountPercent: 10,
        },
      ],
      shipping: 1000,
    });
  });

  it("leaves a line out whose number is none", () => {
    const wrong = line({
      description: "Reis",
      quantity: "zwei",
      unitPrice: "5",
    });
    expect(previewOf(draft({ lines: [wrong] }), "de")).toBeNull();
  });
});

describe("the body of a document", () => {
  it("asks for a customer and for a line", () => {
    const built = buildDocument(draft(), "en", en);
    expect(built.input).toBeNull();
    expect(built.errors.party).toBe(en.documents.customerRequired);
    expect(built.errors.lines).toBe(en.documents.linesRequired);
  });

  it("marks the field of a line that is not right", () => {
    const wrong = line({ description: "", quantity: "0", unitPrice: "abc" });
    const built = buildDocument(
      draft({ picked: contact, lines: [wrong] }),
      "en",
      en,
    );
    expect(built.input).toBeNull();
    expect(built.errors[lineField(wrong.key, "description")]).toBe(
      en.documents.lineDescriptionRequired,
    );
    expect(built.errors[lineField(wrong.key, "quantity")]).toBe(
      en.documents.lineQuantityInvalid,
    );
    expect(built.errors[lineField(wrong.key, "unitPrice")]).toBe(
      en.documents.linePriceInvalid,
    );
  });

  it("sends a picked contact by its id and no buyer", () => {
    const built = buildDocument(
      draft({
        picked: contact,
        lines: [
          line({ description: "Reis", quantity: "2", unitPrice: "25,00" }),
        ],
        paymentTermDays: "30",
      }),
      "de",
      de,
    );
    expect(built.errors).toEqual({});
    expect(built.input).toEqual({
      kind: "invoice",
      customerType: "b2b",
      taxTreatment: "domestic",
      contactId: "c1",
      lines: [
        { description: "Reis", quantity: 2, unitPrice: 2500, vatRate: 700 },
      ],
      language: "de",
      serviceDate: "2026-12-17",
      paymentTermDays: 30,
    });
  });

  it("sends the buyer fields of a new customer and leaves empty ones out", () => {
    const built = buildDocument(
      draft({
        kind: "quote",
        serviceDate: "",
        validUntil: "2027-01-15",
        paymentTermDays: "30",
        buyerOpen: true,
        buyer: {
          name: " Café Sonne ",
          contactPerson: "",
          street: "Hauptstr. 1",
          additionalLine: "",
          postalCode: "10115",
          city: "Berlin",
          countryCode: "de",
          email: "",
          vatId: "",
          buyerReference: "",
        },
        lines: [line({ description: "Tee", quantity: "1", unitPrice: "4,50" })],
      }),
      "de",
      de,
    );
    expect(built.input?.buyer).toEqual({
      name: "Café Sonne",
      countryCode: "DE",
      street: "Hauptstr. 1",
      postalCode: "10115",
      city: "Berlin",
    });
    expect(built.input?.contactId).toBeUndefined();
    // A payment term belongs to an invoice, a validity to a quotation.
    expect(built.input?.paymentTermDays).toBeUndefined();
    expect(built.input?.validUntil).toBe("2027-01-15");
    expect(built.input?.serviceDate).toBeUndefined();
  });

  it("never sets issue or an idempotency key: the form adds them", () => {
    const built = buildDocument(
      draft({
        picked: contact,
        lines: [line({ description: "Reis", quantity: "1", unitPrice: "1" })],
      }),
      "en",
      en,
    );
    expect(built.input).not.toHaveProperty("issue");
    expect(built.input).not.toHaveProperty("idempotencyKey");
  });
});

describe("what the API refuses, at the field", () => {
  it("puts a missing customer address at the street, in the words of the contract", () => {
    const error = new ApiError({
      status: 409,
      code: "BILLING_DOCUMENT_INCOMPLETE",
      message: "The document is incomplete.",
      details: { missing: ["buyer_address", "seller_tax_id"] },
    });
    const english = sortProblems(error, [], "en", en);
    expect(english.fields["buyer.street"]).toBe(
      "The customer's full address is missing.",
    );
    expect(english.openBuyer).toBe(true);
    expect(english.seller).toBe(true);
    expect(english.general).toHaveLength(1);

    const german = sortProblems(error, [], "de", de);
    expect(german.fields["buyer.street"]).toBe(
      "Vollständige Anschrift des Kunden fehlt.",
    );
  });

  it("finds the form line of a field the API names by its index", () => {
    const error = new ApiError({
      status: 400,
      code: "VALIDATION_FAILED",
      message: "Validation failed.",
      details: [
        { field: "lines.1.unitPrice", problems: ["must be a whole number"] },
        { field: "serviceDate", problems: ["must be a day"] },
      ],
    });
    const sorted = sortProblems(error, ["a", "b"], "en", en);
    expect(sorted.fields[lineField("b", "unitPrice")]).toBe(
      "Must be a whole number.",
    );
    expect(sorted.fields.serviceDate).toBe("Must be a day.");
    expect(sorted.general).toEqual([]);

    // The API's own words are English: German says so and adds them.
    const german = sortProblems(error, ["a", "b"], "de", de);
    expect(german.fields.serviceDate).toBe(
      `${de.documents.fieldInvalid} (Must be a day)`,
    );
  });

  it("puts a refused VAT ID at its confirmation and anything else above the buttons", () => {
    const vat = new ApiError({
      status: 409,
      code: "BILLING_VAT_ID_INVALID",
      message: "",
    });
    expect(
      sortProblems(vat, [], "en", en).fields.vatIdConfirmation,
    ).toBeTruthy();

    const locked = new ApiError({
      status: 409,
      code: "BILLING_DOCUMENT_LOCKED",
      message: "",
    });
    const sorted = sortProblems(locked, [], "en", en);
    expect(sorted.fields).toEqual({});
    expect(sorted.general).toEqual([en.errors.code.BILLING_DOCUMENT_LOCKED]);
  });
});
