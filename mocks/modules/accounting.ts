// Section 38: Tax & Accounting. Every route is under
// `/v1/admin/accounting` and is guarded in its handler (`guard` in
// ../accounting/core.ts): only the owner and a tax adviser get in, whatever
// a role lists.

import { registerAccountingClosing } from "../accounting/closing.ts";
import { registerAccountingDocuments } from "../accounting/documents.ts";
import { registerAccountingFigures } from "../accounting/figures.ts";
import { registerAccountingMoney } from "../accounting/money.ts";
import { registerAccountingSetup } from "../accounting/setup.ts";
import type { Router } from "../router.ts";

export function registerAccounting(router: Router): void {
  registerAccountingSetup(router);
  registerAccountingDocuments(router);
  registerAccountingMoney(router);
  registerAccountingFigures(router);
  registerAccountingClosing(router);
}
