// The words of the contacts of Billing & Accounting (billing.md, section
// 3), in English and German. `de` has the type of `en`: a text that is
// missing in one language does not compile.

const en = {
  title: "Contacts",
  description:
    "Customers and suppliers of billing. The customers of the webshop are not copied here: the invoice form finds both.",
  caption: "Contacts of billing",
  /** What the pager counts: "3 contacts". English adds its own plural. */
  pageNoun: (_total: number) => "contact",
  newContact: "New contact",
  backToList: "Contacts",

  searchLabel: "Search contacts",
  searchPlaceholder: "Name, email, town, VAT ID",
  filterRole: "Role",
  filterType: "Customer type",
  filterArchived: "Shown",
  archivedOnly: "Archived",

  columnName: "Name",
  columnType: "Type",
  columnRoles: "Role",
  columnPlace: "Town",
  columnVatId: "VAT ID",
  columnEmail: "Email",

  emptyTitle: "No contact yet",
  emptyText:
    "A contact is a customer or a supplier that documents and expenses are written for.",
  emptyArchivedTitle: "No archived contact",
  emptyArchivedText: "An archived contact stays here and can be brought back.",
  emptyFilteredTitle: "No contact matches",
  emptyFilteredText:
    "Change the search or the filters. The search looks at name, contact person, email, town, postcode and VAT ID.",
  createFirst: "Create the first contact",

  // --- The page of one contact ----------------------------------------------
  newTitle: "New contact",
  newDescription:
    "A customer, a supplier or both. The details are copied onto a document when it is written and stay there once it is issued.",
  formTitle: "Contact",
  formDescription:
    "Changes apply to documents written from now on. Issued documents keep the name and address they were issued with.",
  notFoundTitle: "This contact does not exist",
  notFoundText: "The list has every contact.",

  roles: "Roles",
  rolesHint: "A contact is a customer, a supplier or both.",
  roleRequired: "Choose at least one role.",
  customerType: "Customer type",
  customerTypeHint: {
    b2b: "Documents are priced without VAT; the VAT is added.",
    b2c: "Documents are priced with VAT.",
  },
  name: "Name",
  nameHint: "The company, or the person.",
  contactPerson: "Contact person",
  addressTitle: "Address",
  street: "Street and house number",
  additionalLine: "Additional line",
  postalCode: "Postcode",
  city: "Town",
  country: "Country",
  email: "Email",
  phone: "Phone",
  taxTitle: "Tax and payment",
  vatId: "VAT ID",
  vatIdHint:
    "Stored without spaces, in capitals. A changed VAT ID loses its confirmation.",
  taxNumber: "Tax number",
  buyerReference: "Buyer reference (Leitweg-ID)",
  buyerReferenceHint: "Of a public body; an XRechnung needs it.",
  paymentTermDays: "Payment term",
  paymentTermUnit: "days",
  paymentTermHint: "Empty: the term of the settings.",
  language: "Language of the documents",
  cashAccounting: "Supplier taxed on payments",
  cashAccountingHint:
    "The input VAT of this supplier's invoices then counts as they are paid.",
  notes: "Notes",
  notesHint: "Internal, never printed.",

  create: "Create contact",
  created: (name: string) => `${name} created`,
  saved: "Contact saved",

  // --- Facts ----------------------------------------------------------------
  factsTitle: "About this contact",
  createdAt: "Created",
  updatedAt: "Last changed",
  webshopCustomer: "Webshop account",
  openCustomer: "Open the customer",
  archivedSince: (day: string) => `Archived since ${day}`,
  archivedNote:
    "An archived contact is in no lookup. Its documents and entries stay as they are.",
  documentsOf: "Documents of this contact",
  entriesOf: "Expenses and income of this contact",

  archive: "Archive",
  archiveTitle: (name: string) => `Archive ${name}?`,
  archiveDescription:
    "The contact leaves the list and the lookups. Nothing is deleted: its documents and entries stay, and issued documents keep the name and address they were issued with.",
  archiveConfirm: "Archive the contact",
  archived: (name: string) => `${name} archived`,
  restore: "Restore",
  restoreTitle: (name: string) => `Bring ${name} back?`,
  restoreDescription: "The contact is in the list and the lookups again.",
  restoreConfirm: "Restore the contact",
  restored: (name: string) => `${name} restored`,

  // --- The VAT ID check -------------------------------------------------------
  vat: {
    title: "VAT ID check",
    description:
      "Asks the service of the EU (VIES) and keeps the answer with the contact. A tax-free delivery within the EU needs a confirmed VAT ID.",
    none: "This contact has no VAT ID.",
    notChecked: "Not checked yet.",
    saveFirst: "Save the changed VAT ID first.",
    enterFirst: "Enter a VAT ID and save the contact first.",
    check: "Check VAT ID",
    checkAgain: "Check again",
    status: {
      valid: "Valid",
      invalid: "Not valid",
      unavailable: "No answer",
    },
    source: {
      vies: "Service of the EU (VIES)",
      manual: "Confirmed by hand",
      format: "Form of the number",
    },
    checkedNumber: "Checked number",
    result: "Result",
    checkedAt: "Checked on",
    sourceLabel: "Source",
    requestId: "Consultation number",
    requestIdHint: "The proof that the question was asked on that day.",
    answeredName: "Name the EU answered",
    answeredAddress: "Address the EU answered",
    note: "Note",
    resultValid: "The VAT ID is valid",
    resultInvalid: "The VAT ID is not valid",
    resultInvalidFormat:
      "The number does not have the form of a VAT ID, so the EU was not asked.",
    resultUnavailable: "The service of the EU gave no answer",
    resultUnavailableHint:
      "Try again later, or record a confirmation obtained another way.",
    manual: "Confirm by hand",
    manualTitle: "Record a confirmation of the VAT ID",
    manualDescription:
      "For when the service of the EU gives no answer and the number was confirmed another way. The note says how.",
    manualNote: "How the number was confirmed",
    manualNoteHint:
      "For example: confirmation of the tax office by phone on 17 December, reference 4711.",
    manualConfirm: "Record the confirmation",
    manualSaved: "Confirmation recorded",
  },
};

