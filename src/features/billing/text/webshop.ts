// The words of "The webshop in the books" (billing.md, section 7), in
// English and German. `de` has the type of `en`: a text that is missing in
// one language does not compile.

import type {
  BillingInvoiceCheckRemark,
  BillingShopOrderIssue,
  InvoiceType,
  OrderStatus,
  PaymentStatus,
} from "@/lib/api/types";

const en = {
  title: "Webshop",
  description:
    "The paid orders of the webshop, matched to their invoices, credit notes and refunds. The invoice of the shop stays what it is: nothing is copied or sent a second time.",
  tabs: "Views of the webshop in the books",
  tab: { orders: "Orders", check: "Invoice check" },

  // --- Orders ---
  paidFrom: "Paid from",
  paidTo: "to",
  show: "Show",
  attentionOnly: "Only orders that need a look",
  orderNumber: "Order number",
  orderNumberSearch: "Find one order by its number",
  orderNumberHint: "The whole number of one order.",
  summaryAll: "The money that moved, over all time",
  summaryRange: (from: string, to: string) =>
    `The money that moved from ${from} to ${to}`,
  payments: "Payments received",
  refunds: "Refunds",
  fees: "Fees of the payment provider",
  payout: "Paid out",
  payoutHint: "Payments, less refunds and fees.",
  attention: "Need a look",
  attentionHint: "Paid orders of all time with an open point.",
  count: (count: number) => (count === 1 ? "1 record" : `${count} records`),
  caption: "Paid orders of the webshop",
  order: "Order",
  customer: "Customer",
  paidAt: "Paid on",
  invoice: "Invoice",
  noInvoice: "None",
  paid: "Paid",
  credited: "Credited",
  refunded: "Refunded",
  refundDue: "Still to refund",
  fee: "Fee",
  feeUnknown: "Not reported yet",
  feeVat: "VAT on fee (reverse charge)",
  feesVat: "VAT on fees (reverse charge)",
  feesVatHint: (deducted: string) =>
    `Owed under § 13b; ${deducted} deducted as input VAT. Moves no money.`,
  rowPayout: "Paid out",
  points: "Open points",
  noPoints: "None",
  issue: {
    invoice_missing: "Invoice missing",
    cancellation_invoice_missing: "Cancellation invoice missing",
    refund_due: "Refund due",
  } satisfies Record<BillingShopOrderIssue, string>,
  orderStatus: {
    pending_payment: "Pending payment",
    confirmed: "Confirmed",
    processing: "Processing",
    dispatched: "Dispatched",
    delivered: "Delivered",
    cancelled: "Cancelled",
    returned: "Returned",
  } satisfies Record<OrderStatus, string>,
  paymentStatus: {
    pending: "Payment pending",
    authorized: "Payment authorised",
    paid: "Paid",
    failed: "Payment failed",
    refunded: "Refunded",
  } satisfies Record<PaymentStatus, string>,
  openOrder: (number: string) => `Open the order ${number}`,
  /** What the list counts: English adds the "s" itself. */
  noun: { one: "order", many: "order" },
  empty: "No paid order",
  emptyFiltered: "No order matches",
  emptyText: "Paid orders of the webshop appear here with their documents.",
  emptyFilteredText: "Change the days, the order number or the filter.",

  issueCancellation: "Issue cancellation invoice",
  issueCancellationFor: (number: string) =>
    `Issue the cancellation invoice of the order ${number}`,
  cancellationTitle: (number: string) =>
    `Issue the cancellation invoice of the order ${number}?`,
  cancellationText:
    "The order was cancelled before cancellations issued a document. A cancellation invoice (Stornorechnung) over what is left of its invoice is issued now, with the next CN number. It cannot be taken back and is not emailed.",
  cancellationIssued: (number: string) =>
    `Cancellation invoice ${number} issued`,
  cancellationIssuedText: (total: string, invoice: string) =>
    `${total}, for the invoice ${invoice}.`,
  cancellationIssuedPlain: (total: string) => total,

  // --- Invoice check ---
  checkIntro:
    "Every invoice and credit note of the shop is read as it was issued and checked against § 14 UStG.",
  checkFrom: "Issued from",
  checkTo: "to",
  checkRange: (from: string, to: string) => `Checked: ${from} to ${to}`,
  checked: "Checked",
  complete: "Complete",
  incomplete: "Incomplete",
  missingTitle: "What is missing",
  missingCaption: "Missing details of the invoices of the webshop",
  detail: "Detail",
  documents: "Documents",
  noneMissing: "No invoice lacks a detail.",
  incompleteTitle: "Incomplete documents",
  incompleteHint: "The newest hundred.",
  incompleteCaption: "Incomplete invoices and credit notes of the webshop",
  number: "Number",
  type: "Type",
  invoiceType: {
    invoice: "Invoice",
    credit_note: "Credit note",
  } satisfies Record<InvoiceType, string>,
  issuedAt: "Issued on",
  missing: "Missing",
  remarksTitle: "Points for the tax adviser",
  remarksHint: "No gap by the letter of the law.",
  remark: {
    delivery_date_not_printed:
      "Invoices that print no day of delivery: they are issued with the payment, before the dispatch",
  } satisfies Record<BillingInvoiceCheckRemark, string>,
};

