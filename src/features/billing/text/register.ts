// The words of the invoice register (billing.md, section 9), in English and
// German. `de` has the type of `en`: a text that is missing in one language
// does not compile.

import type {
  BillingNumberSeriesKey,
  BillingRegisterType,
} from "@/lib/api/types";

const en = {
  title: "Invoice register",
  description:
    "Every invoice, cancellation invoice and invoice correction of the business in one list, of the webshop and of billing. Amounts of a correcting document are negative.",
  tabs: "Views of the invoice register",
  tab: { register: "Register", numbering: "Numbering check" },

  search: "Search the register",
  searchPlaceholder: "Number or order number",
  searchHint: "The beginning of a number or of an order number.",
  source: "Source",
  type: "Type",
  registerType: {
    invoice: "Invoice",
    cancellation: "Cancellation invoice",
    correction: "Invoice correction",
  } satisfies Record<BillingRegisterType, string>,
  issuedFrom: "Issued from",
  issuedTo: "to",
  sums: "Sums of everything the filters match",
  caption: "Invoices of the webshop and of billing",
  number: "Number",
  issuedAt: "Issued on",
  buyer: "Customer",
  order: "Order or reference",
  original: "Corrects",
  correctsInvoice: (number: string) => `Corrects ${number}`,
  showPdf: "PDF",
  showPdfOf: (number: string) => `Show the PDF of ${number}`,
  shopPdfClosed:
    "The PDF of an invoice of the webshop needs the permission to read payments.",
  openDocument: (number: string) => `Open the document ${number}`,
  /** What the list counts: English adds the "s" itself. */
  noun: { one: "document", many: "document" },
  empty: "No invoice yet",
  emptyFiltered: "No document matches",
  emptyText: "Invoices appear here once the webshop or billing has issued one.",
  emptyFilteredText: "Change the search, the days or the filters.",

  numberingIntro:
    "Whether the numbers of a year are without a gap and without a duplicate, per series. A year that began at a number other than 1 is gapless from its first number.",
  previousYear: "The year before",
  nextYear: "The year after",
  numberingCaption: (year: string) => `Number series of ${year}`,
  series: "Series",
  seriesName: {
    invoice: "Invoices",
    credit_note: "Cancellations and corrections",
    quote: "Quotations",
    delivery_note: "Delivery notes",
  } satisfies Record<BillingNumberSeriesKey, string>,
  prefix: "Prefix",
  count: "Numbers",
  fromShop: "Webshop",
  fromBilling: "Billing",
  first: "First",
  last: "Last",
  result: "Result",
  gapless: "Without a gap",
  notGapless: "Not without a gap",
  emptySeries: "No number yet",
  missing: "Missing numbers",
  duplicates: "Numbers issued twice",
  missingHint: "At most the first hundred are named.",
  noneMissing: "None",
};

const de: typeof en = {
  title: "Rechnungsausgangsbuch",
  description:
    "Jede Rechnung, Stornorechnung und Rechnungskorrektur des Unternehmens in einer Liste, aus dem Webshop und aus dem Rechnungsbereich. Beträge eines korrigierenden Dokuments sind negativ.",
  tabs: "Ansichten des Rechnungsausgangsbuchs",
  tab: { register: "Ausgangsbuch", numbering: "Nummernprüfung" },

  search: "Im Ausgangsbuch suchen",
  searchPlaceholder: "Nummer oder Bestellnummer",
  searchHint: "Der Anfang einer Nummer oder einer Bestellnummer.",
  source: "Herkunft",
  type: "Art",
  registerType: {
    invoice: "Rechnung",
    cancellation: "Stornorechnung",
    correction: "Rechnungskorrektur",
  },
  issuedFrom: "Ausgestellt vom",
  issuedTo: "bis",
  sums: "Summen über alles, was zu den Filtern passt",
  caption: "Rechnungen des Webshops und des Rechnungsbereichs",
  number: "Nummer",
  issuedAt: "Ausgestellt am",
  buyer: "Kunde",
  order: "Bestellung oder Referenz",
  original: "Korrigiert",
  correctsInvoice: (number) => `Korrigiert ${number}`,
  showPdf: "PDF",
  showPdfOf: (number) => `PDF von ${number} anzeigen`,
  shopPdfClosed:
    "Für das PDF einer Rechnung des Webshops ist das Recht nötig, Zahlungen anzusehen.",
  openDocument: (number) => `Dokument ${number} öffnen`,
  noun: { one: "Dokument", many: "Dokumente" },
  empty: "Noch keine Rechnung",
  emptyFiltered: "Kein Dokument passt",
  emptyText:
    "Rechnungen erscheinen hier, sobald der Webshop oder der Rechnungsbereich eine ausgestellt hat.",
  emptyFilteredText: "Bitte die Suche, die Tage oder die Filter ändern.",

  numberingIntro:
    "Ob die Nummern eines Jahres lückenlos und ohne Doppelte sind, je Nummernkreis. Ein Jahr, das nicht mit der Nummer 1 begonnen hat, gilt ab seiner ersten Nummer als lückenlos.",
  previousYear: "Das Jahr davor",
  nextYear: "Das Jahr danach",
  numberingCaption: (year) => `Nummernkreise ${year}`,
  series: "Nummernkreis",
  seriesName: {
    invoice: "Rechnungen",
    credit_note: "Stornos und Korrekturen",
    quote: "Angebote",
    delivery_note: "Lieferscheine",
  },
  prefix: "Präfix",
  count: "Nummern",
  fromShop: "Webshop",
  fromBilling: "Rechnungsbereich",
  first: "Erste",
  last: "Letzte",
  result: "Ergebnis",
  gapless: "Lückenlos",
  notGapless: "Nicht lückenlos",
  emptySeries: "Noch keine Nummer",
  missing: "Fehlende Nummern",
  duplicates: "Doppelt vergebene Nummern",
  missingHint: "Genannt werden höchstens die ersten hundert.",
  noneMissing: "Keine",
};

export const registerText = { en, de };
