// The words of the reports (billing.md, sections 11 and 12), in English and
// German. `de` has the type of `en`: a text that is missing in one language
// does not compile.

import type { BillingCsvType, BillingThresholdState } from "@/lib/api/types";

const en = {
  title: "Reports",
  description:
    "The profit on the cash basis, the limits of the year, the sales to consumers in other EU countries and the files for the tax adviser. Every figure is worked out by the API.",
  tabs: "Reports",
  tab: {
    eur: "Profit (EÜR)",
    thresholds: "Limits",
    oss: "EU sales",
    exports: "Exports",
  },
  from: "From",
  to: "to",
  previousYear: "The year before",
  nextYear: "The year after",

  // --- EÜR ---
  eurIntro:
    "Money received and money paid in the range, as the cash basis has it: VAT received is income, VAT paid is an expense. Depreciation of assets (AfA) is not worked out.",
  eurRange: (from: string, to: string) => `${from} to ${to}`,
  income: "Income",
  incomeCaption: "Income in the range",
  expenses: "Expenses",
  expensesCaption: "Expenses in the range",
  position: "Position",
  account: "Account",
  amount: "Amount",
  deductible: "Lowers the profit",
  nonDeductible: "Not deductible",
  salesAt: (rate: string) => `Sales at ${rate}, net`,
  salesTaxFree: "Of the sales: tax-free deliveries within the EU and exports",
  salesNet: "Sales, net",
  vatReceived: "VAT received",
  vatRefunded: "VAT refunded by the tax office",
  totalIncome: "Total income",
  paymentFees: "Fees of the payment provider",
  inputVatPaid: "Input VAT paid",
  vatPaid: "VAT paid to the tax office",
  totalNonDeductible: "Of the expenses: not deductible",
  totalExpenses: "Total expenses",
  profit: "Profit",
  profitHint: "A negative amount is a loss.",

  // --- Thresholds ---
  thresholdsIntro: "How close the year is to its limits.",
  turnover: "Turnover of the year",
  turnoverHint:
    "The net sales of the year by the documents of the webshop and of billing.",
  ossSales: "Sales to consumers in other EU countries",
  ossSalesHint: "Net, of the webshop and of billing.",
  value: "So far",
  limit: "Limit",
  percent: "Of the limit",
  warnFrom: "Warning from",
  percentOf: (percent: string) => `${percent} %`,
  state: {
    ok: "Within the limit",
    warning: "Close to the limit",
    exceeded: "Limit passed",
  } satisfies Record<BillingThresholdState, string>,
  adviser:
    "What follows from a passed limit is for the tax adviser to confirm: the turnover limit of § 20 UStG looks at the year before, so taxation on payments would end with the following year; above the limit for sales to consumers in other EU countries, the VAT of the country of destination applies (§ 3c UStG).",

  // --- OSS ---
  ossIntro:
    "The net sales of the year to consumers in other EU countries, by the country of the delivery address, and the figures of the One-Stop-Shop return of a quarter.",
  ossActive: (since: string) =>
    `The One-Stop-Shop is switched on since ${since}: invoices of billing to consumers in other EU countries carry the VAT of the country of destination.`,
  ossActiveNoDay:
    "The One-Stop-Shop is switched on: invoices of billing to consumers in other EU countries carry the VAT of the country of destination.",
  ossInactive:
    "The One-Stop-Shop is switched off: German VAT is charged on sales to consumers in other EU countries.",
  byCountry: "By country",
  byCountryCaption: (year: string) =>
    `Net sales to consumers in other EU countries in ${year}, by country`,
  country: "Country",
  net: "Net",
  noCountry: "No sale to a consumer in another EU country this year.",
  rates: "VAT rates of the countries",
  ratesCaption: "VAT rates of the countries of destination, from the settings",
  standard: "Standard rate",
  reduced: "Reduced rate",
  noReduced: "None",
  noRates: "No country has rates in the settings.",
  quarter: "Quarter",
  quarterName: (quarter: string) => `Quarter ${quarter}`,
  report: (period: string) => `OSS return ${period}`,
  reportRange: (from: string, to: string) => `${from} to ${to}`,
  reportCaption: (period: string) => `Figures of the OSS return ${period}`,
  vatRate: "VAT rate",
  vat: "VAT",
  total: "Total",
  noReportRows: "No sale under the One-Stop-Shop in this quarter.",
  chooseQuarter: "Choose a quarter to see the figures of its OSS return.",

  // --- Exports ---
  csvTitle: "CSV export",
  csvText:
    "A file for a spreadsheet: semicolons, a decimal comma, UTF-8. A cell that begins like a formula is written as text.",
  csvType: "What",
  csv: {
    invoices: "Invoices",
    income: "Income",
    expenses: "Expenses",
    vat: "VAT",
  } satisfies Record<BillingCsvType, string>,
  downloadCsv: "Download CSV",
  datevTitle: "DATEV export",
  datevText:
    "A booking batch (Buchungsstapel) on the cash basis, with the accounts and tax keys of the settings. The range lies in one calendar year.",
  datevPreview: "What the file would hold",
  bookings: "Bookings",
  datevReady: "Nothing is missing: the file is complete.",
  datevNotReady:
    "Something is missing, named below. The file can still be downloaded.",
  missingSettings: "Empty in the settings",
  datevSetting: {
    "datev.consultantNumber": "DATEV: consultant number",
    "datev.clientNumber": "DATEV: client number",
  } as Record<string, string>,
  openSettings: "Open the settings",
  skipped: "Left out because an account is missing",
  skippedCaption: "Bookings the DATEV file leaves out",
  skippedReason: { no_account: "No account in the settings" },
  booking: "Booking",
  reason: "Why",
  downloadDatev: "Download DATEV file",
};

