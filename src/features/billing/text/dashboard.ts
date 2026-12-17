// The words of the dashboard of Billing & Accounting, in English and
// German. `de` has the type of `en`: a text that is missing in one language
// does not compile.

const en = {
  title: "Dashboard",
  description:
    "Money that came in and went out in the range, the VAT that is due and the invoices that are still unpaid. Every figure is the API's.",
  segment: "Customers",
  segmentName: { all: "All", b2b: "B2B", b2c: "B2C" },
  segmentHint: "B2B and B2C change the income and the unpaid invoices.",
  range: "Range",
  rangeOf: (from: string, to: string) => `${from} to ${to}`,
  warnings: "Needs attention",
  openVatReturn: "Open the VAT return",
  openCompany: "Company settings",
  openSettings: "Billing settings",
  openReports: "Open the reports",
  income: "Income",
  incomeDetail: (sales: string, other: string) =>
    `Sales ${sales}, other income ${other}`,
  expenses: "Expenses",
  expensesDetail: (entries: string, fees: string) =>
    `Entries ${entries}, payment fees ${fees}`,
  profit: "Profit",
  profitDetail: "Income less expenses, without VAT",
  vatDue: (period: string) => `VAT due, ${period}`,
  vatCurrent: (period: string) => `VAT so far, ${period}`,
  vatDueOn: (day: string) => `Due on ${day}`,
  vatOverdue: (day: string) => `Was due on ${day}`,
  vatRefund: "Comes back from the tax office",
  unpaid: "Unpaid invoices",
  unpaidDetail: (count: number) =>
    count === 1 ? "1 invoice" : `${count} invoices`,
  unpaidOverdue: (count: number, amount: string) =>
    count === 1 ? `1 overdue, ${amount}` : `${count} overdue, ${amount}`,
  showUnpaid: "Show the open invoices",
  thresholds: (year: number) => `Limits of ${year}`,
  turnover: "Turnover of the year",
  oss: "Sales to consumers in other EU countries",
  ossActive: "The VAT of the country of destination is charged already.",
  thresholdOf: (value: string, limit: string, percent: string) =>
    `${value} of ${limit} (${percent} %)`,
  thresholdState: { ok: "Below", warning: "Close", exceeded: "Exceeded" },
  chart: "Income and expenses per month",
  months: "Months of the range",
  month: "Month",
  loadFailed: "The dashboard could not be loaded",
};

const de: typeof en = {
  title: "Übersicht",
  description:
    "Geld, das im Zeitraum eingegangen und abgeflossen ist, die fällige Umsatzsteuer und die noch offenen Rechnungen. Jede Zahl kommt von der API.",
  segment: "Kunden",
  segmentName: { all: "Alle", b2b: "B2B", b2c: "B2C" },
  segmentHint: "B2B und B2C ändern die Einnahmen und die offenen Rechnungen.",
  range: "Zeitraum",
  rangeOf: (from, to) => `${from} bis ${to}`,
  warnings: "Zu erledigen",
  openVatReturn: "Voranmeldung öffnen",
  openCompany: "Firmeneinstellungen",
  openSettings: "Einstellungen der Buchhaltung",
  openReports: "Berichte öffnen",
  income: "Einnahmen",
  incomeDetail: (sales, other) =>
    `Verkäufe ${sales}, sonstige Einnahmen ${other}`,
  expenses: "Ausgaben",
  expensesDetail: (entries, fees) =>
    `Buchungen ${entries}, Zahlungsgebühren ${fees}`,
  profit: "Gewinn",
  profitDetail: "Einnahmen abzüglich Ausgaben, ohne USt",
  vatDue: (period) => `USt fällig, ${period}`,
  vatCurrent: (period) => `USt bisher, ${period}`,
  vatDueOn: (day) => `Fällig am ${day}`,
  vatOverdue: (day) => `War am ${day} fällig`,
  vatRefund: "Erstattung vom Finanzamt",
  unpaid: "Offene Rechnungen",
  unpaidDetail: (count) => (count === 1 ? "1 Rechnung" : `${count} Rechnungen`),
  unpaidOverdue: (count, amount) => `${count} überfällig, ${amount}`,
  showUnpaid: "Offene Rechnungen anzeigen",
  thresholds: (year) => `Grenzen ${year}`,
  turnover: "Jahresumsatz",
  oss: "Verkäufe an Verbraucher in anderen EU-Ländern",
  ossActive: "Die USt des Bestimmungslandes wird bereits berechnet.",
  thresholdOf: (value, limit, percent) =>
    `${value} von ${limit} (${percent} %)`,
  thresholdState: { ok: "Darunter", warning: "Nah", exceeded: "Überschritten" },
  chart: "Einnahmen und Ausgaben je Monat",
  months: "Monate des Zeitraums",
  month: "Monat",
  loadFailed: "Die Übersicht konnte nicht geladen werden",
};

export const dashboardText = { en, de };
