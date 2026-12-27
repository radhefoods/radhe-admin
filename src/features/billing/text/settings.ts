// The words of the settings of billing (billing.md, section 2), in English
// and German. `de` has the type of `en`: a text that is missing in one
// language does not compile.

import type {
  BillingCompanyDetail,
  BillingPaymentFeeTreatment,
  BillingTextKey,
  BillingVatInterval,
} from "@/lib/api/types";

const en = {
  title: "Settings",
  description:
    "Everything the owner or the tax adviser changes without a release: the VAT rates, the days on which a rule begins, the texts on the documents, the categories and the accounts of the DATEV export.",
  saved: "Settings saved",
  formLabel: "Settings of billing and accounting",
  inGerman: "German",
  inEnglish: "English",
  percent: "%",
  days: "days",
  years: "years",
  remove: "Remove",
  rateHint: "In percent, for example 7 or 19.",

  companyMissingTitle: "Company details are missing",
  companyMissingText:
    "An invoice cannot be issued without them. They are entered in the company settings, not here.",
  companyDetail: {
    name: "Company name",
    addressLines: "Address",
    email: "Email address",
    "vatId or taxNumber": "VAT ID or tax number",
  } satisfies Record<BillingCompanyDetail, string>,
  openCompany: "Open the company settings",
  archiveOffTitle: "The archive is switched off",
  archiveOffText:
    "The server has no key for the archive yet: no receipt can be uploaded and no issued PDF is archived. The key is set on the server, not here.",

  // --- VAT ---
  vatTitle: "VAT rates",
  vatText: "The rates a line of a document may carry.",
  vatRate: (number: number) => `Rate ${number}`,
  addRate: "Add a rate",
  removeRate: (number: number) => `Remove rate ${number}`,
  defaultRate: "Rate of a new line",
  defaultRateHint: "One of the rates above.",
  defaultNotARate: "Choose one of the rates above.",

  // --- Taxation on payments ---
  cashTitle: "Taxation on payments",
  cashText:
    "With taxation on payments (Ist-Versteuerung, § 20 UStG) output VAT counts when the customer pays. Before the first day and after the last, it counts with the invoice.",
  cashSince: "First day",
  cashSinceHint: "Empty: VAT counts with the invoice.",
  cashUntil: "Last day",
  cashUntilHint: "Empty: no end.",
  noteFrom: "The note is printed from",
  noteFromHint:
    "From this day the words are printed on every invoice of billing and under the bill of every invoice of the webshop, while taxation on payments is on.",
  noteText: "The note on the invoice",
  inputVatFrom: "Input VAT only once paid, from",
  inputVatFromHint:
    "From this day, input VAT of an invoice from a supplier who is taxed on payments counts only once the invoice is paid.",

  // --- Invoices ---
  invoiceTitle: "Invoices",
  smallInvoiceLimit: "Small invoice up to",
  smallInvoiceLimitHint:
    "Up to this gross amount an invoice needs fewer details (§ 33 UStDV).",
  paymentTermDays: "Days to pay",
  paymentTermDaysHint: "Unless the document says otherwise.",

  // --- Bank ---
  bankTitle: "Bank account",
  bankText: "Printed on invoices.",
  accountHolder: "Account holder",
  iban: "IBAN",
  bic: "BIC",
  bankName: "Bank",

  // --- Texts ---
  textsTitle: "Texts on the documents",
  textsText:
    "In German and English. These are filled in where they stand: {dueDate}, {number}, {date}, {country}, {validUntil}.",
  textName: {
    invoiceIntro: "Invoice: opening",
    invoiceClosing: "Invoice: closing",
    quoteIntro: "Quotation: opening",
    quoteClosing: "Quotation: closing",
    deliveryNoteClosing: "Delivery note: closing",
    paymentTerms: "Terms of payment",
    export: "Note on an export",
    oss: "Note on a sale under the One-Stop-Shop",
    cancellation: "Cancellation invoice",
    correction: "Invoice correction",
  } satisfies Record<BillingTextKey, string>,

  // --- Reminders ---
  remindersTitle: "Payment reminders",
  remindersText:
    "One to five levels. {number}, {date} and {dueDate} are filled into the text.",
  level: (number: number) => `Level ${number}`,
  afterDays: "From how many days after the due date",
  fee: "Fee named on the reminder",
  payWithinDays: "Days given to pay",
  reminderTitle: "Heading",
  reminderText: "Text",
  addLevel: "Add a level",
  removeLevel: (number: number) => `Remove level ${number}`,

  // --- VAT return ---
  vatReturnTitle: "VAT return",
  interval: "Filed",
  intervalName: {
    quarter: "Every quarter",
    month: "Every month",
  } satisfies Record<BillingVatInterval, string>,
  dueDay: "Due on the day of the following month",
  dueDayHint: "1 to 28.",
  extension: "Extension by the tax office",
  extensionName: { "0": "None", "1": "One month (Dauerfristverlängerung)" },
  remindDaysBefore: "Reminders, days before the due day",
  remindDaysBeforeHint:
    "Up to five numbers from 0 to 60, separated by commas. Empty: no reminder.",
  remindDaysInvalid:
    "Enter up to five numbers from 0 to 60, separated by commas.",
  reminderEmail: "Who is reminded",
  reminderEmailHint: "Empty: the email address of the company.",
  state: "Federal state",
  stateHint: "Two capitals, for its public holidays: RP.",
  stateInvalid: "Enter the federal state as two letters, for example RP.",

  // --- Thresholds ---
  thresholdsTitle: "Limits",
  thresholdsText:
    "The yearly turnover up to which taxation on payments is allowed, and the net sales to consumers in other EU countries (§ 3c UStG), each with the share from which a warning shows.",
  turnover: "Limit of the yearly turnover",
  turnoverWarn: "Warning from",
  ossLimit: "Limit of sales to consumers in other EU countries",
  ossWarn: "Warning from",

  // --- OSS ---
  ossTitle: "One-Stop-Shop",
  ossText:
    "Once switched on, an invoice of billing to a consumer in another EU country carries the VAT of that country. No rate of another country is built in: a country without rates is refused. The checkout of the webshop is not changed.",
  ossActive: "The One-Stop-Shop is switched on",
  ossSince: "Since",
  ossRates: "Rates per country",
  country: "Country",
  standard: "Standard rate",
  reduced: "Reduced rate",
  reducedHint: "Empty: none.",
  addCountry: "Add a country",
  removeCountry: (number: number) => `Remove country ${number}`,
  noCountries: "No country has rates yet.",

  // --- Payment fees ---
  feesTitle: "Payment provider fees",
  feesText:
    "How the fee of the payment provider is treated for VAT. This is told in Billing & Accounting only: no order, no fee and no cost or profit of an order changes.",
  treatment: "VAT treatment",
  treatmentName: {
    no_vat: "No VAT",
    reverse_charge: "Reverse charge (§ 13b UStG)",
  } satisfies Record<BillingPaymentFeeTreatment, string>,
  treatmentHint: {
    no_vat: "The fee stays out of the VAT return.",
    reverse_charge:
      "The provider sits in another EU country and charges no VAT: the business owes the VAT on the fee and deducts the same amount as input VAT in the same return (Kennzahl 46 and 67).",
  } satisfies Record<BillingPaymentFeeTreatment, string>,
  feeVatRate: "VAT rate of the fee",
  feeVatRateHint: "19 % unless the tax adviser says otherwise.",

  // --- DATEV ---
  datevTitle: "DATEV",
  datevText:
    "The accounts and tax keys of the DATEV export. The first proposal is the frame SKR 03; the tax adviser confirms or changes them before the first import.",
  consultantNumber: "Consultant number",
  clientNumber: "Client number",
  accountLength: "Length of an account number",
  accountLengthHint: "4 to 8.",
  accountInvalid: "Enter an account number of up to 9 digits.",
  accounts: "Accounts",
  accountOf: {
    export: "Exports",
    oss: "Sales under the One-Stop-Shop",
    bank: "Bank",
    cash: "Cash",
    shopClearing: "Money of the webshop until it is paid out",
    paymentFees: "Fees of the payment provider",
  },
  revenue: "Revenue accounts by VAT rate",
  inputTaxKeys: "Tax keys of expenses by VAT rate",
  acquisitionTaxKeys: "Tax keys of goods from other EU countries by VAT rate",
  reverseChargeTaxKey: "Tax key of reverse charge",
  rate: "VAT rate",
  account: "Account",
  taxKey: "Tax key",
  addRow: "Add a rate",
  removeRow: (number: number) => `Remove row ${number}`,
  noRows: "No rate yet.",
  duplicateRate: "This rate is named twice.",

  // --- Retention ---
  retentionTitle: "Retention",
  retentionText: "How many years a file is kept.",
  documentsYears: "Invoices and receipts",
  recordsYears: "Other records",

  // --- Categories ---
  categoriesTitle: "Categories",
  categoriesText:
    "The categories of expenses and of other income. A category is never removed, only set inactive. Without an account, its entries are left out of the DATEV file.",
  category: (number: number) => `Category ${number}`,
  key: "Key",
  keyHint: "Small letters, digits and _, like office_rent. It never changes.",
  keyInvalid: "Enter a key like office_rent: small letters, digits and _.",
  keyTaken: "This key is already used.",
  type: "Type",
  typeName: { expense: "Expense", income: "Income" },
  nameDe: "Name, German",
  nameEn: "Name, English",
  deductible: "Lowers the profit by",
  active: "Active",
  activeOf: (name: string) => `${name}: active`,
  system: "Written by the system: stays active.",
  addCategory: "Add a category",
  removeCategory: (number: number) => `Remove category ${number}`,
  newCategory: "New, not saved yet",
};

