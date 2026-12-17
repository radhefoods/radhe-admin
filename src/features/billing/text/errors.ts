// What the area says when the API refuses something, and the texts for the
// codes of billing.md, section 17: what an invoice still lacks
// (`missingDetails`, `details.missing`) and the warnings of the dashboard.
// The sentences for what an XRechnung lacks are the panel's own: the
// contract names those details without a text.

import type {
  BillingCompanyDetail,
  BillingCorrectionProblem,
  BillingErrorCode,
  BillingMissingDetail,
  BillingXRechnungMissing,
} from "@/lib/api/types";

/** The general codes of the API the area can meet, said in its language. */
type GeneralCode =
  | "NETWORK_ERROR"
  | "UNEXPECTED_RESPONSE"
  | "UPLOAD_ABORTED"
  | "VALIDATION_FAILED"
  | "BAD_REQUEST"
  | "NOT_FOUND"
  | "CONFLICT"
  | "FORBIDDEN"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE"
  | "ADMIN_PERMISSION_DENIED"
  | "CUSTOMER_NOT_FOUND"
  | "QUOTATION_NOT_FOUND"
  | "ORDER_NOT_FOUND";

const en = {
  /** billing.md, section 17: the table of `missingDetails`. */
  missing: {
    seller_name: "Company name is missing in the company settings",
    seller_address: "Company address is missing in the company settings",
    seller_tax_id: "VAT ID or tax number is missing in the company settings",
    buyer_name: "The customer's name is missing",
    buyer_address: "The customer's full address is missing",
    issue_date: "Set when the invoice is issued",
    number: "Set when the invoice is issued",
    line_description: "A line has no description",
    line_quantity: "A line has no quantity",
    service_date: "The delivery date is missing",
    net_and_tax_by_rate: "Amounts per VAT rate are missing",
    gross_and_rate: "Amounts per VAT rate are missing",
    exemption_note: "The note on the tax exemption is missing",
    seller_vat_id: "Own VAT ID is missing",
    buyer_vat_id: "The customer's VAT ID is missing",
    original_invoice: "The original invoice is not named",
    cash_accounting_note:
      'The note "Versteuerung nach vereinnahmten Entgelten" is missing',
  } satisfies Record<BillingMissingDetail, string>,
  xrechnungMissing: {
    buyer_reference: "The customer's buyer reference (Leitweg-ID) is missing",
    seller_phone: "The company's phone number is missing",
    seller_email: "The company's email address is missing",
    seller_address: "Postcode and town of the company are missing",
    buyer_email: "The customer's email address is missing",
    buyer_address: "Postcode and town of the customer are missing",
    iban: "No bank account (IBAN) is set for invoices",
  } satisfies Record<BillingXRechnungMissing, string>,
  /** billing.md, section 17: the table of `warnings[].code`. */
  warning: {
    turnover_threshold: (percent: string, limit: string) =>
      `Turnover of the year is at ${percent} % of ${limit}`,
    oss_threshold: (percent: string, limit: string) =>
      `Sales to consumers in other EU countries are at ${percent} % of ${limit}`,
    vat_return_due: (period: string, dueDate: string) =>
      `The VAT return ${period} is due on ${dueDate}`,
    vat_return_overdue: (period: string, dueDate: string) =>
      `The VAT return ${period} was due on ${dueDate} and is not marked as filed`,
    company_details_missing: (missing: string) =>
      `Company details are missing: ${missing}`,
    bank_details_missing: "No bank account is set for invoices",
    archive_not_configured:
      "The archive is not set up on the server: no receipts can be stored",
  },
  companyDetail: {
    name: "name",
    addressLines: "address",
    email: "email address",
    "vatId or taxNumber": "VAT ID or tax number",
  } satisfies Record<BillingCompanyDetail, string>,

  code: {
    BILLING_CONTACT_NOT_FOUND: "This contact does not exist (any more).",
    BILLING_DOCUMENT_NOT_FOUND: "This document does not exist (any more).",
    BILLING_DOCUMENT_LOCKED:
      "This document is issued and can no longer be changed or deleted.",
    BILLING_DOCUMENT_INCOMPLETE:
      "The document lacks details an invoice must have.",
    BILLING_DOCUMENT_STATE:
      "This is not possible for the document as it is now. It was loaded again.",
    BILLING_CORRECTION_INVALID: "This correction is not possible.",
    BILLING_PAYMENT_INVALID:
      "This payment cannot be recorded: it is more than is owed, more is paid back than was received, or its day is in the future.",
    BILLING_PAYMENT_NOT_FOUND: "This payment does not exist (any more).",
    BILLING_VAT_ID_INVALID:
      "The VAT ID is missing, not valid or not confirmed.",
    BILLING_VAT_ID_CHECK_UNAVAILABLE:
      "The service of the EU gave no answer. Try again later.",
    BILLING_OSS_RATE_MISSING:
      "No VAT rate is set for the country of destination.",
    BILLING_ENTRY_NOT_FOUND: "This entry does not exist (any more).",
    BILLING_ENTRY_INVALID:
      "This entry cannot be saved like this: it is void or was changed in the meantime. It was loaded again.",
    BILLING_FILE_NOT_FOUND: "This file does not exist (any more).",
    BILLING_FILE_INVALID:
      "This file cannot be stored: it is not a PDF, a picture or an XML file, or it is empty.",
    BILLING_ARCHIVE_NOT_CONFIGURED:
      "The archive is not set up on the server: no files can be stored.",
    BILLING_RETENTION_ACTIVE: "This file must still be kept.",
    BILLING_PERIOD_LOCKED:
      "The VAT return of this period is filed: the period is closed.",
    BILLING_PERIOD_INVALID: "This is not possible for this period.",
    BILLING_E_INVOICE_UNREADABLE: "This file is not an electronic invoice.",
    BILLING_EMAIL_FAILED:
      "The email could not be sent. Nothing was sent or recorded.",
  } satisfies Record<BillingErrorCode, string>,

  general: {
    NETWORK_ERROR:
      "The API could not be reached. Check the connection and try again.",
    UNEXPECTED_RESPONSE:
      "The API gave an answer the panel does not understand.",
    UPLOAD_ABORTED: "The upload was stopped.",
    VALIDATION_FAILED: "Some values are not valid. Check the marked fields.",
    BAD_REQUEST: "The request was not accepted.",
    NOT_FOUND: "This does not exist (any more).",
    CONFLICT: "This collides with the current state. Reload and try again.",
    FORBIDDEN: "This is not allowed.",
    RATE_LIMITED: "Too many requests. Wait a moment and try again.",
    INTERNAL_ERROR: "Something went wrong on the server.",
    SERVICE_UNAVAILABLE: "The API is not available at the moment.",
    ADMIN_PERMISSION_DENIED: "Your role does not allow this.",
    CUSTOMER_NOT_FOUND: "This customer does not exist (any more).",
    QUOTATION_NOT_FOUND: "This quotation request does not exist (any more).",
    ORDER_NOT_FOUND: "This order does not exist.",
  } satisfies Record<GeneralCode, string>,
  panelFailed:
    "Something went wrong in the panel. Reload the page and try again.",
  permissionNeeds: (required: string) =>
    `Your role does not allow this. It needs: ${required}.`,
  permission: {
    read: "Billing and accounting: read",
    manage: "Billing and accounting: manage",
  },

  // BILLING_DOCUMENT_INCOMPLETE
  incomplete: (missing: string) => `Still missing: ${missing}.`,
  xrechnungIncomplete: (missing: string) =>
    `An XRechnung cannot be written yet. ${missing}.`,

  // BILLING_DOCUMENT_STATE, by what its `details` name
  stateShopOrder: (orderNumber: string, invoice: string) =>
    `Order ${orderNumber} of the webshop has its invoice already (${invoice}). An order is never invoiced a second time.`,
  stateAllReminders: (levels: number) =>
    `Every reminder level was written (${levels}).`,
  stateReminderNotDue: (level: number, from: string) =>
    `Reminder ${level} can be written from ${from}.`,
  stateNotOverdue: (dueDate: string) =>
    `This invoice is not overdue: it is due on ${dueDate}.`,
  stateNothingOpen: "Nothing is owed on this invoice.",
  stateShopCancellation:
    "A cancellation invoice cannot be issued for this order: it is not cancelled, has no invoice, or is cancelled in the books already.",
  stateKind: (kind: string, status: string) =>
    `This is not possible for this document (${kind}, ${status}). It was loaded again.`,

  // BILLING_CORRECTION_INVALID, by `details.problem`
  correction: {
    unknown_line: "A line of the correction is not a line of the invoice.",
    quantity_exceeds: "More is taken back than is left of a line.",
    shipping_exceeds: "More shipping is taken back than is left.",
    empty: "A correction takes back at least one line or part of the shipping.",
    takes_everything:
      "This would take back everything that is left. Cancel the invoice instead.",
  } satisfies Record<BillingCorrectionProblem, string>,
  correctionLine: (line: number) =>
    `Line ${line} is not a line of the invoice.`,
  correctionQuantity: (line: number, remaining: string) =>
    `Line ${line}: at most ${remaining} can still be taken back.`,
  correctionShipping: (remaining: string) =>
    `At most ${remaining} of the shipping costs can still be taken back.`,

  // BILLING_PAYMENT_INVALID
  paymentFuture: "The day of a payment cannot be in the future.",
  paymentAboveOwed: (outstanding: string) =>
    `That is more than is owed. ${outstanding} is still open.`,
  paymentAboveReceived: (paid: string) =>
    `That is more than was received. At most ${paid} can be paid back.`,
  entryPaymentAbove: (paid: string, gross: string) =>
    `The payments would come to ${paid}, more than the amount of the entry (${gross}).`,
  entryBelowPaid: (paid: string) =>
    `The entry would be smaller than what was paid (${paid}).`,
  paymentVoidRefused:
    "This payment is void already, or voiding it would leave more paid back than was received. Void the repayment first.",

  // VAT id
  vatIdForm: "This does not have the form of a VAT ID.",
  vatIdRefused: (vatId: string) =>
    `The EU's service does not confirm ${vatId} as valid.`,
  vatIdUnavailable: (vatId: string) =>
    `The service of the EU gave no answer for ${vatId}. Try again later, or state how the number was confirmed.`,

  ossRateMissing: (country: string) =>
    `No VAT rate is set for ${country}. Add the country to the One-Stop-Shop rates in the settings.`,

  // BILLING_ENTRY_INVALID
  entryDuplicate:
    "An entry with this supplier and this invoice number exists already.",
  entryField: {
    type: "The type of an entry cannot be changed.",
    partyName: "Name the supplier or payer.",
    partyCountry: "This country does not fit the tax treatment.",
    taxTreatment: "This tax treatment does not fit the entry.",
    importVat: "Import VAT belongs to the tax treatment Import only.",
    category:
      "This category does not exist, is not active or has another type.",
    lines:
      "The lines are not valid: one line per VAT rate, all with or all without a minus.",
    vatRate: "This VAT rate does not fit the tax treatment.",
  },

  fileTooLarge: (megabytes: string) =>
    `This file is too large. At most ${megabytes} MB.`,
  fileOfAnotherEntry:
    "A receipt does not exist (any more) or belongs to another entry. Nothing was saved.",
  retention: (day: string) =>
    `This file must be kept until ${day} and cannot be deleted before.`,

  // BILLING_PERIOD_LOCKED
  periodLockedUntil: (day: string) =>
    `The VAT returns up to ${day} are filed: nothing dated up to that day can be entered, changed or voided. Enter the difference with a later date, or open the period again first.`,
  periodAlreadyFiled: "This VAT return is marked as filed already.",
  periodNotNewest: (newest: string) =>
    `Only the newest filed period can be opened again: ${newest}.`,
  periodNotOver: (to: string) =>
    `This period is not over yet. It can be marked as filed after ${to}.`,
  periodUnknown: "This is not a VAT return period.",
};

