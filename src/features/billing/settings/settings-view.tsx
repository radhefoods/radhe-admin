"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  useFieldArray,
  useWatch,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from "react-hook-form";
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
  applyFieldErrors,
  useFollowRecord,
  useZodForm,
  type SubmitState,
} from "@/components/form/form";
import { ActionButton } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { fieldProblems, isSessionError } from "@/lib/api/errors";
import {
  BILLING_PAYMENT_FEE_TREATMENTS,
  BILLING_SYSTEM_CATEGORIES,
  BILLING_TEXT_KEYS,
  BILLING_VAT_INTERVALS,
  type BillingSettings,
  type BillingSettingsResult,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { ReadOnlyNote, RecordState } from "../parts";
import { useBilling } from "../use-billing";
import {
  DATEV_ACCOUNTS,
  SETTINGS_LIMITS,
  newCategoryFields,
  newReminderFields,
  settingsAliases,
  settingsFields,
  settingsSchema,
  type SettingsInput,
  type SettingsOutput,
} from "./model";
import { useBillingSettingsRecord, useSaveBillingSettings } from "./queries";

type SettingsForm = UseFormReturn<SettingsInput, unknown, SettingsOutput>;
type Name = FieldPath<SettingsInput>;

const SYSTEM_CATEGORIES: readonly string[] = BILLING_SYSTEM_CATEGORIES;

/** The default first, as the API has it since 2026-12-26. */
const FEE_TREATMENTS = [
  "reverse_charge",
  "no_vat",
] as const satisfies readonly (typeof BILLING_PAYMENT_FEE_TREATMENTS)[number][];

// --- Pieces of the form ---------------------------------------------------------

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody className="flex flex-col gap-4">{children}</CardBody>
    </Card>
  );
}

/** Fields next to each other; one column on a phone. */
function Grid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {children}
    </div>
  );
}

/** A group of rows with its own heading inside a section. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-13 font-semibold text-ink-muted">{title}</h3>
      {children}
    </div>
  );
}

/** One row of a list: its fields, and the button that takes it away. */
function Row({
  label,
  children,
  onRemove,
  removeLabel,
}: {
  /** What the row is, for a screen reader. */
  label: string;
  children: ReactNode;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="glass-inset flex flex-col gap-3 rounded-lg p-3 sm:flex-row sm:items-start"
    >
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {children}
      </div>
      {onRemove ? (
        <Button
          size="icon-sm"
          variant="ghost"
          icon={<Trash2 />}
          aria-label={removeLabel}
          onClick={onRemove}
          className="self-end sm:mt-6 sm:self-start"
        />
      ) : null}
    </div>
  );
}

function AddButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <div>
      <Button size="sm" icon={<Plus />} onClick={onClick}>
        {children}
      </Button>
    </div>
  );
}

/** A VAT rate, typed in percent. */
function RateField({
  form,
  name,
  label,
  hint,
  optional,
}: {
  form: SettingsForm;
  name: Name;
  label: ReactNode;
  hint?: ReactNode;
  optional?: boolean;
}) {
  const { t } = useBilling();
  return (
    <UnitField
      form={form}
      name={name}
      label={label}
      hint={hint}
      optional={optional}
      unit={t.settings.percent}
      decimal
    />
  );
}

/** A text of the settings in German and English, side by side. */
function TranslatedField({
  form,
  name,
  label,
  multiline = false,
}: {
  form: SettingsForm;
  /** The object with `de` and `en`. */
  name: string;
  label: string;
  multiline?: boolean;
}) {
  const { t } = useBilling();
  const s = t.settings;
  const languages = [
    ["de", s.inGerman],
    ["en", s.inEnglish],
  ] as const;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {languages.map(([key, language]) => {
        const field = {
          form,
          name: `${name}.${key}` as Name,
          label: (
            <>
              {label}{" "}
              <span className="font-normal text-ink-subtle">{language}</span>
            </>
          ),
          maxLength: SETTINGS_LIMITS.textMaxLength,
          lang: key,
        };
        return multiline ? (
          <TextareaField key={key} rows={3} {...field} />
        ) : (
          <TextField key={key} {...field} />
        );
      })}
    </div>
  );
}

// --- The sections ---------------------------------------------------------------

