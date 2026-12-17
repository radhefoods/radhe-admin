// The words of expenses and other income (billing.md, sections 5, 6 and
// 17 "Expenses with a receipt"), in English and German. `de` has the type
// of `en`: a text that is missing in one language does not compile.

const en = {
  title: "Expenses & income",
  description:
    "Supplier invoices, rent, fees, interest: what is not a sale of your own invoices. Sales of the webshop and invoices of billing are never entered here.",
  caption: "Expenses and other income",
  /** What the pager counts: "3 records". English adds its own plural. */
  pageNoun: (_total: number) => "record",
  newExpense: "New expense",
  newIncome: "New income",
  backToList: "Expenses & income",

  searchLabel: "Search expenses and income",
  searchPlaceholder: "Supplier, number, description",
  filterType: "Type",
  filterCategory: "Category",
  filterState: "State",
  filterFrom: "From",
  filterTo: "To",
  filterContact: "Contact",
  removeContactFilter: "Show the entries of every contact",
  voidHint: "Void entries are listed only with the state Void.",

  columnDate: "Date",
  columnParty: "Supplier or payer",
  columnNumber: "Number",
  columnCategory: "Category",
  columnType: "Type",
  columnState: "State",
  columnGross: "Amount",
  columnOutstanding: "Open",

  emptyTitle: "No entry yet",
  emptyText:
    "Enter a supplier's invoice with its receipt, or read an electronic invoice into the form.",
  emptyFilteredTitle: "No entry matches",
  emptyFilteredText:
    "Change the search or the filters. The search looks at supplier, number, description and VAT ID.",
  createFirst: "Enter the first expense",

  // --- The form ---------------------------------------------------------------
  newTitle: { expense: "New expense", income: "New income" },
  editTitle: { expense: "Change expense", income: "Change income" },
  formDescription: {
    expense:
      "The receipt first, then what it says. Every amount is worked out by the API when the entry is saved.",
    income:
      "Money that came in and is not a sale: interest, a refund, a grant. It carries no VAT; a sale with VAT needs an invoice.",
  },

  partyTitle: { expense: "Supplier", income: "Payer" },
  partyPlaceholder: "Search the contacts, or type a name",
  partyListLabel: "Suppliers among the contacts",
  partyEmpty: "No supplier among the contacts matches. The typed name is used.",
  partyHint: {
    expense:
      "Pick a supplier from the contacts, or type the name as the receipt states it.",
    income: "Who paid, as the receipt states it.",
  },
  partyLinked: (name: string) => `Contact of billing: ${name}`,
  partyUnlink: "Use the typed name only",
  newSupplier: "New supplier (opens in a new tab)",
  partyCountry: "Country",
  partyCountryHint: "Two letters. Empty: the contact's country, else DE.",
  partyVatId: "VAT ID",

  receiptTitle: "Receipt",
  date: "Date on the receipt",
  number: "Invoice number",
  numberHint:
    "Of the supplier. The same supplier and number are not entered twice.",
  descriptionLabel: "Description",
  category: "Category",
  categoryChoose: "Choose a category",
  noCategories:
    "There is no active category of this type. Categories are kept in the settings of billing.",
  taxTreatment: "Tax treatment",
  taxTreatmentHint: {
    domestic: "The invoice states German VAT.",
    eu_acquisition:
      "Invoiced without VAT by a supplier in another EU country. The VAT you owe and deduct is worked out on the net amount, at the German rate chosen below.",
    reverse_charge:
      "A service from abroad, invoiced without VAT. The VAT you owe and deduct is worked out on the net amount, at the German rate chosen below.",
    import:
      "From a supplier outside the EU, without VAT on the lines. The import VAT paid to customs is entered below.",
    none: "No VAT.",
  },

  amountsTitle: "Amounts",
  amountsHint: "One line per VAT rate, as the receipt adds them up.",
  amountsIncludeVat: "The amounts include VAT",
  amountsIncludeVatHint: "Off: the amounts are net and the VAT is added.",
  lineLegend: (line: number) => `Line ${line}`,
  lineRate: "VAT rate",
  lineAmount: "Amount",
  lineAmountGross: "Amount with VAT",
  lineAmountNet: "Net amount",
  lineVat: "VAT on the receipt",
  lineVatHint:
    "Only when the receipt states another VAT than the rate gives, by rounding. Emptied when the amount or the rate of the line changes.",
  addLine: "Add a VAT rate",
  removeLine: (line: number) => `Remove line ${line}`,
  creditHint: "A credit of the supplier has a minus on every line.",
  importVat: "Import VAT paid to customs",

  inputVatFormTitle: "When the input VAT counts",
  inputVatFormHint:
    "It counts once the goods and a valid invoice are there, on the later of the two days.",
  goodsReceivedOn: "Goods received on",
  invoiceReceivedOn: "Invoice received on",
  validInvoice: "A valid invoice is there",
  validInvoiceHint: "Without a valid invoice no input VAT counts.",
  supplierCashAccounting: "Supplier taxed on payments",
  supplierCashAccountingHint:
    "The input VAT then counts in the measure the invoice is paid.",
  notes: "Notes",
  notesHint: "Internal.",

  paidTitle: "Payment",
  paidOn: "Paid on",
  paidOnHint:
    "Empty: not paid yet. With a day, the whole amount moved on that day.",
  paidMethod: "Method",
  paidReference: "Reference",
  paidLater: "Payments of a saved entry are recorded on its page.",

  filesTitle: "Receipts",
  filesHint:
    "PDF, JPEG, PNG, WebP or XML. A file is stored at once and belongs to the entry when it is saved.",
  upload: "Upload receipts",
  uploadLabel: "Choose receipt files",
  uploaded: (name: string) => `${name} uploaded`,
  fileRemoved: (name: string) => `${name} removed`,
  filesMax: (max: number) => `At most ${max} receipts with one save.`,
  filesKept: "Kept with the entry",
  filesKeptHint:
    "A receipt of a saved entry stays until its retention period is over.",
  filesNew: "Added now",

  eInvoice: {
    read: "Read e-invoice",
    readLabel: "Choose an electronic invoice",
    readHint:
      "An XRechnung (XML) or a ZUGFeRD / Factur-X PDF. The file is kept as the receipt and the form is filled in with what the invoice states.",
    done: "The e-invoice was read",
    doneHint: "Check the fields, choose a category and save.",
    notKept:
      "The archive is not set up on the server: the file was read and not kept.",
    statesTitle: "What the invoice states",
    supplier: "Supplier",
    address: "Address",
    vatId: "VAT ID",
    taxNumber: "Tax number",
    iban: "IBAN",
    bic: "BIC",
    dueDate: "Due on",
    paymentReference: "Payment reference",
    currency: "Currency",
    net: "Net",
    vat: "VAT",
    gross: "Total",
    checkTitle: "Please check",
    uncertain: {
      lines: "The lines were made from the totals of the invoice.",
      taxTreatment: "The tax treatment was read from the invoice.",
    },
    uncertainOther: (path: string) => `Read with doubt: ${path}`,
    missingTitle: "The invoice does not state",
    missing: {
      "party.name": "the name of the supplier",
      invoiceNumber: "the invoice number",
      invoiceDate: "the invoice date",
      lines: "the lines",
      "totals.gross": "the total amount",
      "party.vatId": "the VAT ID of the supplier",
    },
    duplicateTitle: "This invoice is entered already",
    duplicateText:
      "An entry has this supplier and this invoice number. It is not saved a second time.",
    duplicateOpen: "Open the entry",
  },

  create: { expense: "Save expense", income: "Save income" },
  created: { expense: "Expense saved", income: "Income saved" },
  saved: "Entry saved",
  voidNoEdit: "A void entry cannot be changed.",

  // --- The page of one entry ---------------------------------------------------
  factsTitle: "Entry",
  party: "Supplier or payer",
  openContact: "Open the contact",
  createdAt: "Entered",
  updatedAt: "Last changed",
  linesCaption: "Lines of the entry",
  edit: "Edit",
  notFoundTitle: "This entry does not exist",
  notFoundText: "The list has every expense and income.",

  inputVatTitle: "Input VAT",
  /** `inputVat.basis` in words, with the amount and the day the API answered. */
  inputVat: {
    receipt: (amount: string, day: string | null): string =>
      day
        ? `${amount} counts with the receipt, on ${day}.`
        : `${amount} counts with the receipt.`,
    payment: (amount: string, day: string | null) =>
      day
        ? `${amount} counts as the entry is paid: the supplier is taxed on payments. Counted on ${day}.`
        : `${amount} counts in the measure the entry is paid: the supplier is taxed on payments.`,
    self_assessed: (amount: string, day: string | null) =>
      day
        ? `${amount} is the VAT you owe and deduct yourself, on ${day}.`
        : `${amount} is the VAT you owe and deduct yourself.`,
    import: (amount: string, day: string | null) =>
      day
        ? `${amount} of import VAT counts on ${day}.`
        : `${amount} of import VAT counts.`,
    no_valid_invoice: (_amount: string, _day: string | null) =>
      "No input VAT counts: there is no valid invoice.",
    none: (_amount: string, _day: string | null) =>
      "This entry carries no input VAT.",
  },

  paymentsTitle: "Payments",
  paymentsCaption: "Payments of the entry",
  paidAmount: "Paid",
  outstanding: "Open",
  noPayments: "No payment recorded.",
  recordPayment: "Record payment",
  recordTitle: "Record a payment",
  recordDescription: {
    expense:
      "Money paid for this expense; a part payment is fine. The expense counts on the day of the payment. A minus is money that came back.",
    income:
      "Money received for this income; a part payment is fine. It counts on the day of the payment. A minus is money that went back.",
  },
  recordAmount: "Amount",
  recordAmountInvalid: "Enter an amount that is not 0, for example 19.90.",
  recordDate: "Day",
  recordMethod: "Method",
  recordReference: "Reference",
  recorded: "Payment recorded",
  voidPayment: "Void",
  voidPaymentLabel: (amount: string, day: string) =>
    `Void the payment of ${amount} from ${day}`,
  voidPaymentTitle: (amount: string, day: string) =>
    `Void the payment of ${amount} from ${day}?`,
  voidPaymentDescription:
    "The payment stays on record with the reason and no longer counts.",
  voidPaymentConfirm: "Void the payment",
  paymentVoided: "Payment voided",
  voidedBecause: (reason: string) => `Reason: ${reason}`,

  voidEntry: "Void entry",
  voidTitle: "Void this entry?",
  voidDescription:
    "The entry stays on record with the reason and no longer counts. It cannot be changed afterwards.",
  voidConfirm: "Void the entry",
  voided: "Entry voided",
  voidSince: (moment: string) => `Void since ${moment}`,
};

