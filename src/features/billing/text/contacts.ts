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
  filterArchived: "Shown",
  archivedOnly: "Archived",

  columnName: "Name",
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
  name: "Name",
  nameHint: "The person, or the company of a supplier.",
  contactPerson: "Contact person",
  addressTitle: "Address",
  street: "Street and house number",
  additionalLine: "Additional line",
  postalCode: "Postcode",
  city: "Town",
  country: "Country",
  email: "Email",
  phone: "Phone",
  taxTitle: "Tax details of the supplier",
  vatId: "VAT ID",
  vatIdHint:
    "Of the supplier. Stored without spaces, in capitals. Only its form is checked, not whether the number exists.",
  taxNumber: "Tax number",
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
  filterArchived: "Anzeige",
  archivedOnly: "Archiviert",

  columnName: "Name",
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
  name: "Name",
  nameHint: "Die Person oder die Firma eines Lieferanten.",
  contactPerson: "Ansprechpartner",
  addressTitle: "Anschrift",
  street: "Straße und Hausnummer",
  additionalLine: "Adresszusatz",
  postalCode: "Postleitzahl",
  city: "Ort",
  country: "Land",
  email: "E-Mail",
  phone: "Telefon",
  taxTitle: "Steuerangaben des Lieferanten",
  vatId: "USt-IdNr.",
  vatIdHint:
    "Des Lieferanten. Wird ohne Leerzeichen und in Großbuchstaben gespeichert. Geprüft wird nur die Form, nicht, ob es die Nummer gibt.",
  taxNumber: "Steuernummer",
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
};

export const contactsText = { en, de };
