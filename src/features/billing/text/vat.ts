// The words of the advance VAT return (billing.md, sections 10 and 17), in
// English and German. `de` has the type of `en`: a text that is missing in
// one language does not compile.

const en = {
  title: "VAT return",
  description:
    "The advance VAT returns of a year with their due days. A summary to copy into ELSTER or to hand to the tax adviser. Nothing is sent to the tax office.",
  interval: {
    quarter: "The return is filed every quarter.",
    month: "The return is filed every month.",
  },
  previousYear: "The year before",
  nextYear: "The year after",
  caption: (year: string) => `VAT return periods of ${year}`,
  period: "Period",
  range: (from: string, to: string) => `${from} to ${to}`,
  dueOn: "Due on",
  state: "State",
  filedOn: "Filed on",
  payableFiled: "Kennzahl 83, as filed",
  periodState: {
    filed: "Filed",
    overdue: "Overdue",
    toFile: "To file",
    running: "Running",
  },
  open: (period: string) => `Open the VAT return ${period}`,
  empty: "No periods",
  emptyText: "The API answered no period for this year.",

  back: "VAT return",
  periodTitle: (period: string) => `VAT return ${period}`,
  notOver:
    "This period is not over yet. The figures are what it comes to so far.",
  overdue: (dueDate: string) =>
    `This return was due on ${dueDate} and is not marked as filed.`,
  cashAccounting: {
    off: "Output VAT counts with the invoice.",
    since: (since: string) =>
      `Output VAT counts when the customer pays (taxation on payments), since ${since}.`,
    between: (since: string, until: string) =>
      `Output VAT counts when the customer pays (taxation on payments), from ${since} to ${until}.`,
  },
  figures: "The figures of the return",
  figuresNow: "As the records stand now",
  figuresFiled: "As filed",
  linesCaption: (period: string) => `Lines of the VAT return ${period}`,
  code: "Kennzahl",
  noCode:
    "No Kennzahl: a domestic sale without VAT, for the tax adviser to classify",
  what: "What",
  base: "Base, whole euros",
  tax: "Tax",
  noLines: "No line has a figure.",
  outputTax: "Output VAT",
  selfAssessedTax: "VAT owed on purchases (EU, § 13b)",
  inputTax: "Input VAT",
  payable: "To pay, Kennzahl 83",
  payableHint: "A negative amount comes back.",
  feesTitle: "Payment provider fees",
  feesText:
    "How much of Kennzahl 46 and 67 comes from the fees of the payment provider. Owed and deducted in the same return: the amount payable does not change.",
  feesBase: "Base",
  feesVatOwed: "VAT owed (Kennzahl 46)",
  feesInputVat: "Input VAT (Kennzahl 67)",
  elster: "Copy these figures into ELSTER. Nothing is sent from here.",
  ossTitle: "Sales under the One-Stop-Shop",
  oss: (net: string, vat: string) =>
    `${net} net with ${vat} of VAT are in no line of this return: they are declared in the OSS return.`,

  markFiled: "Mark as filed",
  markFiledTitle: (period: string) => `Mark the VAT return ${period} as filed?`,
  markFiledText: (to: string) =>
    `The figures of this moment are kept and the period is closed: nothing dated up to ${to} can be entered, changed or voided afterwards. Only the newest filed period can be opened again. Nothing is sent to the tax office from here.`,
  markedFiled: (period: string) => `${period} is marked as filed`,
  markedFiledText: "The period is closed.",
  notOverYet: "The period is not over yet.",
  filedAt: (when: string) =>
    `Marked as filed on ${when}. The period is closed.`,
  differsTitle: "The records no longer give what was filed",
  differsText: (filed: string, now: string) =>
    `Kennzahl 83 was ${filed} when the return was filed and is ${now} as the records stand now. Ask the tax adviser whether a corrected return is needed.`,
  sameAsFiled: "The records still give what was filed.",

  reopen: "Open again",
  reopenTitle: (period: string) => `Open the VAT return ${period} again?`,
  reopenText:
    "The period is open again: its records can be changed, and the return has to be marked as filed anew. Only the newest filed period can be opened.",
  reopenReason: "Why it is opened again",
  reopened: (period: string) => `${period} is open again`,
};

