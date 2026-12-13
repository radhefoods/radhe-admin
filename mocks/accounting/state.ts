// Section 38: what the mock keeps for Tax & Accounting, in five parts that
// each belong to one file, and the months that are closed, which all of
// them ask about (`assertOpen` in core.ts).

import type { Db } from "../db.ts";
import { seedClosing, type ClosingState } from "./closing.ts";
import { seedDocuments, type DocumentsState } from "./documents.ts";
import { seedFigures, type FiguresState } from "./figures.ts";
import { seedMoney, type MoneyState } from "./money.ts";
import { seedSetup, type SetupState } from "./setup.ts";

export interface AccountingState {
  /** `YYYY-MM` of every closed month; kept by the closing routes (closing.ts). */
  closedMonths: string[];
  /** Access, history, settings, options, categories (setup.ts). */
  setup: SetupState;
  /** The documents and their files (documents.ts). */
  documents: DocumentsState;
  /** Sales of the shop, accounts, movements, campaigns, inventories (money.ts). */
  money: MoneyState;
  /** The entries of the books and every figure worked out from them (figures.ts). */
  figures: FiguresState;
  /** Gewerbesteuer, tax obligations, the months and their closing, reports (closing.ts). */
  closing: ClosingState;
}

/**
 * Fills the demo data, one part after the other: a later part may read the
 * earlier ones through `db.accounting` (documents name categories,
 * movements pay documents, figures and the closing read all of them).
 */
export function seedAccounting(db: Db, now: number): void {
  const state = { closedMonths: [] } as unknown as AccountingState;
  db.accounting = state;
  state.setup = seedSetup(db, now);
  state.documents = seedDocuments(db, now);
  state.money = seedMoney(db, now);
  state.figures = seedFigures(db, now);
  state.closing = seedClosing(db, now);
}