const de: typeof en = {
  title: "Ausgaben & Einnahmen",
  description:
    "Lieferantenrechnungen, Miete, Gebühren, Zinsen: alles, was kein Verkauf über eigene Rechnungen ist. Verkäufe des Webshops und Rechnungen aus diesem Bereich werden hier nie erfasst.",
  caption: "Ausgaben und sonstige Einnahmen",
  pageNoun: (total) => (total === 1 ? "Buchung" : "Buchungen"),
  newExpense: "Neue Ausgabe",
  newIncome: "Neue Einnahme",
  backToList: "Ausgaben & Einnahmen",

  searchLabel: "Ausgaben und Einnahmen suchen",
  searchPlaceholder: "Lieferant, Nummer, Bezeichnung",
  filterType: "Art",
  filterCategory: "Kategorie",
  filterState: "Status",
  filterFrom: "Von",
  filterTo: "Bis",
  filterContact: "Kontakt",
  removeContactFilter: "Buchungen aller Kontakte anzeigen",
  voidHint:
    "Stornierte Buchungen stehen nur mit dem Status Storniert in der Liste.",

  columnDate: "Datum",
  columnParty: "Lieferant oder Zahler",
  columnNumber: "Nummer",
  columnCategory: "Kategorie",
  columnType: "Art",
  columnState: "Status",
  columnGross: "Betrag",
  columnOutstanding: "Offen",

  emptyTitle: "Noch keine Buchung",
  emptyText:
    "Erfassen Sie eine Lieferantenrechnung mit ihrem Beleg, oder lesen Sie eine elektronische Rechnung in das Formular ein.",
  emptyFilteredTitle: "Keine Buchung passt",
  emptyFilteredText:
    "Bitte die Suche oder die Filter ändern. Gesucht wird in Lieferant, Nummer, Bezeichnung und USt-IdNr.",
  createFirst: "Erste Ausgabe erfassen",

  newTitle: { expense: "Neue Ausgabe", income: "Neue Einnahme" },
  editTitle: { expense: "Ausgabe ändern", income: "Einnahme ändern" },
  formDescription: {
    expense:
      "Zuerst der Beleg, dann was darauf steht. Alle Beträge rechnet die API beim Speichern aus.",
    income:
      "Geld, das eingegangen ist und kein Verkauf ist: Zinsen, eine Erstattung, ein Zuschuss. Es trägt keine Umsatzsteuer; ein Verkauf mit Umsatzsteuer braucht eine Rechnung.",
  },

  partyTitle: { expense: "Lieferant", income: "Zahler" },
  partyPlaceholder: "Kontakte durchsuchen oder einen Namen eingeben",
  partyListLabel: "Lieferanten unter den Kontakten",
  partyEmpty:
    "Kein Lieferant unter den Kontakten passt. Der eingegebene Name wird verwendet.",
  partyHint: {
    expense:
      "Einen Lieferanten aus den Kontakten wählen oder den Namen so eingeben, wie er auf dem Beleg steht.",
    income: "Wer gezahlt hat, so wie es auf dem Beleg steht.",
  },
  partyLinked: (name) => `Kontakt: ${name}`,
  partyUnlink: "Nur den eingegebenen Namen verwenden",
  newSupplier: "Neuer Lieferant (öffnet in neuem Tab)",
  partyCountry: "Land",
  partyCountryHint: "Zwei Buchstaben. Leer: das Land des Kontakts, sonst DE.",
  partyVatId: "USt-IdNr.",

  receiptTitle: "Beleg",
  date: "Belegdatum",
  number: "Rechnungsnummer",
  numberHint:
    "Des Lieferanten. Derselbe Lieferant mit derselben Nummer wird nicht zweimal erfasst.",
  descriptionLabel: "Bezeichnung",
  category: "Kategorie",
  categoryChoose: "Kategorie wählen",
  noCategories:
    "Es gibt keine aktive Kategorie dieser Art. Kategorien stehen in den Einstellungen dieses Bereichs.",
  taxTreatment: "Steuerliche Behandlung",
  taxTreatmentHint: {
    domestic: "Die Rechnung weist deutsche Umsatzsteuer aus.",
    eu_acquisition:
      "Ohne Umsatzsteuer berechnet von einem Lieferanten in einem anderen EU-Land. Die Umsatzsteuer, die Sie schulden und abziehen, wird auf den Nettobetrag gerechnet, zum unten gewählten deutschen Satz.",
    reverse_charge:
      "Eine Leistung aus dem Ausland, ohne Umsatzsteuer berechnet. Die Umsatzsteuer, die Sie schulden und abziehen, wird auf den Nettobetrag gerechnet, zum unten gewählten deutschen Satz.",
    import:
      "Von einem Lieferanten außerhalb der EU, ohne Umsatzsteuer in den Zeilen. Die an den Zoll gezahlte Einfuhrumsatzsteuer wird unten eingetragen.",
    none: "Keine Umsatzsteuer.",
  },

  amountsTitle: "Beträge",
  amountsHint: "Eine Zeile je Steuersatz, so wie der Beleg sie aufsummiert.",
  amountsIncludeVat: "Die Beträge enthalten Umsatzsteuer",
  amountsIncludeVatHint:
    "Aus: Die Beträge sind netto, und die Umsatzsteuer kommt dazu.",
  lineLegend: (line) => `Zeile ${line}`,
  lineRate: "Steuersatz",
  lineAmount: "Betrag",
  lineAmountGross: "Betrag mit Umsatzsteuer",
  lineAmountNet: "Nettobetrag",
  lineVat: "Umsatzsteuer laut Beleg",
  lineVatHint:
    "Nur wenn der Beleg durch Rundung eine andere Umsatzsteuer ausweist, als der Satz ergibt. Wird geleert, wenn sich Betrag oder Satz der Zeile ändern.",
  addLine: "Steuersatz hinzufügen",
  removeLine: (line) => `Zeile ${line} entfernen`,
  creditHint: "Eine Gutschrift des Lieferanten hat in jeder Zeile ein Minus.",
  importVat: "An den Zoll gezahlte Einfuhrumsatzsteuer",

  inputVatFormTitle: "Wann die Vorsteuer zählt",
  inputVatFormHint:
    "Sie zählt, sobald die Ware und eine ordnungsgemäße Rechnung da sind, am späteren der beiden Tage.",
  goodsReceivedOn: "Ware erhalten am",
  invoiceReceivedOn: "Rechnung erhalten am",
  validInvoice: "Eine ordnungsgemäße Rechnung liegt vor",
  validInvoiceHint: "Ohne ordnungsgemäße Rechnung zählt keine Vorsteuer.",
  supplierCashAccounting: "Lieferant versteuert nach vereinnahmten Entgelten",
  supplierCashAccountingHint:
    "Die Vorsteuer zählt dann in dem Maß, in dem die Rechnung bezahlt ist.",
  notes: "Notizen",
  notesHint: "Intern.",

  paidTitle: "Zahlung",
  paidOn: "Bezahlt am",
  paidOnHint:
    "Leer: noch nicht bezahlt. Mit einem Tag ist der ganze Betrag an diesem Tag geflossen.",
  paidMethod: "Zahlungsart",
  paidReference: "Referenz",
  paidLater:
    "Zahlungen einer gespeicherten Buchung werden auf ihrer Seite erfasst.",

  filesTitle: "Belege",
  filesHint:
    "PDF, JPEG, PNG, WebP oder XML. Eine Datei wird sofort gespeichert und gehört zur Buchung, sobald diese gespeichert ist.",
  upload: "Belege hochladen",
  uploadLabel: "Belegdateien wählen",
  uploaded: (name) => `${name} hochgeladen`,
  fileRemoved: (name) => `${name} entfernt`,
  filesMax: (max) => `Höchstens ${max} Belege mit einem Speichern.`,
  filesKept: "Bei der Buchung aufbewahrt",
  filesKeptHint:
    "Ein Beleg einer gespeicherten Buchung bleibt, bis seine Aufbewahrungsfrist abgelaufen ist.",
  filesNew: "Jetzt hinzugefügt",

  eInvoice: {
    read: "E-Rechnung einlesen",
    readLabel: "Elektronische Rechnung wählen",
    readHint:
      "Eine XRechnung (XML) oder ein ZUGFeRD-/Factur-X-PDF. Die Datei wird als Beleg aufbewahrt, und das Formular wird mit den Angaben der Rechnung ausgefüllt.",
    done: "Die E-Rechnung wurde eingelesen",
    doneHint: "Bitte die Felder prüfen, eine Kategorie wählen und speichern.",
    notKept:
      "Das Archiv ist auf dem Server nicht eingerichtet: Die Datei wurde gelesen und nicht aufbewahrt.",
    statesTitle: "Was in der Rechnung steht",
    supplier: "Lieferant",
    address: "Anschrift",
    vatId: "USt-IdNr.",
    taxNumber: "Steuernummer",
    iban: "IBAN",
    bic: "BIC",
    dueDate: "Fällig am",
    paymentReference: "Verwendungszweck",
    currency: "Währung",
    net: "Netto",
    vat: "Umsatzsteuer",
    gross: "Gesamt",
    checkTitle: "Bitte prüfen",
    uncertain: {
      lines: "Die Zeilen wurden aus den Summen der Rechnung gebildet.",
      taxTreatment:
        "Die steuerliche Behandlung wurde aus der Rechnung gelesen.",
    },
    uncertainOther: (path) => `Mit Zweifel gelesen: ${path}`,
    missingTitle: "In der Rechnung fehlt",
    missing: {
      "party.name": "der Name des Lieferanten",
      invoiceNumber: "die Rechnungsnummer",
      invoiceDate: "das Rechnungsdatum",
      lines: "die Positionen",
      "totals.gross": "der Gesamtbetrag",
      "party.vatId": "die USt-IdNr. des Lieferanten",
    },
    duplicateTitle: "Diese Rechnung ist schon erfasst",
    duplicateText:
      "Eine Buchung hat diesen Lieferanten und diese Rechnungsnummer. Sie wird kein zweites Mal gespeichert.",
    duplicateOpen: "Buchung öffnen",
  },

  create: { expense: "Ausgabe speichern", income: "Einnahme speichern" },
  created: { expense: "Ausgabe gespeichert", income: "Einnahme gespeichert" },
  saved: "Buchung gespeichert",
  voidNoEdit: "Eine stornierte Buchung kann nicht geändert werden.",

  factsTitle: "Buchung",
  party: "Lieferant oder Zahler",
  openContact: "Kontakt öffnen",
  createdAt: "Erfasst",
  updatedAt: "Zuletzt geändert",
  linesCaption: "Zeilen der Buchung",
  edit: "Bearbeiten",
  notFoundTitle: "Diese Buchung gibt es nicht",
  notFoundText: "Die Liste zeigt alle Ausgaben und Einnahmen.",

  inputVatTitle: "Vorsteuer",
  inputVat: {
    receipt: (amount, day) =>
      day
        ? `${amount} zählen mit dem Beleg, am ${day}.`
        : `${amount} zählen mit dem Beleg.`,
    payment: (amount, day) =>
      day
        ? `${amount} zählen mit der Zahlung der Buchung: Der Lieferant versteuert nach vereinnahmten Entgelten. Gezählt am ${day}.`
        : `${amount} zählen in dem Maß, in dem die Buchung bezahlt ist: Der Lieferant versteuert nach vereinnahmten Entgelten.`,
    self_assessed: (amount, day) =>
      day
        ? `${amount} sind die Umsatzsteuer, die Sie selbst schulden und abziehen, am ${day}.`
        : `${amount} sind die Umsatzsteuer, die Sie selbst schulden und abziehen.`,
    import: (amount, day) =>
      day
        ? `${amount} Einfuhrumsatzsteuer zählen am ${day}.`
        : `${amount} Einfuhrumsatzsteuer zählen.`,
    no_valid_invoice: () =>
      "Es zählt keine Vorsteuer: Es liegt keine ordnungsgemäße Rechnung vor.",
    none: () => "Diese Buchung trägt keine Vorsteuer.",
  },

  paymentsTitle: "Zahlungen",
  paymentsCaption: "Zahlungen der Buchung",
  paidAmount: "Bezahlt",
  outstanding: "Offen",
  noPayments: "Keine Zahlung erfasst.",
  recordPayment: "Zahlung erfassen",
  recordTitle: "Zahlung erfassen",
  recordDescription: {
    expense:
      "Geld, das für diese Ausgabe gezahlt wurde; auch eine Teilzahlung. Die Ausgabe zählt am Tag der Zahlung. Ein Minus ist Geld, das zurückkam.",
    income:
      "Geld, das für diese Einnahme eingegangen ist; auch eine Teilzahlung. Sie zählt am Tag der Zahlung. Ein Minus ist Geld, das zurückging.",
  },
  recordAmount: "Betrag",
  recordAmountInvalid:
    "Bitte einen Betrag eingeben, der nicht 0 ist, zum Beispiel 19,90.",
  recordDate: "Tag",
  recordMethod: "Zahlungsart",
  recordReference: "Referenz",
  recorded: "Zahlung erfasst",
  voidPayment: "Stornieren",
  voidPaymentLabel: (amount, day) =>
    `Zahlung über ${amount} vom ${day} stornieren`,
  voidPaymentTitle: (amount, day) =>
    `Zahlung über ${amount} vom ${day} stornieren?`,
  voidPaymentDescription:
    "Die Zahlung bleibt mit dem Grund festgehalten und zählt nicht mehr.",
  voidPaymentConfirm: "Zahlung stornieren",
  paymentVoided: "Zahlung storniert",
  voidedBecause: (reason) => `Grund: ${reason}`,

  voidEntry: "Buchung stornieren",
  voidTitle: "Diese Buchung stornieren?",
  voidDescription:
    "Die Buchung bleibt mit dem Grund festgehalten und zählt nicht mehr. Sie kann danach nicht mehr geändert werden.",
  voidConfirm: "Buchung stornieren",
  voided: "Buchung storniert",
  voidSince: (moment) => `Storniert seit ${moment}`,
};

export const entriesText = { en, de };