function VatSection({ form }: { form: SettingsForm }) {
  const { t } = useBilling();
  const s = t.settings;
  const rates = useFieldArray({ control: form.control, name: "vatRates" });
  const typed = form.watch("vatRates");
  const chosen = form.watch("defaultVatRate");
  // The rates as they are typed above; the one that is chosen stays in the
  // list even while its row is being changed.
  const options = [
    ...new Set([
      ...typed.map((row) => row.rate.trim()).filter((rate) => rate !== ""),
      chosen,
    ]),
  ];
  return (
    <Section title={s.vatTitle} description={s.vatText}>
      <div className="flex flex-col gap-2">
        {rates.fields.map((field, index) => (
          <Row
            key={field.id}
            label={s.vatRate(index + 1)}
            removeLabel={s.removeRate(index + 1)}
            onRemove={
              rates.fields.length > 1 ? () => rates.remove(index) : undefined
            }
          >
            <RateField
              form={form}
              name={`vatRates.${index}.rate`}
              label={s.vatRate(index + 1)}
              hint={index === 0 ? s.rateHint : undefined}
            />
          </Row>
        ))}
        {rates.fields.length < SETTINGS_LIMITS.vatRatesMax ? (
          <AddButton onClick={() => rates.append({ rate: "" })}>
            {s.addRate}
          </AddButton>
        ) : null}
      </div>
      <Grid>
        <SelectField
          form={form}
          name="defaultVatRate"
          label={s.defaultRate}
          hint={s.defaultRateHint}
        >
          {options.map((rate) => (
            <option key={rate} value={rate}>
              {rate} {s.percent}
            </option>
          ))}
        </SelectField>
      </Grid>
    </Section>
  );
}

function CashSection({ form }: { form: SettingsForm }) {
  const { t } = useBilling();
  const s = t.settings;
  return (
    <Section title={s.cashTitle} description={s.cashText}>
      <Grid>
        <DayField
          form={form}
          name="cashAccounting.since"
          label={s.cashSince}
          hint={s.cashSinceHint}
          optional
        />
        <DayField
          form={form}
          name="cashAccounting.until"
          label={s.cashUntil}
          hint={s.cashUntilHint}
          optional
        />
        <DayField
          form={form}
          name="cashAccountingNote.from"
          label={s.noteFrom}
          hint={s.noteFromHint}
        />
      </Grid>
      <TranslatedField
        form={form}
        name="cashAccountingNote.text"
        label={s.noteText}
      />
      <Grid>
        <DayField
          form={form}
          name="inputVatOnPaymentFrom"
          label={s.inputVatFrom}
          hint={s.inputVatFromHint}
        />
      </Grid>
    </Section>
  );
}

function InvoiceSection({ form }: { form: SettingsForm }) {
  const { t, f } = useBilling();
  const s = t.settings;
  return (
    <>
      <Section title={s.invoiceTitle}>
        <Grid>
          <MoneyField
            form={form}
            name="smallInvoiceLimit"
            label={s.smallInvoiceLimit}
            hint={s.smallInvoiceLimitHint}
            placeholder={f.moneyInput(0)}
          />
          <UnitField
            form={form}
            name="paymentTermDays"
            label={s.paymentTermDays}
            hint={s.paymentTermDaysHint}
            unit={s.days}
          />
        </Grid>
      </Section>
      <Section title={s.bankTitle} description={s.bankText}>
        <Grid>
          <TextField
            form={form}
            name="bank.accountHolder"
            label={s.accountHolder}
            maxLength={140}
            autoComplete="off"
          />
          <TextField
            form={form}
            name="bank.iban"
            label={s.iban}
            maxLength={42}
            autoComplete="off"
            className="tabular"
          />
          <TextField
            form={form}
            name="bank.bic"
            label={s.bic}
            maxLength={11}
            autoComplete="off"
            className="tabular"
          />
          <TextField
            form={form}
            name="bank.bankName"
            label={s.bankName}
            maxLength={140}
            autoComplete="off"
          />
        </Grid>
      </Section>
    </>
  );
}

function TextsSection({ form }: { form: SettingsForm }) {
  const { t } = useBilling();
  const s = t.settings;
  return (
    <Section title={s.textsTitle} description={s.textsText}>
      {BILLING_TEXT_KEYS.map((key) => (
        <TranslatedField
          key={key}
          form={form}
          name={`texts.${key}`}
          label={s.textName[key]}
          multiline
        />
      ))}
    </Section>
  );
}