const de: typeof en = {
  title: "Einstellungen",
  description:
    "Alles, was Inhaber oder Steuerberatung ohne ein Release ändern: die Steuersätze, die Tage, an denen eine Regel beginnt, die Texte auf den Dokumenten, die Kategorien und die Konten des DATEV-Exports.",
  saved: "Einstellungen gespeichert",
  formLabel: "Einstellungen für Rechnungen und Buchhaltung",
  inGerman: "Deutsch",
  inEnglish: "Englisch",
  percent: "%",
  days: "Tage",
  years: "Jahre",
  remove: "Entfernen",
  rateHint: "In Prozent, zum Beispiel 7 oder 19.",

  companyMissingTitle: "Firmenangaben fehlen",
  companyMissingText:
    "Ohne sie kann keine Rechnung ausgestellt werden. Sie werden in den Firmeneinstellungen eingetragen, nicht hier.",
  companyDetail: {
    name: "Firmenname",
    addressLines: "Anschrift",
    email: "E-Mail-Adresse",
    "vatId or taxNumber": "USt-IdNr. oder Steuernummer",
  },
  openCompany: "Firmeneinstellungen öffnen",
  archiveOffTitle: "Das Archiv ist ausgeschaltet",
  archiveOffText:
    "Der Server hat noch keinen Schlüssel für das Archiv: Es kann kein Beleg hochgeladen werden, und kein ausgestelltes PDF wird archiviert. Der Schlüssel wird auf dem Server gesetzt, nicht hier.",

  vatTitle: "Steuersätze",
  vatText: "Die Sätze, die eine Zeile eines Dokuments tragen darf.",
  vatRate: (number) => `Satz ${number}`,
  addRate: "Satz hinzufügen",
  removeRate: (number) => `Satz ${number} entfernen`,
  defaultRate: "Satz einer neuen Zeile",
  defaultRateHint: "Einer der Sätze oben.",
  defaultNotARate: "Bitte einen der Sätze oben wählen.",

  cashTitle: "Ist-Versteuerung",
  cashText:
    "Bei der Ist-Versteuerung (§ 20 UStG) entsteht die Umsatzsteuer mit der Zahlung des Kunden. Vor dem ersten und nach dem letzten Tag entsteht sie mit der Rechnung.",
  cashSince: "Erster Tag",
  cashSinceHint: "Leer: Die Umsatzsteuer entsteht mit der Rechnung.",
  cashUntil: "Letzter Tag",
  cashUntilHint: "Leer: kein Ende.",
  noteFrom: "Der Hinweis wird gedruckt ab",
  noteFromHint:
    "Ab diesem Tag steht der Hinweis auf jeder Rechnung des Rechnungsbereichs und unter der Abrechnung jeder Rechnung des Webshops, solange die Ist-Versteuerung gilt.",
  noteText: "Der Hinweis auf der Rechnung",
  inputVatFrom: "Vorsteuer erst nach Zahlung, ab",
  inputVatFromHint:
    "Ab diesem Tag zählt die Vorsteuer aus der Rechnung eines Lieferanten mit Ist-Versteuerung erst, wenn die Rechnung bezahlt ist.",

  invoiceTitle: "Rechnungen",
  smallInvoiceLimit: "Kleinbetragsrechnung bis",
  smallInvoiceLimitHint:
    "Bis zu diesem Bruttobetrag braucht eine Rechnung weniger Angaben (§ 33 UStDV).",
  paymentTermDays: "Zahlungsziel in Tagen",
  paymentTermDaysHint: "Sofern das Dokument nichts anderes sagt.",

  bankTitle: "Bankverbindung",
  bankText: "Steht auf Rechnungen.",
  accountHolder: "Kontoinhaber",
  iban: "IBAN",
  bic: "BIC",
  bankName: "Bank",

  textsTitle: "Texte auf den Dokumenten",
  textsText:
    "Auf Deutsch und Englisch. Diese werden an ihrer Stelle ausgefüllt: {dueDate}, {number}, {date}, {country}, {validUntil}.",
  textName: {
    invoiceIntro: "Rechnung: Einleitung",
    invoiceClosing: "Rechnung: Schluss",
    quoteIntro: "Angebot: Einleitung",
    quoteClosing: "Angebot: Schluss",
    deliveryNoteClosing: "Lieferschein: Schluss",
    paymentTerms: "Zahlungsbedingungen",
    export: "Hinweis bei einer Ausfuhr",
    oss: "Hinweis bei einem Verkauf im One-Stop-Shop",
    cancellation: "Stornorechnung",
    correction: "Rechnungskorrektur",
  },

  remindersTitle: "Zahlungserinnerungen",
  remindersText:
    "Eine bis fünf Stufen. {number}, {date} und {dueDate} werden in den Text eingesetzt.",
  level: (number) => `Stufe ${number}`,
  afterDays: "Ab wie vielen Tagen nach der Fälligkeit",
  fee: "Gebühr, die auf der Erinnerung steht",
  payWithinDays: "Tage zum Zahlen",
  reminderTitle: "Überschrift",
  reminderText: "Text",
  addLevel: "Stufe hinzufügen",
  removeLevel: (number) => `Stufe ${number} entfernen`,

  vatReturnTitle: "USt-Voranmeldung",
  interval: "Abgabe",
  intervalName: { quarter: "Vierteljährlich", month: "Monatlich" },
  dueDay: "Fällig am Tag des Folgemonats",
  dueDayHint: "1 bis 28.",
  extension: "Verlängerung durch das Finanzamt",
  extensionName: { "0": "Keine", "1": "Ein Monat (Dauerfristverlängerung)" },
  remindDaysBefore: "Erinnerungen, Tage vor der Fälligkeit",
  remindDaysBeforeHint:
    "Bis zu fünf Zahlen von 0 bis 60, durch Kommas getrennt. Leer: keine Erinnerung.",
  remindDaysInvalid:
    "Bitte bis zu fünf Zahlen von 0 bis 60 eingeben, durch Kommas getrennt.",
  reminderEmail: "Wer erinnert wird",
  reminderEmailHint: "Leer: die E-Mail-Adresse des Unternehmens.",
  state: "Bundesland",
  stateHint: "Zwei Großbuchstaben, für seine Feiertage: RP.",
  stateInvalid:
    "Bitte das Bundesland mit zwei Buchstaben eingeben, zum Beispiel RP.",

  thresholdsTitle: "Grenzen",
  thresholdsText:
    "Der Jahresumsatz, bis zu dem die Ist-Versteuerung erlaubt ist, und die Nettoumsätze an Verbraucher in anderen EU-Ländern (§ 3c UStG), jeweils mit dem Anteil, ab dem eine Warnung erscheint.",
  turnover: "Grenze des Jahresumsatzes",
  turnoverWarn: "Warnung ab",
  ossLimit: "Grenze für Verkäufe an Verbraucher in anderen EU-Ländern",
  ossWarn: "Warnung ab",

  ossTitle: "One-Stop-Shop",
  ossText:
    "Einmal eingeschaltet, trägt eine Rechnung des Rechnungsbereichs an einen Verbraucher in einem anderen EU-Land die Umsatzsteuer dieses Landes. Kein Satz eines anderen Landes ist eingebaut: Ein Land ohne Sätze wird abgelehnt. Die Kasse des Webshops ändert sich nicht.",
  ossActive: "Der One-Stop-Shop ist eingeschaltet",
  ossSince: "Seit",
  ossRates: "Sätze je Land",
  country: "Land",
  standard: "Regelsatz",
  reduced: "Ermäßigter Satz",
  reducedHint: "Leer: keiner.",
  addCountry: "Land hinzufügen",
  removeCountry: (number) => `Land ${number} entfernen`,
  noCountries: "Noch hat kein Land Sätze.",

  feesTitle: "Gebühren des Zahlungsanbieters",
  feesText:
    "Wie die Gebühr des Zahlungsanbieters umsatzsteuerlich behandelt wird. Das steht nur in Rechnungen & Buchhaltung: keine Bestellung, keine Gebühr und weder Kosten noch Gewinn einer Bestellung ändern sich.",
  treatment: "Umsatzsteuerliche Behandlung",
  treatmentName: {
    no_vat: "Keine Umsatzsteuer",
    reverse_charge:
      "Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG)",
  },
  treatmentHint: {
    no_vat: "Die Gebühr bleibt außerhalb der Umsatzsteuer-Voranmeldung.",
    reverse_charge:
      "Der Anbieter sitzt in einem anderen EU-Land und berechnet keine Umsatzsteuer: Das Unternehmen schuldet die Umsatzsteuer auf die Gebühr und zieht denselben Betrag in derselben Voranmeldung als Vorsteuer ab (Kennzahl 46 und 67).",
  },
  feeVatRate: "Steuersatz der Gebühr",
  feeVatRateHint: "19 %, sofern die Steuerberatung nichts anderes sagt.",

  datevTitle: "DATEV",
  datevText:
    "Die Konten und Steuerschlüssel des DATEV-Exports. Der erste Vorschlag ist der Kontenrahmen SKR 03; die Steuerberatung bestätigt oder ändert sie vor dem ersten Import.",
  consultantNumber: "Beraternummer",
  clientNumber: "Mandantennummer",
  accountLength: "Länge einer Kontonummer",
  accountLengthHint: "4 bis 8.",
  accountInvalid: "Bitte eine Kontonummer mit bis zu 9 Ziffern eingeben.",
  accounts: "Konten",
  accountOf: {
    export: "Ausfuhren",
    oss: "Umsätze im One-Stop-Shop",
    bank: "Bank",
    cash: "Kasse",
    shopClearing: "Geld des Webshops bis zur Auszahlung",
    paymentFees: "Gebühren des Zahlungsanbieters",
  },
  revenue: "Erlöskonten je Steuersatz",
  inputTaxKeys: "Steuerschlüssel der Ausgaben je Steuersatz",
  acquisitionTaxKeys:
    "Steuerschlüssel für Waren aus anderen EU-Ländern je Steuersatz",
  reverseChargeTaxKey: "Steuerschlüssel für Reverse Charge",
  rate: "Steuersatz",
  account: "Konto",
  taxKey: "Steuerschlüssel",
  addRow: "Satz hinzufügen",
  removeRow: (number) => `Zeile ${number} entfernen`,
  noRows: "Noch kein Satz.",
  duplicateRate: "Dieser Satz steht zweimal da.",

  retentionTitle: "Aufbewahrung",
  retentionText: "Wie viele Jahre eine Datei aufbewahrt wird.",
  documentsYears: "Rechnungen und Belege",
  recordsYears: "Sonstige Unterlagen",

  categoriesTitle: "Kategorien",
  categoriesText:
    "Die Kategorien der Ausgaben und der sonstigen Einnahmen. Eine Kategorie wird nie entfernt, nur inaktiv gesetzt. Ohne Konto fehlen ihre Buchungen in der DATEV-Datei.",
  category: (number) => `Kategorie ${number}`,
  key: "Schlüssel",
  keyHint:
    "Kleinbuchstaben, Ziffern und _, wie office_rent. Er ändert sich nie.",
  keyInvalid:
    "Bitte einen Schlüssel wie office_rent eingeben: Kleinbuchstaben, Ziffern und _.",
  keyTaken: "Dieser Schlüssel ist schon vergeben.",
  type: "Art",
  typeName: { expense: "Ausgabe", income: "Einnahme" },
  nameDe: "Name, Deutsch",
  nameEn: "Name, Englisch",
  deductible: "Mindert den Gewinn zu",
  active: "Aktiv",
  activeOf: (name) => `${name}: aktiv`,
  system: "Wird vom System geschrieben: bleibt aktiv.",
  addCategory: "Kategorie hinzufügen",
  removeCategory: (number) => `Kategorie ${number} entfernen`,
  newCategory: "Neu, noch nicht gespeichert",
};

export const settingsText = { en, de };
