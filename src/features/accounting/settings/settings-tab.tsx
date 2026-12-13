"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  DayField,
  MoneyField,
  SwitchField,
  UnitField,
  UnsavedGuard,
} from "@/components/form/fields";
import {
  FormError,
  SelectField,
  TextField,
  TextareaField,
  useFollowRecord,
  useSubmit,
  useZodForm,
  type SubmitState,
} from "@/components/form/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from "@/components/ui/dialog";
import { ScrollX } from "@/components/ui/scroll-x";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Fact,
  FactRows,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_FEDERAL_STATES,
  ACCOUNTING_INVENTORY_OWNERSHIPS,
  ACCOUNTING_SETTINGS_RULES,
  type AccountingSettingsChange,
  type AccountingSettingsVersion,
  type AccountingSettingsView,
} from "@/lib/api/types";
import { useAccountingAccess } from "@/lib/auth/accounting-access";
import { useAuth } from "@/lib/auth/auth-provider";
import { shortId } from "@/lib/format/names";
import { routes, withQuery } from "@/lib/routes";
import { AccountingAction } from "../shared/access";
import { cents, day, moment, readable, text } from "../shared/format";
import { ChangeError, Loaded } from "../shared/parts";
import {
  CHART_LABEL,
  COST_OF_GOODS_LABEL,
  DATEV_ACCOUNT_KEYS,
  DATEV_ACCOUNT_LABEL,
  FEDERAL_STATE_LABEL,
  FILING_LABEL,
  METHOD_LABEL,
  MONTHS,
  OWNERSHIP_LABEL,
  PAYMENT_FEES_LABEL,
  VAT_METHOD_LABEL,
  changeOf,
  labelOf,
  settingsDefaults,
  settingsRows,
  settingsSchema,
  type SettingsFormOutput,
} from "./settings-schema";

const RULES = ACCOUNTING_SETTINGS_RULES;

/**
 * The options of a select: what the API lists, and the value that is
 * saved when the list does not name it, so that the select shows the truth.
 */
function ChoiceOptions({
  values,
  current,
  labels,
}: {
  values: readonly string[];
  current: string;
  labels: Record<string, string>;
}) {
  const list = values.includes(current) ? values : [current, ...values];
  return (
    <>
      {list.map((value) => (
        <option key={value} value={value}>
          {labelOf(labels, value)}
        </option>
      ))}
    </>
  );
}

function MonthOptions() {
  return (
    <>
      {MONTHS.map((month, index) => (
        <option key={month} value={String(index + 1)}>
          {month}
        </option>
      ))}
    </>
  );
}

function Group({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody className="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        {children}
      </CardBody>
    </Card>
  );
}

/** What the API refused: a closed month is named as what it is, the rest with its fields. */
function SubmitError({ state }: { state: SubmitState | null }) {
  if (state && hasErrorCode(state.error, "ACCOUNTING_PERIOD_CLOSED")) {
    return <ChangeError error={state.error} />;
  }
  return <FormError state={state} />;
}