const de: typeof en = {
  missing: {
    seller_name: "Firmenname fehlt in den Firmeneinstellungen",
    seller_address: "Anschrift fehlt in den Firmeneinstellungen",
    seller_tax_id:
      "USt-IdNr. oder Steuernummer fehlt in den Firmeneinstellungen",
    buyer_name: "Name des Kunden fehlt",
    buyer_address: "Vollständige Anschrift des Kunden fehlt",
    issue_date: "Wird beim Ausstellen vergeben",
    number: "Wird beim Ausstellen vergeben",
    line_description: "Eine Position hat keine Bezeichnung",
    line_quantity: "Eine Position hat keine Menge",
    service_date: "Das Lieferdatum fehlt",
    net_and_tax_by_rate: "Beträge je Steuersatz fehlen",
    gross_and_rate: "Beträge je Steuersatz fehlen",
    exemption_note: "Der Hinweis auf die Steuerbefreiung fehlt",
    seller_vat_id: "Eigene USt-IdNr. fehlt",
    buyer_vat_id: "USt-IdNr. des Kunden fehlt",
    original_invoice: "Die ursprüngliche Rechnung ist nicht genannt",
    cash_accounting_note:
      "Der Hinweis „Versteuerung nach vereinnahmten Entgelten“ fehlt",
  },
  xrechnungMissing: {
    buyer_reference: "Die Leitweg-ID des Kunden fehlt",
    seller_phone: "Die Telefonnummer der Firma fehlt",
    seller_email: "Die E-Mail-Adresse der Firma fehlt",
    seller_address: "Postleitzahl und Ort der Firma fehlen",
    buyer_email: "Die E-Mail-Adresse des Kunden fehlt",
    buyer_address: "Postleitzahl und Ort des Kunden fehlen",
    iban: "Für Rechnungen ist keine Bankverbindung (IBAN) hinterlegt",
  },
  warning: {
    turnover_threshold: (percent, limit) =>
      `Der Jahresumsatz liegt bei ${percent} % von ${limit}`,
    oss_threshold: (percent, limit) =>
      `Verkäufe an Verbraucher in anderen EU-Ländern liegen bei ${percent} % von ${limit}`,
    vat_return_due: (period, dueDate) =>
      `Die Umsatzsteuer-Voranmeldung ${period} ist am ${dueDate} fällig`,
    vat_return_overdue: (period, dueDate) =>
      `Die Umsatzsteuer-Voranmeldung ${period} war am ${dueDate} fällig und ist nicht als abgegeben markiert`,
    company_details_missing: (missing) => `Firmenangaben fehlen: ${missing}`,
    bank_details_missing: "Für Rechnungen ist keine Bankverbindung hinterlegt",
    archive_not_configured:
      "Das Archiv ist auf dem Server nicht eingerichtet: Belege können nicht gespeichert werden",
  },
  companyDetail: {
    name: "Name",
    addressLines: "Anschrift",
    email: "E-Mail-Adresse",
    "vatId or taxNumber": "USt-IdNr. oder Steuernummer",
  },

  code: {
    BILLING_CONTACT_NOT_FOUND: "Diesen Kontakt gibt es nicht (mehr).",
    BILLING_DOCUMENT_NOT_FOUND: "Dieses Dokument gibt es nicht (mehr).",
    BILLING_DOCUMENT_LOCKED:
      "Dieses Dokument ist ausgestellt und kann nicht mehr geändert oder gelöscht werden.",
    BILLING_DOCUMENT_INCOMPLETE:
      "Dem Dokument fehlen Angaben, die eine Rechnung haben muss.",
    BILLING_DOCUMENT_STATE:
      "Das ist für das Dokument in seinem jetzigen Stand nicht möglich. Es wurde neu geladen.",
    BILLING_CORRECTION_INVALID: "Diese Korrektur ist nicht möglich.",
    BILLING_PAYMENT_INVALID:
      "Diese Zahlung kann nicht erfasst werden: Sie ist höher als der offene Betrag, es würde mehr zurückgezahlt als eingegangen ist, oder ihr Tag liegt in der Zukunft.",
    BILLING_PAYMENT_NOT_FOUND: "Diese Zahlung gibt es nicht (mehr).",
    BILLING_VAT_ID_INVALID:
      "Die USt-IdNr. fehlt, ist nicht gültig oder nicht bestätigt.",
    BILLING_VAT_ID_CHECK_UNAVAILABLE:
      "Der Dienst der EU hat nicht geantwortet. Bitte später erneut versuchen.",
    BILLING_OSS_RATE_MISSING:
      "Für das Bestimmungsland ist kein Steuersatz hinterlegt.",
    BILLING_ENTRY_NOT_FOUND: "Diese Buchung gibt es nicht (mehr).",
    BILLING_ENTRY_INVALID:
      "Diese Buchung kann so nicht gespeichert werden: Sie ist storniert oder wurde inzwischen geändert. Sie wurde neu geladen.",
    BILLING_FILE_NOT_FOUND: "Diese Datei gibt es nicht (mehr).",
    BILLING_FILE_INVALID:
      "Diese Datei kann nicht gespeichert werden: Sie ist kein PDF, kein Bild und keine XML-Datei, oder sie ist leer.",
    BILLING_ARCHIVE_NOT_CONFIGURED:
      "Das Archiv ist auf dem Server nicht eingerichtet: Es können keine Dateien gespeichert werden.",
    BILLING_RETENTION_ACTIVE: "Diese Datei muss noch aufbewahrt werden.",
    BILLING_PERIOD_LOCKED:
      "Die Umsatzsteuer-Voranmeldung dieses Zeitraums ist abgegeben: Der Zeitraum ist geschlossen.",
    BILLING_PERIOD_INVALID: "Das ist für diesen Zeitraum nicht möglich.",
    BILLING_E_INVOICE_UNREADABLE:
      "Diese Datei ist keine elektronische Rechnung.",
    BILLING_EMAIL_FAILED:
      "Die E-Mail konnte nicht gesendet werden. Es wurde nichts gesendet oder festgehalten.",
  },

  general: {
    NETWORK_ERROR:
      "Die API ist nicht erreichbar. Bitte die Verbindung prüfen und erneut versuchen.",
    UNEXPECTED_RESPONSE:
      "Die API hat etwas geantwortet, das das Panel nicht versteht.",
    UPLOAD_ABORTED: "Das Hochladen wurde abgebrochen.",
    VALIDATION_FAILED:
      "Einige Angaben sind nicht gültig. Bitte die markierten Felder prüfen.",
    BAD_REQUEST: "Die Anfrage wurde nicht angenommen.",
    NOT_FOUND: "Das gibt es nicht (mehr).",
    CONFLICT:
      "Das passt nicht zum aktuellen Stand. Bitte neu laden und erneut versuchen.",
    FORBIDDEN: "Das ist nicht erlaubt.",
    RATE_LIMITED:
      "Zu viele Anfragen. Bitte einen Moment warten und erneut versuchen.",
    INTERNAL_ERROR: "Auf dem Server ist etwas schiefgegangen.",
    SERVICE_UNAVAILABLE: "Die API ist im Moment nicht verfügbar.",
    ADMIN_PERMISSION_DENIED: "Ihre Rolle erlaubt das nicht.",
    CUSTOMER_NOT_FOUND: "Diesen Kunden gibt es nicht (mehr).",
    QUOTATION_NOT_FOUND: "Diese Angebotsanfrage gibt es nicht (mehr).",
    ORDER_NOT_FOUND: "Diese Bestellung gibt es nicht.",
  },
  panelFailed:
    "Im Panel ist etwas schiefgegangen. Bitte die Seite neu laden und erneut versuchen.",
  permissionNeeds: (required) =>
    `Ihre Rolle erlaubt das nicht. Nötig ist: ${required}.`,
  permission: {
    read: "Rechnungen und Buchhaltung: ansehen",
    manage: "Rechnungen und Buchhaltung: ändern",
  },

  incomplete: (missing) => `Es fehlt noch: ${missing}.`,
  xrechnungIncomplete: (missing) =>
    `Eine XRechnung kann noch nicht geschrieben werden. ${missing}.`,

  stateShopOrder: (orderNumber, invoice) =>
    `Die Bestellung ${orderNumber} des Webshops hat ihre Rechnung schon (${invoice}). Eine Bestellung wird nie ein zweites Mal berechnet.`,
  stateAllReminders: (levels) =>
    `Alle Mahnstufen wurden geschrieben (${levels}).`,
  stateReminderNotDue: (level, from) =>
    `Die Mahnung ${level} kann ab dem ${from} geschrieben werden.`,
  stateNotOverdue: (dueDate) =>
    `Diese Rechnung ist nicht überfällig: Sie ist am ${dueDate} fällig.`,
  stateNothingOpen: "Auf dieser Rechnung ist nichts offen.",
  stateShopCancellation:
    "Für diese Bestellung kann keine Stornorechnung ausgestellt werden: Sie ist nicht storniert, hat keine Rechnung oder ist in den Büchern schon storniert.",
  stateKind: (kind, status) =>
    `Das ist für dieses Dokument nicht möglich (${kind}, ${status}). Es wurde neu geladen.`,

  correction: {
    unknown_line:
      "Eine Position der Korrektur ist keine Position der Rechnung.",
    quantity_exceeds:
      "Es wird mehr zurückgenommen, als von einer Position übrig ist.",
    shipping_exceeds: "Es wird mehr Versand zurückgenommen, als übrig ist.",
    empty:
      "Eine Korrektur nimmt mindestens eine Position oder einen Teil des Versands zurück.",
    takes_everything:
      "Damit würde alles zurückgenommen, was übrig ist. Bitte die Rechnung stattdessen stornieren.",
  },
  correctionLine: (line) =>
    `Die Position ${line} ist keine Position der Rechnung.`,
  correctionQuantity: (line, remaining) =>
    `Position ${line}: Es können höchstens noch ${remaining} zurückgenommen werden.`,
  correctionShipping: (remaining) =>
    `Von den Versandkosten können höchstens noch ${remaining} zurückgenommen werden.`,

  paymentFuture: "Der Tag einer Zahlung darf nicht in der Zukunft liegen.",
  paymentAboveOwed: (outstanding) =>
    `Das ist mehr, als offen ist. Offen sind noch ${outstanding}.`,
  paymentAboveReceived: (paid) =>
    `Das ist mehr, als eingegangen ist. Es können höchstens ${paid} zurückgezahlt werden.`,
  entryPaymentAbove: (paid, gross) =>
    `Die Zahlungen ergäben ${paid}, mehr als der Betrag der Buchung (${gross}).`,
  entryBelowPaid: (paid) =>
    `Die Buchung wäre kleiner als das, was bezahlt wurde (${paid}).`,
  paymentVoidRefused:
    "Diese Zahlung ist schon storniert, oder ohne sie wäre mehr zurückgezahlt als eingegangen. Bitte zuerst die Rückzahlung stornieren.",

  vatIdForm: "Das hat nicht die Form einer USt-IdNr.",
  vatIdRefused: (vatId) =>
    `Der Dienst der EU bestätigt ${vatId} nicht als gültig.`,
  vatIdUnavailable: (vatId) =>
    `Der Dienst der EU hat für ${vatId} nicht geantwortet. Bitte später erneut versuchen oder angeben, wie die Nummer bestätigt wurde.`,

  ossRateMissing: (country) =>
    `Für ${country} ist kein Steuersatz hinterlegt. Bitte das Land in den Einstellungen bei den One-Stop-Shop-Sätzen ergänzen.`,

  entryDuplicate:
    "Eine Buchung mit diesem Lieferanten und dieser Rechnungsnummer gibt es schon.",
  entryField: {
    type: "Die Art einer Buchung kann nicht geändert werden.",
    partyName: "Bitte den Lieferanten oder Zahler nennen.",
    partyCountry: "Dieses Land passt nicht zur steuerlichen Behandlung.",
    taxTreatment: "Diese steuerliche Behandlung passt nicht zur Buchung.",
    importVat:
      "Einfuhrumsatzsteuer gehört nur zur steuerlichen Behandlung Einfuhr.",
    category:
      "Diese Kategorie gibt es nicht, sie ist nicht aktiv oder hat eine andere Art.",
    lines:
      "Die Zeilen sind nicht gültig: eine Zeile je Steuersatz, alle mit oder alle ohne Minus.",
    vatRate: "Dieser Steuersatz passt nicht zur steuerlichen Behandlung.",
  },

  fileTooLarge: (megabytes) =>
    `Diese Datei ist zu groß. Höchstens ${megabytes} MB.`,
  fileOfAnotherEntry:
    "Einen Beleg gibt es nicht (mehr), oder er gehört zu einer anderen Buchung. Es wurde nichts gespeichert.",
  retention: (day) =>
    `Diese Datei muss bis zum ${day} aufbewahrt werden und kann vorher nicht gelöscht werden.`,

  periodLockedUntil: (day) =>
    `Die Umsatzsteuer-Voranmeldungen bis zum ${day} sind abgegeben: Bis zu diesem Tag kann nichts erfasst, geändert oder storniert werden. Bitte die Differenz mit einem späteren Datum erfassen oder den Zeitraum zuerst wieder öffnen.`,
  periodAlreadyFiled:
    "Diese Umsatzsteuer-Voranmeldung ist schon als abgegeben markiert.",
  periodNotNewest: (newest) =>
    `Nur der neueste abgegebene Zeitraum kann wieder geöffnet werden: ${newest}.`,
  periodNotOver: (to) =>
    `Dieser Zeitraum ist noch nicht zu Ende. Er kann nach dem ${to} als abgegeben markiert werden.`,
  periodUnknown: "Das ist kein Voranmeldungszeitraum.",
};

export const errorsText = { en, de };
