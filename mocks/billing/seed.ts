// The demo data of billing (40). Everything is dated relative to the mock's
// clock and made with the same steps the routes take, so the numbers, the
// totals, the audit log and the reports agree with each other.
//
// Nothing here is dated more than 40 days back, except what belongs to the
// one filed VAT return: the quarter (or month) two before the running one.
// Its return is filed last, so that it locks nothing of the demo.

import type {
  BillingEntryInput,
  BillingPaymentMethod,
} from "../../src/lib/api/types/index.ts";
import type { AdminRecord, Db } from "../db.ts";
import { newId } from "../http.ts";
import { textPdf } from "../pdf.ts";
import { addDays, berlinDay, berlinMoment, iso } from "../time.ts";
import { audit, storeFile, type Scope } from "./common.ts";
import { periodKeyOf, printedDay, taxPeriod } from "./dates.ts";
import {
  convertDocument,
  draftFromInput,
  issueCorrecting,
  issueDocument,
  labelOf,
  recordPayment,
  remainingBill,
  type DocumentInput,
} from "./documents.ts";
import { createEntry, voidEntry } from "./entries.ts";
import { fileVatReturn } from "./reports.ts";
import { fill } from "./settings.ts";
import type { ContactRecord, DocumentRecord } from "./store.ts";
import { correctionOf } from "./totals.ts";

