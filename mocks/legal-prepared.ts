// The prepared legal texts of the mock API (6, since 2026-12-31).
//
// In the API these are files written for the shop, seven pages in German
// and English, that the panel publishes with one button. The panel keeps
// none of them, and neither does this mock: every text below is a
// placeholder of the demo, short and marked as one. `shipping` and `refund`
// have no prepared text.

import type { LegalType } from "../src/lib/api/types/index.ts";

export interface PreparedLegalFile {
  type: LegalType;
  title: { de: string; en: string };
  /** The summary of changes the new version carries. */
  note: string;
  content: { de: string; en: string };
}

const placeholder = (
  de: string,
  en: string,
  about: { de: string; en: string },
): PreparedLegalFile["content"] => ({
  de: `# ${de}\n\n_Platzhalter der Demo: Der echte Text liegt als Datei auf dem Server der API._\n\n## 1. Worum es geht\n\n${about.de}\n\n## 2. Kontakt\n\n- Radhe Foods\n- E-Mail: hello@radhefoods.example\n`,
  en: `# ${en}\n\n_Placeholder of the demo: the real text is a file on the server of the API._\n\n## 1. What this is about\n\n${about.en}\n\n## 2. Contact\n\n- Radhe Foods\n- Email: hello@radhefoods.example\n`,
});

const page = (
  type: LegalType,
  de: string,
  en: string,
  note: string,
  about: { de: string; en: string },
): PreparedLegalFile => ({
  type,
  title: { de, en },
  note,
  content: placeholder(de, en, about),
});

/** The seven pages, in the order they are published. */
export const PREPARED_LEGAL_FILES: readonly PreparedLegalFile[] = [
  page(
    "imprint",
    "Impressum",
    "Legal Notice",
    "Legal notice of the shop: who runs it, how to reach it, and the statements the law asks for. German and English.",
    {
      de: "Wer den Shop betreibt und wie er zu erreichen ist.",
      en: "Who runs the shop and how to reach it.",
    },
  ),
  page(
    "withdrawal",
    "Widerrufsbelehrung",
    "Right of Withdrawal",
    "First version. The instruction on withdrawal with the model withdrawal form. German and English.",
    {
      de: "Wie ein Kunde einen Vertrag widerruft, und in welcher Frist.",
      en: "How a customer withdraws from a contract, and within which period.",
    },
  ),
  page(
    "guarantee",
    "Gesetzliche Gewährleistung (Mängelhaftung)",
    "Statutory liability for defects (legal guarantee)",
    "First version. The customer's statutory rights when goods are defective; the shop gives no guarantee of its own. German and English.",
    {
      de: "Welche gesetzlichen Rechte ein Kunde bei mangelhafter Ware hat.",
      en: "Which statutory rights a customer has when goods are defective.",
    },
  ),
  page(
    "privacy",
    "Datenschutzerklärung",
    "Privacy Policy",
    "Replaces the template of version 1: what data the shop handles, why, for how long, and the rights of customers. German and English.",
    {
      de: "Welche Daten der Shop verarbeitet, wozu und wie lange.",
      en: "Which data the shop handles, what for and for how long.",
    },
  ),
  page(
    "terms",
    "Allgemeine Geschäftsbedingungen (AGB)",
    "Terms and Conditions",
    "Replaces the template: order, prices, payment, delivery, withdrawal and liability as the shop works today. German and English.",
    {
      de: "Was für jede Bestellung im Shop gilt.",
      en: "What applies to every order placed in the shop.",
    },
  ),
  page(
    "accessibility",
    "Erklärung zur Barrierefreiheit",
    "Accessibility Statement",
    "The statement after the audit of the shop: what works, the known limits, and how to report a barrier. German and English.",
    {
      de: "Wie barrierefrei der Shop ist und wo es noch Grenzen gibt.",
      en: "How accessible the shop is, and where its limits are.",
    },
  ),
  page(
    "cookies",
    "Cookie-Richtlinie",
    "Cookie Policy",
    "First version as a legal page of the panel: what the shop stores in the browser and why, and how to change the choice. German and English.",
    {
      de: "Was der Shop im Browser speichert und wozu.",
      en: "What the shop stores in the browser, and why.",
    },
  ),
];
