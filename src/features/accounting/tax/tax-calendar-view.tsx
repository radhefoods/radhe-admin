"use client";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { CalendarDays, Pencil, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { PageBody, PageHeader, SectionTitle } from "@/components/shell/page";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Select } from "@/components/ui/input";
import { ScrollX } from "@/components/ui/scroll-x";
import { Card, CardBody, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { MovementDialog } from "@/features/accounting/payments/movement-dialog";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_OBLIGATION_TYPES,
  type AccountingObligationType,
  type AccountingTaxCalendar,
  type AccountingTaxCalendarQuery,
  type AccountingTaxObligation,
  type Id,
} from "@/lib/api/types";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { AccountingAction, AccountingPage } from "../shared/access";
import { cents, day } from "../shared/format";
import { Disclaimer, Loaded } from "../shared/parts";
import { ObligationDetail } from "./obligation-detail";
import { ObligationDialog, type ObligationEdit } from "./obligation-dialog";
import { daysText, obligationTypeLabel, taxGroupLabel, yearParam } from "./tax";
import { TradeTaxSection } from "./trade-tax";
import { YearSelect } from "./year-select";

// Tax Calendar & Payments (38, section 14): what the tax office expects by
// a day, and the Gewerbesteuer of a year. The state of an obligation is the
// API's to say (`state`); the panel never works it out from the deadline.
// An obligation is paid only by a money movement: there is no button that
// marks one as paid.

const CALENDAR_PARAMS = {
  /** The year of the calendar; left out: the year that is running. */
  year: yearParam,
  type: param.oneOf(ACCOUNTING_OBLIGATION_TYPES),
  /** The year of the Gewerbesteuer; left out: the year that is running. */
  tradeTaxYear: yearParam,
};

const ALL_TYPES = "all";

function isObligationType(value: string): value is AccountingObligationType {
  return (ACCOUNTING_OBLIGATION_TYPES as readonly string[]).includes(value);
}