const de: typeof en = {
  title: "Auswertungen",
  description:
    "Der Gewinn nach Zufluss und Abfluss, die Grenzen des Jahres, die Verkäufe an Verbraucher in anderen EU-Ländern und die Dateien für die Steuerberatung. Jede Zahl rechnet die API aus.",
  tabs: "Auswertungen",
  tab: {
    eur: "Gewinn (EÜR)",
    thresholds: "Grenzen",
    oss: "EU-Verkäufe",
    exports: "Exporte",
  },
  from: "Vom",
  to: "bis",
  previousYear: "Das Jahr davor",
  nextYear: "Das Jahr danach",

  eurIntro:
    "Eingenommenes und ausgegebenes Geld im Zeitraum, nach Zufluss und Abfluss: Vereinnahmte Umsatzsteuer ist Einnahme, gezahlte Umsatzsteuer ist Ausgabe. Abschreibungen (AfA) werden nicht berechnet.",
  eurRange: (from, to) => `${from} bis ${to}`,
  income: "Einnahmen",
  incomeCaption: "Einnahmen im Zeitraum",
  expenses: "Ausgaben",
  expensesCaption: "Ausgaben im Zeitraum",
  position: "Position",
  account: "Konto",
  amount: "Betrag",
  deductible: "Mindert den Gewinn",
  nonDeductible: "Nicht abziehbar",
  salesAt: (rate) => `Umsätze zu ${rate}, netto`,
  salesTaxFree:
    "Von den Umsätzen: steuerfreie Lieferungen in die EU und Ausfuhren",
  salesNet: "Umsätze, netto",
  vatReceived: "Vereinnahmte Umsatzsteuer",
  vatRefunded: "Vom Finanzamt erstattete Umsatzsteuer",
  totalIncome: "Summe der Einnahmen",
  paymentFees: "Gebühren des Zahlungsanbieters",
  inputVatPaid: "Gezahlte Vorsteuer",
  vatPaid: "An das Finanzamt gezahlte Umsatzsteuer",
  totalNonDeductible: "Von den Ausgaben: nicht abziehbar",
  totalExpenses: "Summe der Ausgaben",
  profit: "Gewinn",
  profitHint: "Ein negativer Betrag ist ein Verlust.",

  thresholdsIntro: "Wie nah das Jahr an seinen Grenzen ist.",
  turnover: "Jahresumsatz",
  turnoverHint:
    "Die Nettoumsätze des Jahres nach den Dokumenten des Webshops und des Rechnungsbereichs.",
  ossSales: "Verkäufe an Verbraucher in anderen EU-Ländern",
  ossSalesHint: "Netto, aus dem Webshop und dem Rechnungsbereich.",
  value: "Bisher",
  limit: "Grenze",
  percent: "Von der Grenze",
  warnFrom: "Warnung ab",
  percentOf: (percent) => `${percent} %`,
  state: {
    ok: "Unter der Grenze",
    warning: "Nah an der Grenze",
    exceeded: "Grenze überschritten",
  },
  adviser:
    "Was aus einer überschrittenen Grenze folgt, bestätigt die Steuerberatung: Die Umsatzgrenze des § 20 UStG schaut auf das Vorjahr, die Ist-Versteuerung würde also mit dem folgenden Jahr enden; über der Grenze für Verkäufe an Verbraucher in anderen EU-Ländern gilt die Umsatzsteuer des Bestimmungslandes (§ 3c UStG).",

  ossIntro:
    "Die Nettoumsätze des Jahres an Verbraucher in anderen EU-Ländern, nach dem Land der Lieferadresse, und die Zahlen der One-Stop-Shop-Meldung eines Quartals.",
  ossActive: (since) =>
    `Der One-Stop-Shop ist seit dem ${since} eingeschaltet: Rechnungen des Rechnungsbereichs an Verbraucher in anderen EU-Ländern tragen die Umsatzsteuer des Bestimmungslandes.`,
  ossActiveNoDay:
    "Der One-Stop-Shop ist eingeschaltet: Rechnungen des Rechnungsbereichs an Verbraucher in anderen EU-Ländern tragen die Umsatzsteuer des Bestimmungslandes.",
  ossInactive:
    "Der One-Stop-Shop ist ausgeschaltet: Auf Verkäufe an Verbraucher in anderen EU-Ländern wird deutsche Umsatzsteuer berechnet.",
  byCountry: "Nach Land",
  byCountryCaption: (year) =>
    `Nettoumsätze an Verbraucher in anderen EU-Ländern ${year}, nach Land`,
  country: "Land",
  net: "Netto",
  noCountry:
    "In diesem Jahr kein Verkauf an einen Verbraucher in einem anderen EU-Land.",
  rates: "Steuersätze der Länder",
  ratesCaption: "Steuersätze der Bestimmungsländer, aus den Einstellungen",
  standard: "Regelsatz",
  reduced: "Ermäßigter Satz",
  noReduced: "Keiner",
  noRates: "In den Einstellungen hat kein Land Steuersätze.",
  quarter: "Quartal",
  quarterName: (quarter) => `${quarter}. Quartal`,
  report: (period) => `OSS-Meldung ${period}`,
  reportRange: (from, to) => `${from} bis ${to}`,
  reportCaption: (period) => `Zahlen der OSS-Meldung ${period}`,
  vatRate: "Steuersatz",
  vat: "Umsatzsteuer",
  total: "Summe",
  noReportRows: "In diesem Quartal kein Umsatz im One-Stop-Shop.",
  chooseQuarter:
    "Bitte ein Quartal wählen, um die Zahlen seiner OSS-Meldung zu sehen.",

  csvTitle: "CSV-Export",
  csvText:
    "Eine Datei für eine Tabellenkalkulation: Semikolons, Dezimalkomma, UTF-8. Eine Zelle, die wie eine Formel beginnt, wird als Text geschrieben.",
  csvType: "Was",
  csv: {
    invoices: "Rechnungen",
    income: "Einnahmen",
    expenses: "Ausgaben",
    vat: "Umsatzsteuer",
  },
  downloadCsv: "CSV herunterladen",
  datevTitle: "DATEV-Export",
  datevText:
    "Ein Buchungsstapel nach Zufluss und Abfluss, mit den Konten und Steuerschlüsseln der Einstellungen. Der Zeitraum liegt in einem Kalenderjahr.",
  datevPreview: "Was die Datei enthalten würde",
  bookings: "Buchungen",
  datevReady: "Es fehlt nichts: Die Datei ist vollständig.",
  datevNotReady:
    "Es fehlt etwas, siehe unten. Die Datei kann trotzdem heruntergeladen werden.",
  missingSettings: "In den Einstellungen leer",
  datevSetting: {
    "datev.consultantNumber": "DATEV: Beraternummer",
    "datev.clientNumber": "DATEV: Mandantennummer",
  },
  openSettings: "Einstellungen öffnen",
  skipped: "Ausgelassen, weil ein Konto fehlt",
  skippedCaption: "Buchungen, die in der DATEV-Datei fehlen",
  skippedReason: { no_account: "Kein Konto in den Einstellungen" },
  booking: "Buchung",
  reason: "Warum",
  downloadDatev: "DATEV-Datei herunterladen",
};

export const reportsText = { en, de };
