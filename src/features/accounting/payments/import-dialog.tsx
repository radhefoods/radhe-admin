"use client";

import { useMutation } from "@tanstack/react-query";
import { FileUp } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Field } from "@/components/form/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";
import { Alert, FactRows } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { isSessionError } from "@/lib/api/errors";
import { invalidation } from "@/lib/api/query-keys";
import {
  ACCOUNTING_STATEMENT_MAX_BYTES,
  type AccountingAccount,
  type AccountingImportResult,
  type Id,
} from "@/lib/api/types";
import { AccountingAction } from "../shared/access";
import { count, fileSize } from "../shared/format";
import { ChangeError } from "../shared/parts";
import { ACCOUNT_TYPE_LABEL } from "./payments";

// The statement of the bank (38, section 7): `POST transactions/import`,
// one file and the account it belongs to. The API tells a CSV from a CAMT
// XML by what the file holds. The answer is shown as it is stated.

const ACCEPT = ".csv,.xml,text/csv,text/xml,application/xml";

function Result({
  result,
  account,
}: {
  result: AccountingImportResult;
  account: string | null;
}) {
  return (
    <>
      <Alert tone="success" title="The statement is read">
        {account ? `Into ${account}. ` : ""}
        These are the figures the import states.
      </Alert>
      <FactRows
        rows={[
          { label: "Lines in the file", value: count(result.lines) },
          {
            label: "Imported as movements",
            value: count(result.imported),
            strong: true,
          },
          {
            label: "Imported before, left out",
            value: count(result.duplicates),
          },
          {
            label: "Dated in a closed month, not imported",
            value: count(result.inClosedMonths),
          },
          {
            label: "Assigned to their document at once",
            value: count(result.matched),
          },
        ]}
      />
    </>
  );
}

/** Mounted only while it is open. */
export function ImportDialog({
  accounts,
  onClose,
  onShowImport,
}: {
  accounts: readonly AccountingAccount[];
  onClose: () => void;
  /** Filters the list of movements to the ones of an import. */
  onShowImport: (importId: string) => void;
}) {
  const accountId = useId();
  const fileId = useId();
  const input = useRef<HTMLInputElement>(null);
  const open = accounts.filter((entry) => entry.active);
  const [account, setAccount] = useState<Id>(
    open.length === 1 ? (open[0]?.id ?? "") : "",
  );
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<AccountingImportResult | null>(null);

  const run = useMutation({
    mutationFn: (statement: { accountId: Id; file: File }) =>
      api.accounting.transactions.importStatement(
        statement.accountId,
        statement.file,
      ),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: (answer) => setResult(answer),
  });

  const tooLarge = file !== null && file.size > ACCOUNTING_STATEMENT_MAX_BYTES;
  const ready = account !== "" && file !== null && !tooLarge;
  const chosenAccount =
    accounts.find((entry) => entry.id === account)?.name ?? null;

  return (
    <Dialog
      open
      onOpenChange={(next) => (next || run.isPending ? undefined : onClose())}
    >
      <DialogContent size="md">
        <DialogHeader
          title="Import a bank statement"
          description={`A CSV of the bank (date, amount, counterparty, purpose) or a CAMT.053 or CAMT.052 XML, at most ${fileSize(ACCOUNTING_STATEMENT_MAX_BYTES)}. A line that was imported before is left out.`}
        />
        <DialogBody>
          {result ? (
            <Result result={result} account={chosenAccount} />
          ) : open.length === 0 ? (
            <Alert tone="info">
              No account is switched on. Add an account, or switch one on,
              first.
            </Alert>
          ) : (
            <>
              <Field
                label="Account of the statement"
                htmlFor={accountId}
                required
              >
                <Select
                  id={accountId}
                  value={account}
                  disabled={run.isPending}
                  onChange={(event) => setAccount(event.target.value)}
                >
                  <option value="">Choose an account</option>
                  {open.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name} ({ACCOUNT_TYPE_LABEL[entry.type]})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="The file"
                htmlFor={fileId}
                required
                error={
                  tooLarge
                    ? `This file is larger than ${fileSize(ACCOUNTING_STATEMENT_MAX_BYTES)}.`
                    : null
                }
              >
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    id={fileId}
                    icon={<FileUp aria-hidden="true" />}
                    disabled={run.isPending}
                    onClick={() => input.current?.click()}
                  >
                    {file ? "Choose another file" : "Choose the file"}
                  </Button>
                  <span className="min-w-0 text-13 break-all text-ink-muted">
                    {file
                      ? `${file.name}, ${fileSize(file.size)}`
                      : "No file chosen."}
                  </span>
                </div>
              </Field>
              <input
                ref={input}
                type="file"
                accept={ACCEPT}
                aria-label="Choose the statement to import"
                tabIndex={-1}
                className="sr-only"
                onChange={(event) => {
                  const chosen = event.target.files?.[0];
                  event.target.value = "";
                  if (chosen) {
                    setFile(chosen);
                    run.reset();
                  }
                }}
              />
              {run.isError && !isSessionError(run.error) ? (
                <ChangeError error={run.error} />
              ) : null}
            </>
          )}
        </DialogBody>
        <DialogFooter>
          {result ? (
            <>
              <Button variant="ghost" size="lg" onClick={onClose}>
                Close
              </Button>
              <Button
                variant="primary"
                size="lg"
                onClick={() => {
                  onShowImport(result.importId);
                  onClose();
                }}
              >
                Show the movements of this import
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                size="lg"
                disabled={run.isPending}
                onClick={onClose}
              >
                Not now
              </Button>
              <AccountingAction
                permission="accounting.reconcile"
                variant="primary"
                size="lg"
                loading={run.isPending}
                disabled={!ready}
                onClick={() => {
                  if (file && ready) run.mutate({ accountId: account, file });
                }}
              >
                Import the statement
              </AccountingAction>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