/** The obligations of a year, in the order the API lists them: earliest deadline first. */
function Obligations({
  calendar,
  filtered,
  onEdit,
}: {
  calendar: AccountingTaxCalendar;
  /** A type is chosen: an empty list says so. */
  filtered: boolean;
  onEdit: (obligation: AccountingTaxObligation) => void;
}) {
  const [opened, setOpened] = useState<Id | null>(null);
  const [paying, setPaying] = useState<Id | null>(null);
  const [deleting, setDeleting] = useState<AccountingTaxObligation | null>(
    null,
  );
  const remove = useMutation({
    mutationFn: (id: Id) => api.accounting.taxCalendar.remove(id),
    meta: { invalidates: invalidation.accounting, silent: true },
  });

  const openedRow =
    opened === null
      ? undefined
      : calendar.items.find((obligation) => obligation.id === opened);

  if (calendar.items.length === 0) {
    return (
      <EmptyState
        icon={<CalendarDays />}
        title={
          filtered
            ? `No obligation of this type in ${calendar.year}`
            : `Nothing is on the calendar of ${calendar.year}`
        }
      >
        The returns of the Umsatzsteuer, the Gewerbesteuererklärung and the EÜR
        are put on the calendar by the system. Nothing is put there for a period
        that ended before the first entry of the books. A prepayment from a
        notice is entered by hand.
      </EmptyState>
    );
  }

  return (
    <>
      <ScrollX label={`The tax calendar of ${calendar.year}`}>
        <table className="w-full min-w-[56rem] text-13">
          <caption className="sr-only">
            The tax calendar of {calendar.year}, earliest deadline first
          </caption>
          <thead>
            <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
              <th scope="col" className="py-2 pr-3">
                Deadline
              </th>
              <th scope="col" className="py-2 pr-3">
                Obligation
              </th>
              <th scope="col" className="py-2 pr-3">
                State
              </th>
              <th scope="col" className="py-2 pr-3 text-right">
                To pay
              </th>
              <th scope="col" className="py-2 pr-3 text-right">
                Paid
              </th>
              <th scope="col" className="py-2 pr-3 text-right">
                Outstanding
              </th>
              <th scope="col" className="py-2 text-right">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {calendar.items.map((obligation) => (
              <tr key={obligation.id} className="align-top">
                <td className="py-2.5 pr-3 whitespace-nowrap tabular">
                  {day(obligation.dueDate)}
                  <span className="block text-xs text-ink-subtle">
                    {daysText(obligation.daysLeft)}
                  </span>
                </td>
                <td className="py-2.5 pr-3">
                  <button
                    type="button"
                    onClick={() => setOpened(obligation.id)}
                    className="text-left font-medium text-link hover:underline"
                  >
                    {obligation.title}
                  </button>
                  <span className="block text-xs text-ink-subtle">
                    {[
                      taxGroupLabel(obligation.tax),
                      obligationTypeLabel(obligation.type),
                      `period ${obligation.period}`,
                      obligation.source === "manual" ? "entered by hand" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </td>
                <td className="py-2.5 pr-3 whitespace-nowrap">
                  <StatusBadge
                    kind="accountingObligation"
                    value={obligation.state}
                  />
                </td>
                <td className="py-2.5 pr-3 text-right whitespace-nowrap tabular">
                  {cents(obligation.amount)}
                </td>
                <td className="py-2.5 pr-3 text-right whitespace-nowrap tabular">
                  {cents(obligation.paid)}
                </td>
                <td className="py-2.5 pr-3 text-right font-semibold whitespace-nowrap tabular">
                  {cents(obligation.outstanding)}
                </td>
                <td className="py-2 whitespace-nowrap">
                  <div className="flex items-center justify-end gap-1">
                    <AccountingAction
                      permission="accounting.payments"
                      quiet
                      size="sm"
                      onClick={() => setPaying(obligation.id)}
                      aria-label={`Record payment on ${obligation.title}`}
                    >
                      Record payment
                    </AccountingAction>
                    <AccountingAction
                      permission="accounting.tax"
                      quiet
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => onEdit(obligation)}
                      aria-label={`Edit ${obligation.title}`}
                    >
                      <Pencil aria-hidden="true" />
                    </AccountingAction>
                    {obligation.source === "manual" ? (
                      <AccountingAction
                        permission="accounting.tax"
                        quiet
                        variant="ghost"
                        size="icon-sm"
                        blocked={
                          obligation.paid !== 0
                            ? "Something was paid on it. Free its money movements first."
                            : null
                        }
                        onClick={() => setDeleting(obligation)}
                        aria-label={`Delete ${obligation.title}`}
                      >
                        <Trash2 aria-hidden="true" />
                      </AccountingAction>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
      <p className="mt-3 text-13 text-ink-muted">
        To pay is the amount of the return or the notice; a negative amount is
        paid back by the tax office. Paid comes from the money movements
        recorded on the obligation, never from a tick.
      </p>

      {openedRow ? (
        <ObligationDetail
          key={openedRow.id}
          row={openedRow}
          onClose={() => setOpened(null)}
          onPay={(obligation) => {
            setOpened(null);
            setPaying(obligation.id);
          }}
          onEdit={(obligation) => {
            setOpened(null);
            onEdit(obligation);
          }}
          onDelete={(obligation) => {
            setOpened(null);
            setDeleting(obligation);
          }}
        />
      ) : null}

      {paying !== null ? (
        <MovementDialog
          preset={{ type: "tax", obligationId: paying }}
          onClose={() => setPaying(null)}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title="Delete this obligation?"
        description="It is taken off the tax calendar. Only an obligation entered by hand that nothing was paid on can be deleted."
        facts={
          deleting
            ? [
                { label: "Obligation", value: deleting.title },
                { label: "Period", value: deleting.period },
                { label: "Deadline", value: day(deleting.dueDate) },
                { label: "To pay", value: cents(deleting.amount) },
              ]
            : []
        }
        confirmLabel="Delete the obligation"
        tone="danger"
        onConfirm={async () => {
          if (!deleting) return;
          await remove.mutateAsync(deleting.id);
          notify.success(`${deleting.title} deleted`);
        }}
      />
    </>
  );
}

function TaxCalendar() {
  const typeId = useId();
  const [values, set] = useUrlState(CALENDAR_PARAMS);
  const [form, setForm] = useState<ObligationEdit | null>(null);

  const query: AccountingTaxCalendarQuery = {
    ...(values.year !== undefined ? { year: values.year } : {}),
    ...(values.type !== undefined ? { type: values.type } : {}),
  };
  const calendar = useQuery({
    queryKey: queryKeys.accounting.part("tax-calendar", query),
    queryFn: ({ signal }) => api.accounting.taxCalendar.list(query, signal),
    placeholderData: keepPreviousData,
  });
  const answered = calendar.data?.year;

  return (
    <>
      <PageHeader
        title="Tax Calendar & Payments"
        description="What the tax office expects by a day, what was paid on it, and the Gewerbesteuer of a year."
        actions={
          <AccountingAction
            permission="accounting.tax"
            variant="primary"
            icon={<Plus aria-hidden="true" />}
            onClick={() => setForm({ mode: "new" })}
          >
            New obligation
          </AccountingAction>
        }
      />
      <PageBody>
        <Disclaimer />

        <section className="flex flex-col gap-3">
          <SectionTitle
            description="Returns and payments by their deadline, earliest first. A payment is recorded as a money movement on the obligation."
            actions={
              <>
                <YearSelect
                  label="Year of the calendar"
                  chosen={values.year}
                  answered={answered}
                  onChange={(year) => set({ year })}
                />
                <label htmlFor={typeId} className="sr-only">
                  Type of obligation
                </label>
                <Select
                  id={typeId}
                  value={values.type ?? ALL_TYPES}
                  onChange={(event) => {
                    const choice = event.target.value;
                    set({
                      type: isObligationType(choice) ? choice : undefined,
                    });
                  }}
                  className="h-8 w-64 text-13"
                >
                  <option value={ALL_TYPES}>Every type</option>
                  {ACCOUNTING_OBLIGATION_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {obligationTypeLabel(type)}
                    </option>
                  ))}
                </Select>
              </>
            }
          >
            {answered === undefined
              ? "Tax calendar"
              : `Tax calendar ${answered}`}
          </SectionTitle>
          <Card>
            <CardBody>
              <Loaded query={calendar} label="Loading the tax calendar">
                {(data) => (
                  <Obligations
                    calendar={data}
                    filtered={values.type !== undefined}
                    onEdit={(obligation) =>
                      setForm({ mode: "edit", obligation })
                    }
                  />
                )}
              </Loaded>
            </CardBody>
          </Card>
        </section>

        <TradeTaxSection
          year={values.tradeTaxYear}
          onYear={(year) => set({ tradeTaxYear: year })}
        />
      </PageBody>

      {form ? (
        <ObligationDialog edit={form} onClose={() => setForm(null)} />
      ) : null}
    </>
  );
}

/** Tax Calendar & Payments: the obligations of a year and the Gewerbesteuer. */
export function TaxCalendarView() {
  return (
    <AccountingPage>
      <TaxCalendar />
    </AccountingPage>
  );
}