function RemindersSection({ form }: { form: SettingsForm }) {
  const { t, f } = useBilling();
  const s = t.settings;
  const levels = useFieldArray({ control: form.control, name: "reminders" });
  return (
    <Section title={s.remindersTitle} description={s.remindersText}>
      {levels.fields.map((field, index) => (
        <div
          key={field.id}
          role="group"
          aria-label={s.level(index + 1)}
          className="glass-inset flex flex-col gap-3 rounded-lg p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">
              {s.level(index + 1)}
            </h3>
            {levels.fields.length > 1 ? (
              <Button
                size="icon-sm"
                variant="ghost"
                icon={<Trash2 />}
                aria-label={s.removeLevel(index + 1)}
                onClick={() => levels.remove(index)}
              />
            ) : null}
          </div>
          <Grid>
            <UnitField
              form={form}
              name={`reminders.${index}.afterDays`}
              label={s.afterDays}
              unit={s.days}
            />
            <MoneyField
              form={form}
              name={`reminders.${index}.fee`}
              label={s.fee}
              placeholder={f.moneyInput(0)}
            />
            <UnitField
              form={form}
              name={`reminders.${index}.payWithinDays`}
              label={s.payWithinDays}
              unit={s.days}
            />
          </Grid>
          <TranslatedField
            form={form}
            name={`reminders.${index}.title`}
            label={s.reminderTitle}
          />
          <TranslatedField
            form={form}
            name={`reminders.${index}.text`}
            label={s.reminderText}
            multiline
          />
        </div>
      ))}
      {levels.fields.length < SETTINGS_LIMITS.remindersMax ? (
        <AddButton onClick={() => levels.append(newReminderFields())}>
          {s.addLevel}
        </AddButton>
      ) : null}
    </Section>
  );
}

function VatReturnSection({ form }: { form: SettingsForm }) {
  const { t } = useBilling();
  const s = t.settings;
  return (
    <Section title={s.vatReturnTitle}>
      <Grid>
        <SelectField form={form} name="vatReturn.interval" label={s.interval}>
          {BILLING_VAT_INTERVALS.map((interval) => (
            <option key={interval} value={interval}>
              {s.intervalName[interval]}
            </option>
          ))}
        </SelectField>
        <UnitField
          form={form}
          name="vatReturn.dueDay"
          label={s.dueDay}
          hint={s.dueDayHint}
        />
        <SelectField
          form={form}
          name="vatReturn.extensionMonths"
          label={s.extension}
        >
          {(["0", "1"] as const).map((months) => (
            <option key={months} value={months}>
              {s.extensionName[months]}
            </option>
          ))}
        </SelectField>
        <TextField
          form={form}
          name="vatReturn.remindDaysBefore"
          label={s.remindDaysBefore}
          hint={s.remindDaysBeforeHint}
          inputMode="numeric"
          autoComplete="off"
        />
        <TextField
          form={form}
          name="vatReturn.reminderEmail"
          type="email"
          label={s.reminderEmail}
          hint={s.reminderEmailHint}
          optional
          maxLength={254}
          autoComplete="off"
        />
        <TextField
          form={form}
          name="vatReturn.state"
          label={s.state}
          hint={s.stateHint}
          maxLength={2}
          autoComplete="off"
          className="uppercase"
        />
      </Grid>
    </Section>
  );
}

function ThresholdsSection({ form }: { form: SettingsForm }) {
  const { t, f } = useBilling();
  const s = t.settings;
  return (
    <Section title={s.thresholdsTitle} description={s.thresholdsText}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <MoneyField
          form={form}
          name="thresholds.turnover"
          label={s.turnover}
          placeholder={f.moneyInput(0)}
        />
        <UnitField
          form={form}
          name="thresholds.turnoverWarnPercent"
          label={s.turnoverWarn}
          unit={s.percent}
        />
        <MoneyField
          form={form}
          name="thresholds.oss"
          label={s.ossLimit}
          placeholder={f.moneyInput(0)}
        />
        <UnitField
          form={form}
          name="thresholds.ossWarnPercent"
          label={s.ossWarn}
          unit={s.percent}
        />
      </div>
    </Section>
  );
}