export function seedBilling(db: Db, now: number, owner: AdminRecord): void {
  const today = berlinDay(now);
  /** A moment some days ago, in the morning in Germany. */
  const at = (daysAgo: number, hour = 10) =>
    berlinMoment(addDays(today, -daysAgo), hour);
  const day = (daysAgo: number) => addDays(today, -daysAgo);
  const scope = (moment: number): Scope => ({ db, admin: owner, now: moment });

  // --- Contacts ---------------------------------------------------------------------

  const contact = (
    daysAgo: number,
    fields: Pick<ContactRecord, "roles" | "customerType" | "name"> &
      Partial<ContactRecord>,
    address: Partial<ContactRecord["address"]>,
  ): ContactRecord => {
    const moment = at(daysAgo);
    const record: ContactRecord = {
      id: newId(moment),
      contactPerson: null,
      email: null,
      phone: null,
      vatId: null,
      taxNumber: null,
      vatIdCheck: null,
      buyerReference: null,
      paymentTermDays: null,
      language: "de",
      customerId: null,
      cashAccounting: false,
      notes: null,
      archivedAt: null,
      createdAt: iso(moment),
      updatedAt: iso(moment),
      ...fields,
      address: {
        street: null,
        additionalLine: null,
        postalCode: null,
        city: null,
        countryCode: "DE",
        ...address,
      },
    };
    db.billing.contacts.push(record);
    audit(scope(moment), "contact.create", {
      type: "contact",
      id: record.id,
      label: record.name,
    });
    return record;
  };

  // A German business with a VAT id that was checked.
  const sharma = contact(
    70,
    {
      roles: ["customer"],
      customerType: "b2b",
      name: "Sharma Supermarkt GmbH",
      contactPerson: "Rajesh Sharma",
      email: "einkauf@sharma-supermarkt.example",
      phone: "+49 69 5550101",
      vatId: "DE811907980",
      vatIdCheck: {
        vatId: "DE811907980",
        status: "valid",
        checkedAt: iso(at(70, 11)),
        source: "vies",
        requestId: "WAPIAAAAY0Sharma01",
        name: "Sharma Supermarkt GmbH",
        address: "Kaiserstraße 48, 60329 Frankfurt am Main",
        note: null,
      },
      buyerReference: "04011000-12345-06",
      paymentTermDays: 14,
    },
    {
      street: "Kaiserstraße 48",
      postalCode: "60329",
      city: "Frankfurt am Main",
    },
  );
  // A consumer.
  const becker = contact(
    66,
    {
      roles: ["customer"],
      customerType: "b2c",
      name: "Anna Becker",
      email: "anna.becker@example.com",
    },
    { street: "Lindenweg 7", postalCode: "65183", city: "Wiesbaden" },
  );
  // A supplier. The mock's electronic invoice (CII) is one of this business.
  const gewuerz = contact(
    64,
    {
      roles: ["supplier"],
      customerType: "b2b",
      name: "Gewürzkontor Hamburg GmbH",
      email: "rechnung@gewuerzkontor.example",
      vatId: "DE811234567",
    },
    { street: "Speicherstraße 12", postalCode: "20457", city: "Hamburg" },
  );
  // A business in another EU country, for a tax-free delivery.
  const tandoor = contact(
    60,
    {
      roles: ["customer"],
      customerType: "b2b",
      name: "Tandoor Imports B.V.",
      contactPerson: "Sanne de Vries",
      email: "inkoop@tandoor-imports.example",
      vatId: "NL123456789B01",
      paymentTermDays: 30,
      language: "en",
    },
    {
      street: "Keizersgracht 221",
      postalCode: "1016 DV",
      city: "Amsterdam",
      countryCode: "NL",
    },
  );
  // An archived contact.
  const muehle = contact(
    58,
    {
      roles: ["customer"],
      customerType: "b2b",
      name: "Alte Mühle Catering",
      email: "kontakt@alte-muehle.example",
    },
    { street: "Mühlgasse 3", postalCode: "55116", city: "Mainz" },
  );
  muehle.archivedAt = iso(at(20));
  muehle.updatedAt = iso(at(20));
  audit(scope(at(20)), "contact.archive", {
    type: "contact",
    id: muehle.id,
    label: muehle.name,
  });
  // A business that buys and supplies.
  const verpackung = contact(
    55,
    {
      roles: ["customer", "supplier"],
      customerType: "b2b",
      name: "Rhein-Main Verpackung GmbH",
      contactPerson: "Petra Vogel",
      email: "buchhaltung@rm-verpackung.example",
      vatId: "DE129273398",
      buyerReference: "RMV-EK-2207",
      paymentTermDays: 30,
    },
    {
      street: "Industriestraße 19",
      postalCode: "63067",
      city: "Offenbach am Main",
    },
  );

  // --- Entries of the filed period, and nothing else in it -----------------------------

  const settings = db.billing.settings;
  const running = taxPeriod(periodKeyOf(today, settings.vatReturn.interval));
  const previous = taxPeriod(
    periodKeyOf(addDays(running.from, -1), settings.vatReturn.interval),
  );
  const filed = taxPeriod(
    periodKeyOf(addDays(previous.from, -1), settings.vatReturn.interval),
  );
  const entry = (moment: number, input: BillingEntryInput) =>
    createEntry(scope(moment), input);
  const rentDay = addDays(filed.to, -20);
  entry(berlinMoment(rentDay, 9), {
    type: "expense",
    date: rentDay,
    partyName: "Immobilien Hanauer Landstraße GbR",
    number: `MIETE-${rentDay.slice(0, 7)}`,
    description: "Miete Lager und Büro",
    category: "rent",
    lines: [{ vatRate: 1900, amount: 119000 }],
    paid: { date: rentDay, method: "bank_transfer" },
  });

  // --- Documents, the oldest first ------------------------------------------------------

  const make = (
    daysAgo: number,
    input: DocumentInput,
    issue = true,
  ): DocumentRecord => {
    const moment = at(daysAgo);
    const draft = draftFromInput(db, input, moment);
    audit(scope(moment), "document.create", {
      type: "document",
      id: draft.id,
      label: labelOf(draft),
      details: { kind: draft.kind },
    });
    if (issue) issueDocument(scope(at(daysAgo, 11)), draft);
    db.billing.documents.push(draft);
    return draft;
  };
  const pay = (
    invoice: DocumentRecord,
    daysAgo: number,
    amount: number,
    method: BillingPaymentMethod = "bank_transfer",
  ) =>
    recordPayment(scope(at(daysAgo, 14)), invoice, {
      amount,
      date: day(daysAgo),
      method,
      reference: invoice.number ?? undefined,
    });

  const rice = {
    description: "Basmati Reis 5 kg",
    quantity: 10,
    unitPrice: 500,
    vatRate: 700,
  };
  const tin = {
    description: "Edelstahl Dose",
    quantity: 5,
    unitPrice: 1000,
    vatRate: 1900,
  };

  // An issued invoice that is open and overdue, with its first reminder.
  // 100.00 at 7 % and 50.00 at 19 %, shipping 10.00: gross 177.60.
  const overdue = make(40, {
    kind: "invoice",
    customerType: "b2b",
    contactId: sharma.id,
    reference: "Bestellung 4471",
    lines: [{ ...rice, quantity: 20 }, tin],
    shipping: 1000,
  });
  {
    const rule = settings.reminders[0];
    if (rule && overdue.dueDate) {
      const written = day(15);
      const payBy = addDays(written, rule.payWithinDays);
      overdue.reminders.push({
        level: 1,
        date: written,
        dueDate: payBy,
        outstanding: overdue.totals.gross,
        fee: rule.fee,
        title: rule.title[overdue.language],
        text: fill(rule.text[overdue.language], {
          number: overdue.number ?? "",
          date: printedDay(overdue.issueDate ?? written, overdue.language),
          dueDate: printedDay(payBy, overdue.language),
        }),
        sentAt: iso(at(15, 12)),
      });
      audit(scope(at(15, 12)), "document.remind", {
        type: "document",
        id: overdue.id,
        label: overdue.number,
        details: {
          level: 1,
          outstanding: overdue.totals.gross,
          sentTo: overdue.buyer.email,
        },
      });
    }
  }

  // A quotation that was accepted: its invoice follows from it.
  const acceptedQuote = make(35, {
    kind: "quote",
    customerType: "b2b",
    contactId: sharma.id,
    validUntil: day(5),
    lines: [
      {
        description: "Toor Dal 1 kg",
        quantity: 60,
        unitPrice: 289,
        vatRate: 700,
      },
      {
        description: "Reines Kuh-Ghee 500 g",
        quantity: 24,
        unitPrice: 899,
        vatRate: 700,
      },
    ],
    shipping: 1500,
  });
  const followUp = convertDocument(scope(at(33)), acceptedQuote, "invoice");
  followUp.paymentTermDays = 60;
  issueDocument(scope(at(33, 11)), followUp);

  // An invoice that is partly paid, not yet due.
  const partly = make(30, {
    kind: "invoice",
    customerType: "b2b",
    contactId: verpackung.id,
    lines: [
      {
        description: "Masala Chai 250 g",
        quantity: 40,
        unitPrice: 420,
        vatRate: 700,
      },
      { ...tin, quantity: 12 },
    ],
    shipping: 800,
  });
  pay(partly, 20, 15000);

  // An invoice that is paid in full.
  const paid = make(28, {
    kind: "invoice",
    customerType: "b2b",
    contactId: sharma.id,
    lines: [rice, tin],
    shipping: 1000,
  });
  pay(paid, 18, paid.totals.gross);

  // An invoice for a consumer, paid, then corrected: money is owed back.
  const corrected = make(25, {
    kind: "invoice",
    customerType: "b2c",
    contactId: becker.id,
    lines: [
      {
        description: "Basmati Reis 5 kg",
        quantity: 12,
        unitPrice: 1290,
        vatRate: 700,
      },
      {
        description: "Edelstahl Dose",
        quantity: 2,
        unitPrice: 2499,
        vatRate: 1900,
      },
    ],
  });
  pay(corrected, 22, corrected.totals.gross, "paypal");
  {
    const result = correctionOf(
      remainingBill(db, corrected),
      corrected.lines.length,
      [{ line: 1, quantity: 1 }],
      0,
    );
    if ("bill" in result) {
      issueCorrecting(
        scope(at(10)),
        corrected,
        "correction",
        result.bill,
        "Eine Dose kam beschädigt an.",
      );
    }
  }

  // An invoice that was cancelled before anything was paid.
  const cancelled = make(21, {
    kind: "invoice",
    customerType: "b2b",
    contactId: sharma.id,
    lines: [{ ...rice, quantity: 30 }],
  });
  issueCorrecting(
    scope(at(19)),
    cancelled,
    "cancellation",
    remainingBill(db, cancelled),
    "Bestellung doppelt erfasst.",
  );

  // A quotation that waits for its answer.
  make(18, {
    kind: "quote",
    customerType: "b2b",
    contactId: verpackung.id,
    validUntil: day(-12),
    lines: [
      {
        description: "Chana Dal 1 kg",
        quantity: 80,
        unitPrice: 249,
        vatRate: 700,
      },
    ],
  });

  // A delivery note.
  make(12, {
    kind: "delivery_note",
    customerType: "b2b",
    contactId: verpackung.id,
    lines: [{ ...rice, quantity: 15 }],
  });

  // A small invoice for a consumer: up to 250 euros it needs no address.
  const small = make(9, {
    kind: "invoice",
    customerType: "b2c",
    buyer: { name: "Laufkundschaft", countryCode: "DE" },
    lines: [
      {
        description: "Masala Chai 250 g",
        quantity: 2,
        unitPrice: 499,
        vatRate: 700,
      },
    ],
  });
  pay(small, 9, small.totals.gross, "cash");

  // A tax-free delivery to a business in another EU country.
  make(6, {
    kind: "invoice",
    customerType: "b2b",
    taxTreatment: "intra_community",
    contactId: tandoor.id,
    lines: [{ ...rice, quantity: 200 }],
    shipping: 4500,
  });

  // A draft that cannot be issued yet: over 250 euros, the buyer has no address.
  make(
    3,
    {
      kind: "invoice",
      customerType: "b2b",
      buyer: { name: "Curry Palast GmbH", city: "Mainz", countryCode: "DE" },
      lines: [
        { ...rice, quantity: 50 },
        { ...tin, quantity: 10 },
      ],
    },
    false,
  );

  // A draft of a quotation.
  make(
    2,
    {
      kind: "quote",
      customerType: "b2c",
      contactId: becker.id,
      lines: [
        {
          description: "Geschenkkorb Diwali",
          quantity: 3,
          unitPrice: 4990,
          vatRate: 700,
        },
      ],
    },
    false,
  );

  // --- Entries of the running weeks -------------------------------------------------------

  // An invoice of a supplier that is still to be paid.
  entry(at(14), {
    type: "expense",
    date: day(14),
    contactId: gewuerz.id,
    number: "RE-2026-0790",
    description: "Gewürze, Lieferung KW 47",
    category: "goods",
    lines: [{ vatRate: 700, amount: 53500 }],
  });
  // The rent of this month, paid.
  entry(at(16), {
    type: "expense",
    date: day(16),
    partyName: "Immobilien Hanauer Landstraße GbR",
    number: `MIETE-${day(16).slice(0, 7)}`,
    description: "Miete Lager und Büro",
    category: "rent",
    lines: [{ vatRate: 1900, amount: 119000 }],
    paid: { date: day(16), method: "bank_transfer" },
  });
  // An entry made twice and voided.
  const doubled = entry(at(20), {
    type: "expense",
    date: day(20),
    partyName: "Bürobedarf Weber",
    number: "W-20931",
    description: "Druckerpapier und Etiketten",
    category: "office",
    lines: [{ vatRate: 1900, amount: 4990 }],
  });
  voidEntry(scope(at(19)), doubled, "Doppelt erfasst.");
  // An invoice with its receipt, paid.
  const receipt = storeFile(
    db,
    at(11, 9),
    {
      bytes: textPdf([
        { text: "Rhein-Main Verpackung GmbH", size: 16, bold: true },
        { text: "Rechnung RV-4471", bold: true, gap: 20 },
        { text: "Versandkartons, 500 Stück" },
        { text: "Brutto 238,00 EUR", bold: true, gap: 12 },
      ]),
      name: "RV-4471.pdf",
      contentType: "application/pdf",
    },
    "receipt",
    settings.retention.documentsYears,
  );
  audit(scope(at(11, 9)), "file.upload", {
    type: "file",
    id: receipt.id,
    label: receipt.name,
    details: { purpose: receipt.purpose, size: receipt.size },
  });
  entry(at(11), {
    type: "expense",
    date: day(11),
    contactId: verpackung.id,
    number: "RV-4471",
    description: "Versandkartons, 500 Stück",
    category: "packaging",
    lines: [{ vatRate: 1900, amount: 23800 }],
    fileIds: [receipt.id],
    paid: { date: day(11), method: "bank_transfer", reference: "RV-4471" },
  });
  // Other income.
  entry(at(8), {
    type: "income",
    date: day(8),
    partyName: "Frankfurter Sparkasse",
    description: "Zinsen Geschäftskonto",
    category: "interest",
    lines: [{ vatRate: 0, amount: 1250 }],
    paid: { date: day(8), method: "bank_transfer" },
  });
  // Goods bought in another EU country: the buyer owes the VAT.
  entry(at(7), {
    type: "expense",
    date: day(7),
    partyName: "Spice Route Trading B.V.",
    partyCountry: "NL",
    partyVatId: "NL861234567B01",
    number: "SRT-10442",
    description: "Kardamom und Kurkuma, 4 Paletten",
    category: "goods",
    taxTreatment: "eu_acquisition",
    lines: [{ vatRate: 700, amount: 84000 }],
  });
  // Phone and internet, paid.
  entry(at(5), {
    type: "expense",
    date: day(5),
    partyName: "Telekom Deutschland GmbH",
    number: "TK-7781204",
    description: "Telefon und Internet",
    category: "telecom",
    lines: [{ vatRate: 1900, amount: 5950 }],
    paid: { date: day(5), method: "bank_transfer" },
  });
  // A business meal: only 70 % of it lowers the profit.
  entry(at(4), {
    type: "expense",
    date: day(4),
    partyName: "Restaurant Zum Adler",
    number: "4402",
    description: "Geschäftsessen mit Lieferant",
    category: "meals",
    lines: [{ vatRate: 1900, amount: 8400 }],
    paid: { date: day(4), method: "cash" },
  });

  // --- The filed VAT return ---------------------------------------------------------------
  // Filed nine days after the period ended. From here on nothing dated up to
  // its last day can be entered, changed or voided.
  fileVatReturn(scope(berlinMoment(addDays(filed.to, 9), 10)), filed.key);
}