const de: typeof en = {
  title: "Webshop",
  description:
    "Die bezahlten Bestellungen des Webshops mit ihren Rechnungen, Gutschriften und Erstattungen. Die Rechnung des Shops bleibt, was sie ist: Nichts wird kopiert oder ein zweites Mal versendet.",
  tabs: "Ansichten des Webshops in den Büchern",
  tab: { orders: "Bestellungen", check: "Rechnungsprüfung" },

  paidFrom: "Bezahlt vom",
  paidTo: "bis",
  show: "Anzeigen",
  attentionOnly: "Nur Bestellungen mit offenem Punkt",
  orderNumber: "Bestellnummer",
  orderNumberSearch: "Eine Bestellung über ihre Nummer finden",
  orderNumberHint: "Die ganze Nummer einer Bestellung.",
  summaryAll: "Das Geld, das geflossen ist, über die gesamte Zeit",
  summaryRange: (from, to) =>
    `Das Geld, das vom ${from} bis zum ${to} geflossen ist`,
  payments: "Zahlungseingänge",
  refunds: "Erstattungen",
  fees: "Gebühren des Zahlungsanbieters",
  payout: "Ausgezahlt",
  payoutHint: "Zahlungen abzüglich Erstattungen und Gebühren.",
  attention: "Offene Punkte",
  attentionHint: "Bezahlte Bestellungen der gesamten Zeit mit offenem Punkt.",
  count: (count) => (count === 1 ? "1 Vorgang" : `${count} Vorgänge`),
  caption: "Bezahlte Bestellungen des Webshops",
  order: "Bestellung",
  customer: "Kunde",
  paidAt: "Bezahlt am",
  invoice: "Rechnung",
  noInvoice: "Keine",
  paid: "Bezahlt",
  credited: "Gutgeschrieben",
  refunded: "Erstattet",
  refundDue: "Noch zu erstatten",
  fee: "Gebühr",
  feeUnknown: "Noch nicht gemeldet",
  feeVat: "USt auf Gebühr (§ 13b)",
  feesVat: "USt auf Gebühren (§ 13b)",
  feesVatHint: (deducted) =>
    `Steuerschuldnerschaft des Leistungsempfängers; ${deducted} als Vorsteuer abgezogen. Bewegt kein Geld.`,
  rowPayout: "Ausgezahlt",
  points: "Offene Punkte",
  noPoints: "Keine",
  issue: {
    invoice_missing: "Rechnung fehlt",
    cancellation_invoice_missing: "Stornorechnung fehlt",
    refund_due: "Erstattung offen",
  },
  orderStatus: {
    pending_payment: "Zahlung ausstehend",
    confirmed: "Bestätigt",
    processing: "In Bearbeitung",
    dispatched: "Versendet",
    delivered: "Zugestellt",
    cancelled: "Storniert",
    returned: "Retourniert",
  },
  paymentStatus: {
    pending: "Zahlung ausstehend",
    authorized: "Zahlung autorisiert",
    paid: "Bezahlt",
    failed: "Zahlung fehlgeschlagen",
    refunded: "Erstattet",
  },
  openOrder: (number) => `Bestellung ${number} öffnen`,
  noun: { one: "Bestellung", many: "Bestellungen" },
  empty: "Keine bezahlte Bestellung",
  emptyFiltered: "Keine Bestellung passt",
  emptyText:
    "Bezahlte Bestellungen des Webshops erscheinen hier mit ihren Dokumenten.",
  emptyFilteredText:
    "Bitte die Tage, die Bestellnummer oder den Filter ändern.",

  issueCancellation: "Stornorechnung ausstellen",
  issueCancellationFor: (number) =>
    `Stornorechnung der Bestellung ${number} ausstellen`,
  cancellationTitle: (number) =>
    `Stornorechnung der Bestellung ${number} ausstellen?`,
  cancellationText:
    "Die Bestellung wurde storniert, bevor eine Stornierung ein Dokument ausgestellt hat. Jetzt wird eine Stornorechnung über den Rest ihrer Rechnung ausgestellt, mit der nächsten CN-Nummer. Das lässt sich nicht zurücknehmen; sie wird nicht per E-Mail versendet.",
  cancellationIssued: (number) => `Stornorechnung ${number} ausgestellt`,
  cancellationIssuedText: (total, invoice) =>
    `${total}, zur Rechnung ${invoice}.`,
  cancellationIssuedPlain: (total) => total,

  checkIntro:
    "Jede Rechnung und Gutschrift des Shops wird so gelesen, wie sie ausgestellt wurde, und gegen § 14 UStG geprüft.",
  checkFrom: "Ausgestellt vom",
  checkTo: "bis",
  checkRange: (from, to) => `Geprüft: ${from} bis ${to}`,
  checked: "Geprüft",
  complete: "Vollständig",
  incomplete: "Unvollständig",
  missingTitle: "Was fehlt",
  missingCaption: "Fehlende Angaben der Rechnungen des Webshops",
  detail: "Angabe",
  documents: "Dokumente",
  noneMissing: "Keiner Rechnung fehlt eine Angabe.",
  incompleteTitle: "Unvollständige Dokumente",
  incompleteHint: "Die neuesten hundert.",
  incompleteCaption: "Unvollständige Rechnungen und Gutschriften des Webshops",
  number: "Nummer",
  type: "Art",
  invoiceType: { invoice: "Rechnung", credit_note: "Gutschrift" },
  issuedAt: "Ausgestellt am",
  missing: "Fehlt",
  remarksTitle: "Punkte für die Steuerberatung",
  remarksHint: "Nach dem Wortlaut des Gesetzes keine Lücke.",
  remark: {
    delivery_date_not_printed:
      "Rechnungen ohne aufgedrucktes Lieferdatum: Sie werden mit der Zahlung ausgestellt, vor dem Versand",
  },
};

export const webshopText = { en, de };