function OssSection({ form, manage }: { form: SettingsForm; manage: boolean }) {
  const { t } = useBilling();
  const s = t.settings;
  const rates = useFieldArray({ control: form.control, name: "oss.rates" });
  return (
    <Section title={s.ossTitle} description={s.ossText}>
      <SwitchField
        form={form}
        name="oss.active"
        label={s.ossActive}
        disabled={!manage}
      />
      <Grid>
        <DayField form={form} name="oss.since" label={s.ossSince} optional />
      </Grid>
      <Group title={s.ossRates}>
        {rates.fields.length === 0 ? (
          <p className="text-13 text-ink-subtle">{s.noCountries}</p>
        ) : null}
        {rates.fields.map((field, index) => (
          <Row
            key={field.id}
            label={`${s.country} ${index + 1}`}
            removeLabel={s.removeCountry(index + 1)}
            onRemove={() => rates.remove(index)}
          >
            <TextField
              form={form}
              name={`oss.rates.${index}.country`}
              label={s.country}
              hint={t.common.countryHint}
              maxLength={2}
              autoComplete="off"
              className="uppercase"
            />
            <RateField
              form={form}
              name={`oss.rates.${index}.standard`}
              label={s.standard}
            />
            <RateField
              form={form}
              name={`oss.rates.${index}.reduced`}
              label={s.reduced}
              hint={s.reducedHint}
              optional
            />
          </Row>
        ))}
        {rates.fields.length < SETTINGS_LIMITS.ossRatesMax ? (
          <AddButton
            onClick={() =>
              rates.append({ country: "", standard: "", reduced: "" })
            }
          >
            {s.addCountry}
          </AddButton>
        ) : null}
      </Group>
    </Section>
  );
}

/**
 * How the fee of the payment provider is treated for VAT (rule 11). The
 * rate belongs to the reverse charge only: with "No VAT" it is not shown,
 * and goes back to the API as it was saved.
 */
function FeesSection({ form }: { form: SettingsForm }) {
  const { t } = useBilling();
  const s = t.settings;
  const treatment = useWatch({
    control: form.control,
    name: "paymentFees.treatment",
  });
  const reverseCharge = treatment === "reverse_charge";
  // A rate typed and then hidden must not block the save unseen.
  useEffect(() => {
    if (!reverseCharge) form.resetField("paymentFees.vatRate");
  }, [reverseCharge, form]);
  return (
    <Section title={s.feesTitle} description={s.feesText}>
      <Grid>
        <SelectField
          form={form}
          name="paymentFees.treatment"
          label={s.treatment}
          hint={s.treatmentHint[treatment] ?? undefined}
        >
          {FEE_TREATMENTS.map((option) => (
            <option key={option} value={option}>
              {s.treatmentName[option]}
            </option>
          ))}
        </SelectField>
        {reverseCharge ? (
          <RateField
            form={form}
            name="paymentFees.vatRate"
            label={s.feeVatRate}
            hint={s.feeVatRateHint}
          />
        ) : null}
      </Grid>
    </Section>
  );
}

/** The values of `datev` that are kept by VAT rate: a row per rate. */
function RateRows({
  form,
  name,
  title,
  valueLabel,
  maxLength,
}: {
  form: SettingsForm;
  name: "datev.revenue" | "datev.inputTaxKeys" | "datev.acquisitionTaxKeys";
  title: string;
  valueLabel: string;
  maxLength: number;
}) {
  const { t } = useBilling();
  const s = t.settings;
  const rows = useFieldArray({ control: form.control, name });
  return (
    <Group title={title}>
      {rows.fields.length === 0 ? (
        <p className="text-13 text-ink-subtle">{s.noRows}</p>
      ) : null}
      {rows.fields.map((field, index) => (
        <Row
          key={field.id}
          label={`${title} ${index + 1}`}
          removeLabel={s.removeRow(index + 1)}
          onRemove={() => rows.remove(index)}
        >
          <RateField
            form={form}
            name={`${name}.${index}.rate`}
            label={s.rate}
          />
          <TextField
            form={form}
            name={`${name}.${index}.value`}
            label={valueLabel}
            maxLength={maxLength}
            autoComplete="off"
            className="tabular"
          />
        </Row>
      ))}
      <AddButton onClick={() => rows.append({ rate: "", value: "" })}>
        {s.addRow}
      </AddButton>
    </Group>
  );
}