const de: typeof en = {
  title: "USt-Voranmeldung",
  description:
    "Die Umsatzsteuer-Voranmeldungen eines Jahres mit ihren Fälligkeiten. Eine Zusammenstellung zum Übertragen in ELSTER oder für die Steuerberatung. Es wird nichts an das Finanzamt gesendet.",
  interval: {
    quarter: "Die Voranmeldung wird vierteljährlich abgegeben.",
    month: "Die Voranmeldung wird monatlich abgegeben.",
  },
  previousYear: "Das Jahr davor",
  nextYear: "Das Jahr danach",
  caption: (year) => `Voranmeldungszeiträume ${year}`,
  period: "Zeitraum",
  range: (from, to) => `${from} bis ${to}`,
  dueOn: "Fällig am",
  state: "Stand",
  filedOn: "Abgegeben am",
  payableFiled: "Kennzahl 83, wie abgegeben",
  periodState: {
    filed: "Abgegeben",
    overdue: "Überfällig",
    toFile: "Abzugeben",
    running: "Läuft",
  },
  open: (period) => `Voranmeldung ${period} öffnen`,
  empty: "Keine Zeiträume",
  emptyText: "Die API hat für dieses Jahr keinen Zeitraum geantwortet.",

  back: "USt-Voranmeldung",
  periodTitle: (period) => `USt-Voranmeldung ${period}`,
  notOver:
    "Dieser Zeitraum ist noch nicht zu Ende. Die Zahlen zeigen den bisherigen Stand.",
  overdue: (dueDate) =>
    `Diese Voranmeldung war am ${dueDate} fällig und ist nicht als abgegeben markiert.`,
  cashAccounting: {
    off: "Die Umsatzsteuer entsteht mit der Rechnung.",
    since: (since) =>
      `Die Umsatzsteuer entsteht mit der Zahlung des Kunden (Ist-Versteuerung), seit dem ${since}.`,
    between: (since, until) =>
      `Die Umsatzsteuer entsteht mit der Zahlung des Kunden (Ist-Versteuerung), vom ${since} bis zum ${until}.`,
  },
  figures: "Die Zahlen der Voranmeldung",
  figuresNow: "Nach heutigem Stand der Bücher",
  figuresFiled: "Wie abgegeben",
  linesCaption: (period) => `Zeilen der USt-Voranmeldung ${period}`,
  code: "Kennzahl",
  noCode:
    "Keine Kennzahl: ein Inlandsumsatz ohne Umsatzsteuer, den die Steuerberatung einordnet",
  what: "Was",
  base: "Bemessungsgrundlage, volle Euro",
  tax: "Steuer",
  noLines: "Keine Zeile hat einen Betrag.",
  outputTax: "Umsatzsteuer",
  selfAssessedTax: "Geschuldete Steuer auf Einkäufe (EU, § 13b)",
  inputTax: "Vorsteuer",
  payable: "Zahllast, Kennzahl 83",
  payableHint: "Ein negativer Betrag wird erstattet.",
  feesTitle: "Gebühren des Zahlungsanbieters",
  feesText:
    "Wie viel der Kennzahlen 46 und 67 aus den Gebühren des Zahlungsanbieters stammt. In derselben Voranmeldung geschuldet und abgezogen: Die Zahllast ändert sich nicht.",
  feesBase: "Bemessungsgrundlage",
  feesVatOwed: "Geschuldete Umsatzsteuer (Kennzahl 46)",
  feesInputVat: "Vorsteuer (Kennzahl 67)",
  elster:
    "Übertragen Sie diese Zahlen in ELSTER. Von hier wird nichts gesendet.",
  ossTitle: "Umsätze im One-Stop-Shop",
  oss: (net, vat) =>
    `${net} netto mit ${vat} Umsatzsteuer stehen in keiner Zeile dieser Voranmeldung: Sie werden in der OSS-Meldung erklärt.`,

  markFiled: "Als abgegeben markieren",
  markFiledTitle: (period) =>
    `USt-Voranmeldung ${period} als abgegeben markieren?`,
  markFiledText: (to) =>
    `Die Zahlen dieses Moments werden festgehalten und der Zeitraum wird geschlossen: Bis zum ${to} kann danach nichts mehr erfasst, geändert oder storniert werden. Nur der neueste abgegebene Zeitraum kann wieder geöffnet werden. Von hier wird nichts an das Finanzamt gesendet.`,
  markedFiled: (period) => `${period} ist als abgegeben markiert`,
  markedFiledText: "Der Zeitraum ist geschlossen.",
  notOverYet: "Der Zeitraum ist noch nicht zu Ende.",
  filedAt: (when) =>
    `Am ${when} als abgegeben markiert. Der Zeitraum ist geschlossen.`,
  differsTitle: "Die Bücher ergeben nicht mehr, was abgegeben wurde",
  differsText: (filed, now) =>
    `Die Kennzahl 83 war bei der Abgabe ${filed} und ist nach heutigem Stand ${now}. Bitte mit der Steuerberatung klären, ob eine berichtigte Voranmeldung nötig ist.`,
  sameAsFiled: "Die Bücher ergeben weiterhin, was abgegeben wurde.",

  reopen: "Wieder öffnen",
  reopenTitle: (period) => `USt-Voranmeldung ${period} wieder öffnen?`,
  reopenText:
    "Der Zeitraum ist dann wieder offen: Seine Buchungen können geändert werden, und die Voranmeldung muss erneut als abgegeben markiert werden. Nur der neueste abgegebene Zeitraum kann geöffnet werden.",
  reopenReason: "Warum er wieder geöffnet wird",
  reopened: (period) => `${period} ist wieder offen`,
};

export const vatText = { en, de };