const de: typeof en = {
  title: "Kontakte",
  description:
    "Kunden und Lieferanten der Rechnungen. Die Kunden des Webshops werden nicht hierher kopiert: Das Rechnungsformular findet beide.",
  caption: "Kontakte der Rechnungen",
  pageNoun: (total) => (total === 1 ? "Kontakt" : "Kontakte"),
  newContact: "Neuer Kontakt",
  backToList: "Kontakte",

  searchLabel: "Kontakte suchen",
  searchPlaceholder: "Name, E-Mail, Ort, USt-IdNr.",
  filterRole: "Rolle",
  filterType: "Kundenart",
  filterArchived: "Anzeige",
  archivedOnly: "Archiviert",

  columnName: "Name",
  columnType: "Art",
  columnRoles: "Rolle",
  columnPlace: "Ort",
  columnVatId: "USt-IdNr.",
  columnEmail: "E-Mail",

  emptyTitle: "Noch kein Kontakt",
  emptyText:
    "Ein Kontakt ist ein Kunde oder ein Lieferant, für den Dokumente und Ausgaben geschrieben werden.",
  emptyArchivedTitle: "Kein archivierter Kontakt",
  emptyArchivedText:
    "Ein archivierter Kontakt bleibt hier und kann zurückgeholt werden.",
  emptyFilteredTitle: "Kein Kontakt passt",
  emptyFilteredText:
    "Bitte die Suche oder die Filter ändern. Gesucht wird in Name, Ansprechpartner, E-Mail, Ort, Postleitzahl und USt-IdNr.",
  createFirst: "Ersten Kontakt anlegen",

  newTitle: "Neuer Kontakt",
  newDescription:
    "Ein Kunde, ein Lieferant oder beides. Die Angaben werden beim Schreiben auf ein Dokument kopiert und bleiben dort, sobald es ausgestellt ist.",
  formTitle: "Kontakt",
  formDescription:
    "Änderungen gelten für Dokumente, die ab jetzt geschrieben werden. Ausgestellte Dokumente behalten Name und Anschrift, mit denen sie ausgestellt wurden.",
  notFoundTitle: "Diesen Kontakt gibt es nicht",
  notFoundText: "Die Liste zeigt alle Kontakte.",

  roles: "Rollen",
  rolesHint: "Ein Kontakt ist Kunde, Lieferant oder beides.",
  roleRequired: "Bitte mindestens eine Rolle wählen.",
  customerType: "Kundenart",
  customerTypeHint: {
    b2b: "Dokumente werden ohne Umsatzsteuer berechnet; die Umsatzsteuer kommt dazu.",
    b2c: "Dokumente werden mit Umsatzsteuer berechnet.",
  },
  name: "Name",
  nameHint: "Die Firma oder die Person.",
  contactPerson: "Ansprechpartner",
  addressTitle: "Anschrift",
  street: "Straße und Hausnummer",
  additionalLine: "Adresszusatz",
  postalCode: "Postleitzahl",
  city: "Ort",
  country: "Land",
  email: "E-Mail",
  phone: "Telefon",
  taxTitle: "Steuer und Zahlung",
  vatId: "USt-IdNr.",
  vatIdHint:
    "Wird ohne Leerzeichen und in Großbuchstaben gespeichert. Eine geänderte USt-IdNr. verliert ihre Bestätigung.",
  taxNumber: "Steuernummer",
  buyerReference: "Käuferreferenz (Leitweg-ID)",
  buyerReferenceHint: "Einer öffentlichen Stelle; eine XRechnung braucht sie.",
  paymentTermDays: "Zahlungsziel",
  paymentTermUnit: "Tage",
  paymentTermHint: "Leer: das Zahlungsziel der Einstellungen.",
  language: "Sprache der Dokumente",
  cashAccounting: "Lieferant versteuert nach vereinnahmten Entgelten",
  cashAccountingHint:
    "Die Vorsteuer aus den Rechnungen dieses Lieferanten zählt dann mit deren Zahlung.",
  notes: "Notizen",
  notesHint: "Intern, wird nie gedruckt.",

  create: "Kontakt anlegen",
  created: (name) => `${name} angelegt`,
  saved: "Kontakt gespeichert",

  factsTitle: "Über diesen Kontakt",
  createdAt: "Angelegt",
  updatedAt: "Zuletzt geändert",
  webshopCustomer: "Konto im Webshop",
  openCustomer: "Kunden öffnen",
  archivedSince: (day) => `Archiviert seit ${day}`,
  archivedNote:
    "Ein archivierter Kontakt steht in keiner Suche. Seine Dokumente und Buchungen bleiben, wie sie sind.",
  documentsOf: "Dokumente dieses Kontakts",
  entriesOf: "Ausgaben und Einnahmen dieses Kontakts",

  archive: "Archivieren",
  archiveTitle: (name) => `${name} archivieren?`,
  archiveDescription:
    "Der Kontakt verschwindet aus der Liste und aus den Suchen. Es wird nichts gelöscht: Seine Dokumente und Buchungen bleiben, und ausgestellte Dokumente behalten Name und Anschrift, mit denen sie ausgestellt wurden.",
  archiveConfirm: "Kontakt archivieren",
  archived: (name) => `${name} archiviert`,
  restore: "Zurückholen",
  restoreTitle: (name) => `${name} zurückholen?`,
  restoreDescription:
    "Der Kontakt steht wieder in der Liste und in den Suchen.",
  restoreConfirm: "Kontakt zurückholen",
  restored: (name) => `${name} zurückgeholt`,

  vat: {
    title: "Prüfung der USt-IdNr.",
    description:
      "Fragt den Dienst der EU (VIES) und hält die Antwort am Kontakt fest. Eine steuerfreie innergemeinschaftliche Lieferung braucht eine bestätigte USt-IdNr.",
    none: "Dieser Kontakt hat keine USt-IdNr.",
    notChecked: "Noch nicht geprüft.",
    saveFirst: "Bitte zuerst die geänderte USt-IdNr. speichern.",
    enterFirst:
      "Bitte zuerst eine USt-IdNr. eintragen und den Kontakt speichern.",
    check: "USt-IdNr. prüfen",
    checkAgain: "Erneut prüfen",
    status: {
      valid: "Gültig",
      invalid: "Nicht gültig",
      unavailable: "Keine Antwort",
    },
    source: {
      vies: "Dienst der EU (VIES)",
      manual: "Von Hand bestätigt",
      format: "Form der Nummer",
    },
    checkedNumber: "Geprüfte Nummer",
    result: "Ergebnis",
    checkedAt: "Geprüft am",
    sourceLabel: "Quelle",
    requestId: "Konsultationsnummer",
    requestIdHint: "Der Nachweis, dass an diesem Tag angefragt wurde.",
    answeredName: "Name laut EU",
    answeredAddress: "Anschrift laut EU",
    note: "Notiz",
    resultValid: "Die USt-IdNr. ist gültig",
    resultInvalid: "Die USt-IdNr. ist nicht gültig",
    resultInvalidFormat:
      "Die Nummer hat nicht die Form einer USt-IdNr., deshalb wurde die EU nicht gefragt.",
    resultUnavailable: "Der Dienst der EU hat nicht geantwortet",
    resultUnavailableHint:
      "Bitte später erneut versuchen oder eine anders erhaltene Bestätigung festhalten.",
    manual: "Von Hand bestätigen",
    manualTitle: "Bestätigung der USt-IdNr. festhalten",
    manualDescription:
      "Für den Fall, dass der Dienst der EU nicht antwortet und die Nummer auf anderem Weg bestätigt wurde. Die Notiz sagt, wie.",
    manualNote: "Wie die Nummer bestätigt wurde",
    manualNoteHint:
      "Zum Beispiel: telefonische Bestätigung des Finanzamts am 17. Dezember, Zeichen 4711.",
    manualConfirm: "Bestätigung festhalten",
    manualSaved: "Bestätigung festgehalten",
  },
};

export const contactsText = { en, de };