function DatevSection({ form }: { form: SettingsForm }) {
  const { t } = useBilling();
  const s = t.settings;
  return (
    <Section title={s.datevTitle} description={s.datevText}>
      <Grid>
        <TextField
          form={form}
          name="datev.consultantNumber"
          label={s.consultantNumber}
          maxLength={7}
          autoComplete="off"
          className="tabular"
        />
        <TextField
          form={form}
          name="datev.clientNumber"
          label={s.clientNumber}
          maxLength={5}
          autoComplete="off"
          className="tabular"
        />
        <UnitField
          form={form}
          name="datev.accountLength"
          label={s.accountLength}
          hint={s.accountLengthHint}
        />
      </Grid>
      <Group title={s.accounts}>
        <Grid>
          {DATEV_ACCOUNTS.map((account) => (
            <TextField
              key={account}
              form={form}
              name={`datev.${account}`}
              label={s.accountOf[account]}
              inputMode="numeric"
              maxLength={9}
              autoComplete="off"
              className="tabular"
            />
          ))}
        </Grid>
      </Group>
      <RateRows
        form={form}
        name="datev.revenue"
        title={s.revenue}
        valueLabel={s.account}
        maxLength={9}
      />
      <RateRows
        form={form}
        name="datev.inputTaxKeys"
        title={s.inputTaxKeys}
        valueLabel={s.taxKey}
        maxLength={4}
      />
      <RateRows
        form={form}
        name="datev.acquisitionTaxKeys"
        title={s.acquisitionTaxKeys}
        valueLabel={s.taxKey}
        maxLength={4}
      />
      <Grid>
        <TextField
          form={form}
          name="datev.reverseChargeTaxKey"
          label={s.reverseChargeTaxKey}
          maxLength={4}
          autoComplete="off"
          className="tabular"
        />
      </Grid>
    </Section>
  );
}

function RetentionSection({ form }: { form: SettingsForm }) {
  const { t } = useBilling();
  const s = t.settings;
  return (
    <Section title={s.retentionTitle} description={s.retentionText}>
      <Grid>
        <UnitField
          form={form}
          name="retention.documentsYears"
          label={s.documentsYears}
          unit={s.years}
        />
        <UnitField
          form={form}
          name="retention.recordsYears"
          label={s.recordsYears}
          unit={s.years}
        />
      </Grid>
    </Section>
  );
}

function CategoriesSection({
  form,
  manage,
}: {
  form: SettingsForm;
  manage: boolean;
}) {
  const { t, language } = useBilling();
  const s = t.settings;
  const categories = useFieldArray({
    control: form.control,
    name: "categories",
  });
  return (
    <Section title={s.categoriesTitle} description={s.categoriesText}>
      {categories.fields.map((field, index) => {
        const system = SYSTEM_CATEGORIES.includes(field.key);
        const name = field.name[language] || field.key;
        return (
          <div
            key={field.id}
            role="group"
            aria-label={
              field.fresh ? s.category(index + 1) : `${name} (${field.key})`
            }
            className="glass-inset flex flex-col gap-3 rounded-lg p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              {field.fresh ? (
                <p className="text-13 font-semibold text-ink-muted">
                  {s.newCategory}
                </p>
              ) : (
                <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-mono text-13 font-semibold text-ink">
                    {field.key}
                  </span>
                  <span className="text-13 text-ink-subtle">
                    {s.typeName[field.type]}
                  </span>
                </p>
              )}
              <div className="flex items-center gap-3">
                <SwitchField
                  form={form}
                  name={`categories.${index}.active`}
                  label={s.active}
                  hint={system ? s.system : undefined}
                  disabled={!manage || system}
                />
                {field.fresh ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    icon={<Trash2 />}
                    aria-label={s.removeCategory(index + 1)}
                    onClick={() => categories.remove(index)}
                  />
                ) : null}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {field.fresh ? (
                <>
                  <TextField
                    form={form}
                    name={`categories.${index}.key`}
                    label={s.key}
                    hint={s.keyHint}
                    maxLength={40}
                    autoComplete="off"
                    className="font-mono"
                  />
                  <SelectField
                    form={form}
                    name={`categories.${index}.type`}
                    label={s.type}
                  >
                    {(["expense", "income"] as const).map((type) => (
                      <option key={type} value={type}>
                        {s.typeName[type]}
                      </option>
                    ))}
                  </SelectField>
                </>
              ) : null}
              <TextField
                form={form}
                name={`categories.${index}.name.de`}
                label={s.nameDe}
                maxLength={SETTINGS_LIMITS.textMaxLength}
                lang="de"
              />
              <TextField
                form={form}
                name={`categories.${index}.name.en`}
                label={s.nameEn}
                maxLength={SETTINGS_LIMITS.textMaxLength}
                lang="en"
              />
              <TextField
                form={form}
                name={`categories.${index}.account`}
                label={s.account}
                inputMode="numeric"
                maxLength={9}
                autoComplete="off"
                className="tabular"
              />
              <UnitField
                form={form}
                name={`categories.${index}.deductiblePercent`}
                label={s.deductible}
                unit={s.percent}
              />
            </div>
          </div>
        );
      })}
      {categories.fields.length < SETTINGS_LIMITS.categoriesMax ? (
        <AddButton onClick={() => categories.append(newCategoryFields())}>
          {s.addCategory}
        </AddButton>
      ) : null}
    </Section>
  );
}

