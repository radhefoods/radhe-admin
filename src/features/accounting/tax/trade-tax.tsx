"use client";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { Field } from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { ScrollX } from "@/components/ui/scroll-x";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { isSessionError } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingTaxYearQuery,
  AccountingTradeTax,
  AccountingTradeTaxAdjustment,
  AccountingTradeTaxAdjustmentsInput,
  AccountingTradeTaxEstimate,
  AccountingTradeTaxHistoryRow,
} from "@/lib/api/types";
import { centsToInput } from "@/lib/format/money";
import { AccountingAction } from "../shared/access";
import { cents, percent, rate, readable, text } from "../shared/format";
import {
  ChangeError,
  Loaded,
  Statement,
  type StatementRow,
} from "../shared/parts";
import { Coverage } from "../shared/span";
import { SIGNED_AMOUNT_PROBLEM, parseSignedEuros } from "./tax";
import { YearSelect } from "./year-select";

// Gewerbesteuer (`GET trade-tax`, `GET trade-tax/history`, `PUT
// trade-tax/{year}/adjustments`): the estimate of a calendar year, every
// step as the API answers it. It is always the figure of the year; no date
// filter changes how much of the Freibetrag is used.

const ADJUSTMENTS_MAX = 30;
const LABEL_MIN = 2;
const LABEL_MAX = 160;
const NOTE_MAX = 500;

const PROFIT_METHOD_LABEL: Record<string, string> = {
  euer: "EÜR: by the day the money moved",
  guv: "GuV: balance-sheet accounting, by invoice",
};

const BUSINESS_TYPE_LABEL: Record<string, string> = {
  einzelunternehmen: "Einzelunternehmen",
};

/** The steps from the profit to the tax, in the order the API lists them. */
function ladder(
  estimate: AccountingTradeTaxEstimate,
  options: {
    profitHint: string;
    /** The adjustments one by one, where the answer has them. */
    items?: readonly AccountingTradeTaxAdjustment[];
  },
): StatementRow[] {
  return [
    {
      label: "Profit of the tax accounts",
      hint: options.profitHint,
      value: cents(estimate.profit),
    },
    {
      label: "Adjustments",
      hint: "Hinzurechnungen and Kürzungen, as the Steuerberater names them",
      value: cents(estimate.adjustments),
    },
    ...(options.items ?? []).map((item) => ({
      label: item.label,
      indent: true,
      value: cents(item.amount),
    })),
    {
      label: "Gewerbeertrag",
      hint: "Profit and adjustments",
      value: cents(estimate.tradeIncome),
    },
    {
      label: "Gewerbeertrag, rounded",
      hint: "Rounded down to full 100 EUR, never below zero",
      value: cents(estimate.roundedIncome),
    },
    { label: "Freibetrag", value: cents(estimate.allowance) },
    {
      label: "Used",
      indent: true,
      hint:
        estimate.utilization === null
          ? "The Freibetrag of the settings is 0"
          : `${percent(estimate.utilization)} of the Freibetrag`,
      value: cents(estimate.usedAllowance),
    },
    {
      label: "Remaining",
      indent: true,
      value: cents(estimate.remainingAllowance),
    },
    {
      label: "Taxable amount",
      hint: "Gewerbeertrag less Freibetrag, never below zero",
      value: cents(estimate.taxableAmount),
    },
    { label: "Steuermesszahl", value: rate(estimate.baseRate) },
    { label: "Steuermessbetrag", value: cents(estimate.baseAmount) },
    { label: "Hebesatz", value: percent(estimate.multiplier) },
    {
      label: "Effective rate",
      hint: "Of the taxable amount",
      value: percent(estimate.effectiveRate),
    },
    { label: "Gewerbesteuer", strong: true, value: cents(estimate.tax) },
    {
      label: "Profit after Gewerbesteuer",
      value: cents(estimate.profitAfterTax),
    },
  ];
}

// --- The adjustments -----------------------------------------------------------

interface AdjustmentRow {
  key: number;
  label: string;
  /** What was typed, in euros. */
  amount: string;
}

function labelProblem(label: string): string | null {
  const length = label.trim().length;
  return length < LABEL_MIN || length > LABEL_MAX
    ? `${LABEL_MIN} to ${LABEL_MAX} characters.`
    : null;
}