function SettingsForm({ view }: { view: AccountingSettingsView }) {
  const { can } = useAccountingAccess();
  const editable = can("accounting.settings");
  const saved = view.settings;
  const { choices } = view;

  const form = useZodForm(settingsSchema, {
    defaultValues: settingsDefaults(saved),
  });
  // A field nobody touched follows the settings when they change underneath.
  useFollowRecord(form, saved, settingsDefaults);

  const save = useMutation({
    mutationFn: (input: AccountingSettingsChange) =>
      api.accounting.settings.change(input),
    meta: { invalidates: invalidation.accounting, silent: true },
  });

  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: SettingsFormOutput) => {
      const change = changeOf(values, saved);
      if (Object.keys(change).length === 0) {
        notify.info(
          "Nothing changed",
          "The settings are as they were, so nothing was saved.",
        );
        return;
      }
      const input: AccountingSettingsChange = {
        ...change,
        validFrom: values.validFrom,
      };
      if (values.note) input.note = values.note;
      const result = await save.mutateAsync(input);
      // The form shows the settings of today again; a change that counts
      // from a later day is in the versions below.
      form.reset(settingsDefaults(saved));
      notify.success(
        "Settings saved",
        `The change counts from ${day(result.validFrom)}. Older periods keep their settings.`,
      );
    },
  );

  const chartChanges = form.watch("chart") !== saved.chart;

  return (
    <form
      onSubmit={(event) => {
        void onSubmit(event);
      }}
      noValidate
      className="flex flex-col gap-6"
    >
      <UnsavedGuard when={form.formState.isDirty} />
      <Alert tone="warning" title="Ask your tax adviser before changing this.">
        These settings decide how every figure of the books is worked out. Shown
        as they count on {day(view.at)}.
      </Alert>

      <fieldset
        disabled={!editable}
        className="m-0 flex min-w-0 flex-col gap-6 border-0 p-0"
      >
        <legend className="sr-only">Accounting settings</legend>

        <Group
          title="Business and method"
          description="What kind of business the books are kept for, and by which method."
        >
          <dl className="grid gap-4 sm:col-span-2 sm:grid-cols-2 lg:col-span-3 lg:grid-cols-4">
            <Fact label="Kind of business">{readable(saved.businessType)}</Fact>
            <Fact label="Currency">{saved.currency}</Fact>
            <Fact label="Stock is valued at">
              {readable(saved.inventoryValuation)}
            </Fact>
            <Fact label="VAT of the delivery fee is split">
              {readable(saved.deliveryVatAllocation)}
            </Fact>
          </dl>
          <SelectField
            form={form}
            name="accountingMethod"
            label="Accounting method"
            hint="Decides the tax view of the Profit & Loss and the bookings for DATEV."
          >
            <ChoiceOptions
              values={choices.accountingMethod}
              current={saved.accountingMethod}
              labels={METHOD_LABEL}
            />
          </SelectField>
          <SelectField
            form={form}
            name="financialYearStartMonth"
            label="Financial year begins in"
            hint="The financial year of the DATEV file."
          >
            <MonthOptions />
          </SelectField>
          <SelectField
            form={form}
            name="costOfGoods"
            label="Cost of goods"
            hint="How the Profit & Loss counts the cost of what was sold."
          >
            <ChoiceOptions
              values={choices.costOfGoods}
              current={saved.costOfGoods}
              labels={COST_OF_GOODS_LABEL}
            />
          </SelectField>
          <SelectField
            form={form}
            name="paymentFees"
            label="Payment fees"
            hint="Either the fee of each payment, or the statements you upload. Never both."
          >
            <ChoiceOptions
              values={choices.paymentFees}
              current={saved.paymentFees}
              labels={PAYMENT_FEES_LABEL}
            />
          </SelectField>
          <SelectField
            form={form}
            name="inventoryOwnership"
            label="The stock in the shop belongs to"
            hint="Stock of the business counts as its inventory; stock of the supplier is bought when an order arrives."
          >
            <ChoiceOptions
              values={ACCOUNTING_INVENTORY_OWNERSHIPS}
              current={saved.inventoryOwnership}
              labels={OWNERSHIP_LABEL}
            />
          </SelectField>
        </Group>

        <Group
          title="Umsatzsteuer"
          description="When VAT counts, how often the advance return is filed, and the deadlines."
        >
          <SelectField form={form} name="vatMethod" label="Umsatzsteuer counts">
            <ChoiceOptions
              values={choices.vatMethod}
              current={saved.vatMethod}
              labels={VAT_METHOD_LABEL}
            />
          </SelectField>
          <SelectField
            form={form}
            name="vatFilingFrequency"
            label="Advance returns"
            hint="The advance returns on the tax calendar."
          >
            <ChoiceOptions
              values={choices.vatFilingFrequency}
              current={saved.vatFilingFrequency}
              labels={FILING_LABEL}
            />
          </SelectField>
          <SwitchField
            form={form}
            name="vatPermanentExtension"
            label="Dauerfristverlängerung"
            hint="Every advance return is due a month later."
            disabled={!editable}
          />
          <UnitField
            form={form}
            name="vatRates.standard"
            label="Standard rate"
            unit="%"
            decimal
            hint="Which rate is the standard one in the reports."
          />
          <UnitField
            form={form}
            name="vatRates.reduced"
            label="Reduced rate"
            unit="%"
            decimal
            hint="Which rate is the reduced one in the reports."
          />
          <SelectField
            form={form}
            name="federalState"
            label="State for public holidays"
            hint="Its public holidays move a deadline of the tax calendar."
          >
            <option value="">None chosen</option>
            <ChoiceOptions
              values={ACCOUNTING_FEDERAL_STATES}
              current={saved.federalState ?? ACCOUNTING_FEDERAL_STATES[0]}
              labels={FEDERAL_STATE_LABEL}
            />
          </SelectField>
          <SelectField
            form={form}
            name="annualReturnsDue.month"
            label="Annual returns due: month"
            hint="Of the year after."
          >
            <MonthOptions />
          </SelectField>
          <UnitField
            form={form}
            name="annualReturnsDue.day"
            label="Annual returns due: day"
            hint="1 to 31."
          />
        </Group>

        <Group
          title="Gewerbesteuer"
          description="What the estimate of the Gewerbesteuer of a year is worked out with."
        >
          <MoneyField
            form={form}
            name="tradeTax.allowance"
            label="Freibetrag"
            hint={`At most ${cents(RULES.allowanceMax)}.`}
          />
          <UnitField
            form={form}
            name="tradeTax.baseRate"
            label="Steuermesszahl"
            unit="%"
            decimal
          />
          <UnitField
            form={form}
            name="tradeTax.multiplier"
            label="Hebesatz"
            unit="%"
            hint={`Of your municipality, in whole percent, at most ${RULES.multiplierMax}.`}
          />
          <TextField
            form={form}
            name="tradeTax.municipality"
            label="Municipality"
            optional
            maxLength={RULES.municipalityMax}
          />
        </Group>

        <Group
          title="DATEV"
          description="The head and the accounts of the DATEV file."
        >
          <SelectField
            form={form}
            name="chart"
            label="Chart of accounts"
            hint={
              chartChanges
                ? "A new chart brings its own accounts, unless you change accounts below in the same save."
                : "The accounts proposed for DATEV."
            }
          >
            <ChoiceOptions
              values={choices.chart}
              current={saved.chart}
              labels={CHART_LABEL}
            />
          </SelectField>
          <TextField
            form={form}
            name="datev.consultantNumber"
            label="Beraternummer"
            optional
            inputMode="numeric"
            autoComplete="off"
            hint="4 to 7 digits."
          />
          <TextField
            form={form}
            name="datev.clientNumber"
            label="Mandantennummer"
            optional
            inputMode="numeric"
            autoComplete="off"
            hint="1 to 5 digits."
          />
          <UnitField
            form={form}
            name="datev.accountLength"
            label="Digits of a general ledger account"
            unit="digits"
            hint={`${RULES.accountLengthMin} to ${RULES.accountLengthMax}.`}
          />
          <div className="grid gap-x-5 gap-y-4 sm:col-span-2 sm:grid-cols-2 lg:col-span-3 lg:grid-cols-3">
            <p className="text-13 font-medium text-ink sm:col-span-2 lg:col-span-3">
              The accounts the export books on, 3 to 10 digits each
            </p>
            {DATEV_ACCOUNT_KEYS.map((key) => (
              <TextField
                key={key}
                form={form}
                name={`datev.accounts.${key}`}
                label={DATEV_ACCOUNT_LABEL[key]}
                inputMode="numeric"
                autoComplete="off"
                className="tabular"
              />
            ))}
          </div>
        </Group>

        <Group title="Documents and notifications">
          <SwitchField
            form={form}
            name="extraction.enabled"
            label="Read uploaded files"
            hint="The fields of an uploaded invoice are read by themselves."
            disabled={!editable}
          />
          <SwitchField
            form={form}
            name="notifications.email"
            label="Email about deadlines"
            hint="The switch is kept; the API sends no email yet."
            disabled={!editable}
          />
          <TextField
            form={form}
            name="notifications.emailTo"
            label="Email address for deadlines"
            type="email"
            optional
            autoComplete="off"
          />
        </Group>

        <Card>
          <CardHeader
            title="From which day the change counts"
            description="The change counts from that day on. Older periods keep the settings they had."
          />
          <CardBody className="grid gap-x-5 gap-y-4 sm:grid-cols-[14rem_1fr]">
            <DayField
              form={form}
              name="validFrom"
              label="Valid from"
              required
            />
            <TextareaField
              form={form}
              name="note"
              label="Why"
              optional
              rows={2}
              maxLength={RULES.noteMax}
              hint="For the history of versions."
            />
          </CardBody>
        </Card>
      </fieldset>

      <SubmitError state={state} />
      <div className="flex flex-wrap items-center gap-3">
        <AccountingAction
          permission="accounting.settings"
          type="submit"
          variant="primary"
          loading={pending}
          disabled={!form.formState.isDirty}
        >
          Save the change
        </AccountingAction>
        {editable && form.formState.isDirty ? (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => form.reset(settingsDefaults(saved))}
          >
            Discard
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** Every version of the settings (`GET settings/history`), newest first. */
function SettingsHistory() {
  const { admin } = useAuth();
  const [shown, setShown] = useState<AccountingSettingsVersion | null>(null);
  const history = useQuery({
    queryKey: queryKeys.accounting.part("settings-history"),
    queryFn: ({ signal }) => api.accounting.settings.history(signal),
  });

  return (
    <Card>
      <CardHeader
        title="Versions"
        description="Every change is kept with the day it counts from. A figure of an older period is worked out with the settings of that period."
      />
      <CardBody>
        <Loaded query={history} label="Loading the versions">
          {(data) =>
            data.items.length === 0 ? (
              <p className="text-13 text-ink-muted">
                Nothing was changed yet: the books run on the settings they
                started with.
              </p>
            ) : (
              <ScrollX label="Versions of the accounting settings">
                <table className="w-full min-w-[44rem] text-13">
                  <caption className="sr-only">
                    Versions of the accounting settings, newest first
                  </caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                      <th scope="col" className="py-2 pr-3">
                        Valid from
                      </th>
                      <th scope="col" className="py-2 pr-3">
                        Saved
                      </th>
                      <th scope="col" className="py-2 pr-3">
                        By
                      </th>
                      <th scope="col" className="py-2 pr-3">
                        Why
                      </th>
                      <th scope="col" className="py-2">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.items.map((version) => (
                      <tr key={version.id} className="align-top">
                        <td className="py-2 pr-3 font-medium whitespace-nowrap text-ink tabular">
                          {day(version.validFrom)}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap tabular">
                          {moment(version.updatedAt)}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          {admin?.id === version.updatedBy
                            ? "You"
                            : `Admin ${shortId(version.updatedBy)}`}
                        </td>
                        <td className="py-2 pr-3 text-ink-muted">
                          {text(version.note)}
                        </td>
                        <td className="py-2 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-3">
                            <Link
                              href={withQuery(routes.accountingAccess, {
                                tab: "audit",
                                entity: "settings",
                                record: version.validFrom,
                              })}
                              className="text-link hover:underline"
                            >
                              What changed
                            </Link>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setShown(version)}
                              aria-label={`Show the settings valid from ${day(version.validFrom)}`}
                            >
                              Show settings
                            </Button>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollX>
            )
          }
        </Loaded>
      </CardBody>

      {shown ? (
        <Dialog
          open
          onOpenChange={(open) => (open ? undefined : setShown(null))}
        >
          <DialogContent size="lg">
            <DialogHeader
              title={`Settings valid from ${day(shown.validFrom)}`}
              description="The settings that result from this version, as the API answers them."
            />
            <DialogBody className="pb-6">
              <FactRows rows={settingsRows(shown.settings)} />
            </DialogBody>
          </DialogContent>
        </Dialog>
      ) : null}
    </Card>
  );
}

/**
 * The accounting settings (`GET settings`, `PATCH settings`) and their
 * versions. Everyone who gets in reads them; saving needs
 * `accounting.settings`.
 */
export function SettingsTab() {
  const settings = useQuery({
    queryKey: queryKeys.accounting.part("settings"),
    queryFn: ({ signal }) => api.accounting.settings.get(undefined, signal),
  });
  return (
    <div className="flex flex-col gap-6">
      <Loaded query={settings} label="Loading the settings">
        {(view) => <SettingsForm view={view} />}
      </Loaded>
      <SettingsHistory />
    </div>
  );
}