// --- The form -------------------------------------------------------------------

function SettingsFormView({ result }: { result: BillingSettingsResult }) {
  const { t, language, rules, manage } = useBilling();
  const s = t.settings;
  const save = useSaveBillingSettings();
  const schema = useMemo(() => settingsSchema(rules, t), [rules, t]);
  const form = useZodForm(schema, {
    defaultValues: settingsFields(result.settings, language),
  });
  const defaults = useCallback(
    (settings: BillingSettings) => settingsFields(settings, language),
    [language],
  );
  // The settings changed underneath (another admin): the form follows in
  // every field that was not touched.
  useFollowRecord(form, result.settings, defaults);

  const [state, setState] = useState<SubmitState | null>(null);
  const onSubmit = form.handleSubmit(async (values) => {
    setState(null);
    try {
      const saved = await save.mutateAsync(values);
      form.reset(settingsFields(saved.settings, language));
      notify.success(s.saved);
    } catch (error) {
      if (isSessionError(error)) return;
      // The API names a wrong field by its path: it is said at that field.
      const unplaced = applyFieldErrors(
        form as unknown as UseFormReturn<SettingsInput, unknown, FieldValues>,
        error,
        settingsAliases(form.getValues(), language),
      );
      const everythingPlaced =
        Object.keys(fieldProblems(error)).length > 0 &&
        Object.keys(unplaced).length === 0;
      setState(everythingPlaced ? null : { error, unplaced });
    }
  });
  const dirty = form.formState.isDirty;

  return (
    <>
      {result.companyMissing.length > 0 ? (
        <Alert
          tone="warning"
          title={s.companyMissingTitle}
          actions={
            <Button asChild size="sm" variant="secondary">
              <Link href={routes.settingsCompany}>{s.openCompany}</Link>
            </Button>
          }
        >
          <p>{s.companyMissingText}</p>
          <ul className="mt-1 list-disc pl-4">
            {result.companyMissing.map((detail) => (
              <li key={detail}>{s.companyDetail[detail] ?? detail}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {result.archiveEnabled ? null : (
        <Alert tone="warning" title={s.archiveOffTitle}>
          {s.archiveOffText}
        </Alert>
      )}
      <ReadOnlyNote />

      <form onSubmit={onSubmit} noValidate aria-label={s.formLabel}>
        {/* Without `billing.manage` every control is switched off at once. */}
        <fieldset disabled={!manage} className="flex min-w-0 flex-col gap-4">
          <VatSection form={form} />
          <CashSection form={form} />
          <InvoiceSection form={form} />
          <TextsSection form={form} />
          <RemindersSection form={form} />
          <VatReturnSection form={form} />
          <ThresholdsSection form={form} />
          <OssSection form={form} manage={manage} />
          <FeesSection form={form} />
          <DatevSection form={form} />
          <RetentionSection form={form} />
          <CategoriesSection form={form} manage={manage} />
        </fieldset>

        <FormError state={state} className="mt-4" />
        {manage ? (
          <div className="sticky bottom-0 z-10 -mx-4 mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-glass-line bg-glass px-4 pt-3 pb-safe backdrop-blur-xl sm:mx-0 sm:px-0 sm:pb-3">
            <p className="text-13 text-ink-muted" aria-live="polite">
              {dirty ? t.common.unsaved : null}
            </p>
            <ActionButton
              permission="billing.manage"
              type="submit"
              variant="primary"
              size="lg"
              loading={form.formState.isSubmitting}
            >
              {t.common.saveChanges}
            </ActionButton>
          </div>
        ) : null}
      </form>
      <UnsavedGuard when={manage && dirty} text={t.common.leave} />
    </>
  );
}

/**
 * The settings of billing (40; billing.md, section 2), in groups. One save
 * sends the whole object; a field the API refuses is named at its place.
 * Without `billing.manage` everything can be read and nothing changed.
 */
export function BillingSettingsView() {
  const { t } = useBilling();
  const query = useBillingSettingsRecord();
  return (
    <>
      <PageHeader
        title={t.settings.title}
        description={t.settings.description}
      />
      <PageBody>
        <RecordState query={query} />
        {query.data ? <SettingsFormView result={query.data} /> : null}
      </PageBody>
    </>
  );
}