function amountProblem(amount: string): string | null {
  return parseSignedEuros(amount) === null ? SIGNED_AMOUNT_PROBLEM : null;
}

/**
 * The additions and reductions to the profit of one year. The list that is
 * saved replaces the one before (`accounting.tax`).
 */
function AdjustmentsDialog({
  tradeTax,
  onClose,
}: {
  tradeTax: AccountingTradeTax;
  onClose: () => void;
}) {
  const id = useId();
  const nextKey = useRef(tradeTax.adjustmentItems.length);
  const [rows, setRows] = useState<AdjustmentRow[]>(() =>
    tradeTax.adjustmentItems.map((item, index) => ({
      key: index,
      label: item.label,
      amount: centsToInput(item.amount),
    })),
  );
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);

  const save = useMutation({
    mutationFn: (input: AccountingTradeTaxAdjustmentsInput) =>
      api.accounting.tradeTax.setAdjustments(tradeTax.year, input),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: (saved) => {
      notify.success(
        `Adjustments of ${saved.year} saved`,
        `Gewerbesteuer by the new estimate: ${cents(saved.tax)}.`,
      );
      onClose();
    },
  });

  const noteProblem =
    note.trim().length > NOTE_MAX ? `At most ${NOTE_MAX} characters.` : null;
  const valid =
    noteProblem === null &&
    rows.every(
      (row) =>
        labelProblem(row.label) === null && amountProblem(row.amount) === null,
    );

  function change(key: number, changes: Partial<Omit<AdjustmentRow, "key">>) {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...changes } : row)),
    );
  }

  function add() {
    const key = nextKey.current;
    nextKey.current += 1;
    setRows((current) => [...current, { key, label: "", amount: "" }]);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    setTried(true);
    if (!valid || save.isPending) return;
    const adjustments: AccountingTradeTaxAdjustment[] = [];
    for (const row of rows) {
      const amount = parseSignedEuros(row.amount);
      if (amount === null) return;
      adjustments.push({ label: row.label.trim(), amount });
    }
    const reason = note.trim();
    save.mutate({
      adjustments,
      ...(reason !== "" ? { note: reason } : {}),
    });
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="lg">
        <form
          onSubmit={submit}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader
            title={`Adjustments of ${tradeTax.year}`}
            description="Hinzurechnungen and Kürzungen to the profit, as your Steuerberater names them. An amount is added to the profit; a minus in front takes it off. Saving replaces the list of the year."
          />
          <DialogBody>
            {rows.length === 0 ? (
              <p className="text-13 text-ink-muted">
                No adjustment. Saved like this, the Gewerbeertrag is the profit
                of the tax accounts.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {rows.map((row, index) => {
                  const number = index + 1;
                  return (
                    <li
                      key={row.key}
                      className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto]"
                    >
                      <Field
                        label={`Adjustment ${number}`}
                        htmlFor={`${id}-label-${row.key}`}
                        error={tried ? labelProblem(row.label) : null}
                      >
                        <Input
                          id={`${id}-label-${row.key}`}
                          value={row.label}
                          maxLength={LABEL_MAX}
                          autoComplete="off"
                          placeholder="Hinzurechnung Miete"
                          aria-invalid={
                            tried && labelProblem(row.label) ? true : undefined
                          }
                          onChange={(event) =>
                            change(row.key, { label: event.target.value })
                          }
                        />
                      </Field>
                      <Field
                        label="Amount in EUR"
                        htmlFor={`${id}-amount-${row.key}`}
                        error={tried ? amountProblem(row.amount) : null}
                      >
                        <Input
                          id={`${id}-amount-${row.key}`}
                          value={row.amount}
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder="0.00"
                          className="tabular"
                          aria-invalid={
                            tried && amountProblem(row.amount)
                              ? true
                              : undefined
                          }
                          onChange={(event) =>
                            change(row.key, { amount: event.target.value })
                          }
                        />
                      </Field>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="sm:mt-6"
                        aria-label={`Remove adjustment ${number}`}
                        onClick={() =>
                          setRows((current) =>
                            current.filter((entry) => entry.key !== row.key),
                          )
                        }
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div>
              <Button
                size="sm"
                icon={<Plus aria-hidden="true" />}
                disabled={rows.length >= ADJUSTMENTS_MAX}
                onClick={add}
              >
                Add an adjustment
              </Button>
              {rows.length >= ADJUSTMENTS_MAX ? (
                <p className="mt-1.5 text-13 text-ink-muted">
                  At most {ADJUSTMENTS_MAX} adjustments a year.
                </p>
              ) : null}
            </div>
            <Field
              label="Note"
              optional
              htmlFor={`${id}-note`}
              error={noteProblem}
              hint="Kept in the audit log with the change."
            >
              <Textarea
                id={`${id}-note`}
                rows={2}
                value={note}
                aria-invalid={noteProblem ? true : undefined}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            {save.isError && !isSessionError(save.error) ? (
              <ChangeError error={save.error} />
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              size="lg"
              onClick={onClose}
              disabled={save.isPending}
            >
              Cancel
            </Button>
            <AccountingAction
              permission="accounting.tax"
              quiet
              type="submit"
              variant="primary"
              size="lg"
              loading={save.isPending}
            >
              Save the adjustments
            </AccountingAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- The estimate of a year ----------------------------------------------------

function Estimate({
  tradeTax,
  onEditAdjustments,
}: {
  tradeTax: AccountingTradeTax;
  onEditAdjustments: () => void;
}) {
  const profitMethod =
    PROFIT_METHOD_LABEL[tradeTax.profitMethod] ??
    readable(tradeTax.profitMethod);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Coverage view={tradeTax} />
        <Badge tone={tradeTax.preliminary ? "attention" : "neutral"}>
          {tradeTax.preliminary ? "Preliminary" : "Whole year"}
        </Badge>
      </div>
      <p className="text-13 text-ink-muted">
        {tradeTax.preliminary
          ? "The year is running: the figures are of the year so far. "
          : ""}
        This is always the figure of the year {tradeTax.year}, whatever dates
        another screen is set to. An estimate; the assessment is the tax
        office&apos;s. Gewerbesteuer is not deducted from any profit.
      </p>
      {tradeTax.alert !== null ? (
        <Alert
          tone="time"
          title={`${tradeTax.alert} % of the Gewerbesteuer-Freibetrag is reached`}
        >
          Used: {cents(tradeTax.usedAllowance)} of {cents(tradeTax.allowance)} (
          {percent(tradeTax.utilization)}).
        </Alert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section
          aria-label={`From the profit to the Gewerbesteuer of ${tradeTax.year}`}
          className="flex flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">
              From the profit to the tax
            </h3>
            <AccountingAction
              permission="accounting.tax"
              quiet
              size="sm"
              onClick={onEditAdjustments}
            >
              Edit adjustments
            </AccountingAction>
          </div>
          <Statement
            rows={ladder(tradeTax, {
              profitHint: profitMethod,
              items: tradeTax.adjustmentItems,
            })}
          />
        </section>

        <div className="flex flex-col gap-4">
          <section aria-label="Payments" className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">Payments</h3>
            <Statement
              rows={[
                {
                  label: "Paid",
                  hint: "On the Gewerbesteuer obligations of the year",
                  value: cents(tradeTax.paid),
                },
                {
                  label: "Outstanding",
                  strong: true,
                  value: cents(tradeTax.outstanding),
                },
                { label: "Overpaid", value: cents(tradeTax.overpaid) },
              ]}
            />
          </section>
          <section aria-label="The business" className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">The business</h3>
            <Statement
              rows={[
                {
                  label: "Business type",
                  value:
                    BUSINESS_TYPE_LABEL[tradeTax.businessType] ??
                    readable(tradeTax.businessType),
                },
                { label: "Municipality", value: text(tradeTax.municipality) },
                { label: "Profit by", value: profitMethod },
              ]}
            />
          </section>
        </div>
      </div>

      {tradeTax.yearEnd ? (
        <section
          aria-label={`Forecast for the whole year ${tradeTax.year}`}
          className="flex flex-col gap-2"
        >
          <h3 className="text-sm font-semibold text-ink">
            Forecast for the whole year
          </h3>
          <p className="text-13 text-ink-muted">
            The estimate if the profit goes on at the pace of the year so far.
          </p>
          <Statement
            className="lg:max-w-xl"
            rows={ladder(tradeTax.yearEnd, {
              profitHint: "Projected to the end of the year",
            })}
          />
        </section>
      ) : null}
    </div>
  );
}

function HistoryTable({
  rows,
  shown,
  onYear,
}: {
  rows: readonly AccountingTradeTaxHistoryRow[];
  /** The year the estimate above is of. */
  shown: number | undefined;
  onYear: (year: number) => void;
}) {
  if (rows.length === 0) {
    return <p className="text-13 text-ink-muted">No year is on record yet.</p>;
  }
  return (
    <ScrollX label="Gewerbesteuer of the last years">
      <table className="w-full min-w-[52rem] text-13">
        <caption className="sr-only">Gewerbesteuer of the last years</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
            <th scope="col" className="py-2 pr-3">
              Year
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Profit
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Adjustments
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Gewerbeertrag
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Taxable
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Hebesatz
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Gewerbesteuer
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Paid
            </th>
            <th scope="col" className="py-2 text-right">
              Profit after tax
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.year} className="align-top">
              <th scope="row" className="py-2 pr-3 text-left font-normal">
                <button
                  type="button"
                  onClick={() => onYear(row.year)}
                  aria-current={row.year === shown ? "true" : undefined}
                  className="font-medium text-link tabular hover:underline"
                >
                  {row.year}
                </button>
                {row.preliminary ? (
                  <span className="block text-xs text-ink-subtle">
                    preliminary
                  </span>
                ) : null}
                {row.year === shown ? (
                  <span className="block text-xs text-ink-subtle">
                    shown above
                  </span>
                ) : null}
              </th>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(row.profit)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(row.adjustments)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(row.tradeIncome)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(row.taxableAmount)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {percent(row.multiplier)}
              </td>
              <td className="py-2 pr-3 text-right font-semibold whitespace-nowrap tabular">
                {cents(row.tax)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(row.paid)}
              </td>
              <td className="py-2 text-right whitespace-nowrap tabular">
                {cents(row.profitAfterTax)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

/** Gewerbesteuer of a year, its adjustments and the years before. */
export function TradeTaxSection({
  year,
  onYear,
}: {
  /** The year of the address; `undefined`: the year that is running. */
  year: number | undefined;
  onYear: (year: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const query: AccountingTaxYearQuery = year === undefined ? {} : { year };
  const tradeTax = useQuery({
    queryKey: queryKeys.accounting.part("trade-tax", query),
    queryFn: ({ signal }) => api.accounting.tradeTax.get(query, signal),
    placeholderData: keepPreviousData,
  });
  const history = useQuery({
    queryKey: queryKeys.accounting.part("trade-tax-history"),
    queryFn: ({ signal }) => api.accounting.tradeTax.history(signal),
  });
  const answered = tradeTax.data?.year;

  return (
    <>
      <Card>
        <CardHeader
          title={
            answered === undefined
              ? "Gewerbesteuer"
              : `Gewerbesteuer ${answered}`
          }
          description="The estimate of a calendar year, step by step."
          actions={
            <YearSelect
              label="Year of the Gewerbesteuer"
              chosen={year}
              answered={answered}
              also={history.data?.items.map((row) => row.year) ?? []}
              onChange={onYear}
            />
          }
        />
        <CardBody>
          <Loaded query={tradeTax} label="Loading the Gewerbesteuer">
            {(data) => (
              <Estimate
                tradeTax={data}
                onEditAdjustments={() => setEditing(true)}
              />
            )}
          </Loaded>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Gewerbesteuer of the last years"
          description="Five years at most, the newest first. A year opens its estimate above."
        />
        <CardBody>
          <Loaded query={history} label="Loading the years">
            {(data) => (
              <HistoryTable
                rows={data.items}
                shown={answered}
                onYear={onYear}
              />
            )}
          </Loaded>
        </CardBody>
      </Card>

      {editing && tradeTax.data ? (
        <AdjustmentsDialog
          key={tradeTax.data.year}
          tradeTax={tradeTax.data}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </>
  );
}
