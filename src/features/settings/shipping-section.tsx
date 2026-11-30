"use client";

import { Plus, X } from "lucide-react";
import Link from "next/link";
import {
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  Controller,
  useFieldArray,
  useWatch,
  type FieldPath,
} from "react-hook-form";
import {
  MoneyField,
  SwitchField,
  UnitField,
  UnsavedGuard,
} from "@/components/form/fields";
import { fieldMessage, useSubmit, useZodForm } from "@/components/form/form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RadioGroup, RadioItem } from "@/components/ui/controls";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import {
  previewRules,
  useShippingWeightSummary,
} from "@/features/shipping/queries";
import {
  OVERWEIGHT_LABEL,
  OVERWEIGHT_MEANING,
  OVERWEIGHT_RULES,
  boxCapacity,
  countryName,
  readRules,
  shippingAliases,
  shippingDefaults,
  shippingSchema,
  textFieldProblems,
  thresholdText,
  tierTexts,
  type ShippingFormValues,
} from "@/features/shipping/rules";
import {
  ShippingExamples,
  ShippingTrial,
} from "@/features/shipping/shipping-trial";
import { estimatedText, overweightText } from "@/features/shipping/words";
import { SHIPPING_LIMITS, type ShippingSettings } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { formatMoney, parseEuros } from "@/lib/format/money";
import { formatWeight } from "@/lib/format/weight";
import { useDebounced } from "@/lib/hooks/use-debounced";
import { routes, withQuery } from "@/lib/routes";
import { useFollowSaved, useSaveShipping } from "./queries";
import { SettingRow, SettingsFormCard } from "./settings-card";
import { useCurrentSettings } from "./settings-frame";

// Settings → Shipping rules (documentation, 34): delivery priced by the
// boxes an order needs, with one free box every time the goods reach a
// value again. Off until an admin switches it on; while it is off the
// flat fee of the page "Delivery fee" is charged. The page never works
// out a fee itself: the calculator of the API does.

/** The fields of the form a refusal of the API can be shown at. */
const FORM_FIELDS = new Set([
  "enabled",
  "freeThreshold",
  "maxBoxWeight",
  "boxTareWeight",
  "tiers",
  "aboveFee",
  "packagingPercent",
  "defaultWeight",
  "overweight",
]);

/** A group of fields of the form under its own heading. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4 border-t border-line pt-5">
      <legend className="sr-only">{title}</legend>
      <p aria-hidden="true" className="text-sm font-semibold text-ink">
        {title}
      </p>
      {children}
    </fieldset>
  );
}

function AmountInput({
  label,
  error,
  errorId,
  ...input
}: {
  label: string;
  error: string | null;
  errorId: string;
} & ComponentProps<"input">) {
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-subtle"
      >
        €
      </span>
      <Input
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0.00"
        className="pl-7 tabular"
        {...input}
      />
    </div>
  );
}

/**
 * How many pack sizes have no shipping weight and how many are heavier
 * than a box (`GET /shipping/weights?limit=1`). Warnings only: neither
 * blocks the switch. Asked only with the right to read the catalogue.
 */
function WeightsNotice() {
  const summary = useShippingWeightSummary().data;
  if (!summary) return null;
  if (summary.estimated === 0 && summary.overweight === 0) {
    return summary.total > 0 ? (
      <p className="text-13 text-ink-muted">
        Every pack size has a shipping weight on record, and none is heavier
        than a box.
      </p>
    ) : null;
  }
  return (
    <Alert
      tone="warning"
      title="Shipping weights of the catalogue"
      actions={
        <Button asChild size="sm">
          <Link
            href={withQuery(routes.shippingWeights, {
              state: summary.estimated > 0 ? "missing" : "overweight",
            })}
          >
            Open the shipping weights
          </Link>
        </Button>
      }
    >
      <ul className="flex list-disc flex-col gap-0.5 pl-4">
        {summary.estimated > 0 ? (
          <li>{estimatedText(summary.estimated)}</li>
        ) : null}
        {summary.overweight > 0 ? (
          <li>{overweightText(summary.overweight)}</li>
        ) : null}
      </ul>
      <p className="mt-1">Neither stops the switch from being used.</p>
    </Alert>
  );
}

function ShippingForm({ saved }: { saved: ShippingSettings }) {
  const can = useCan();
  const manage = can("settings.manage");
  const defaults = shippingDefaults(saved);
  const form = useZodForm(shippingSchema, { defaultValues: defaults });
  useFollowSaved(form, defaults);
  const rows = useFieldArray({ control: form.control, name: "tiers" });
  const save = useSaveShipping();
  const weights = useShippingWeightSummary().data;
  const id = useId();
  /** A change of the switch waits here for the confirmation. */
  const [confirming, setConfirming] = useState<ShippingSettings | null>(null);
  const confirmed = useRef(false);
  /** What the API refused in words that belong to no field of the form. */
  const [refused, setRefused] = useState<string[]>([]);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [
    enabled,
    noFreeDelivery,
    freeThreshold,
    maxBoxWeight,
    boxTareWeight,
    tiers,
    aboveFee,
    packagingPercent,
    defaultWeight,
    overweight,
  ] = useWatch({
    control: form.control,
    name: [
      "enabled",
      "noFreeDelivery",
      "freeThreshold",
      "maxBoxWeight",
      "boxTareWeight",
      "tiers",
      "aboveFee",
      "packagingPercent",
      "defaultWeight",
      "overweight",
    ],
  });
  const values: ShippingFormValues = {
    enabled,
    noFreeDelivery,
    freeThreshold,
    maxBoxWeight,
    boxTareWeight,
    tiers,
    aboveFee,
    packagingPercent,
    defaultWeight,
    overweight,
  };
  /** The rules as they are typed right now, or `null` while they are not complete. */
  const typed = readRules(values, saved.countries).rules;
  // The calculator follows what is typed, a moment after the typing stops.
  // Whether the rules are switched on does not count for it.
  const settled = useDebounced(
    typed ? JSON.stringify(previewRules(typed)) : null,
    700,
  );
  const trialRules = useMemo(
    () => (settled ? (JSON.parse(settled) as ShippingSettings) : null),
    [settled],
  );

  const aliases = useMemo(
    () => shippingAliases(rows.fields.length),
    [rows.fields.length],
  );

  /** A refusal whose `details` are texts ("field: message"): shown at its field. */
  function placeTexts(error: unknown): boolean {
    const entries = Object.entries(textFieldProblems(error));
    if (entries.length === 0) return false;
    const loose: string[] = [];
    let focused = false;
    for (const [field, messages] of entries) {
      const name = aliases[field] ?? field;
      if (FORM_FIELDS.has(name) || /^tiers\.\d+\.(upTo|fee)$/.test(name)) {
        form.setError(
          name as FieldPath<ShippingFormValues>,
          { type: "server", message: messages.join(" ") },
          { shouldFocus: !focused },
        );
        focused = true;
      } else loose.push(...messages);
    }
    setRefused(loose);
    return true;
  }

  const { onSubmit, state, pending } = useSubmit(
    form,
    async () => {
      setRefused([]);
      const { rules } = readRules(form.getValues(), saved.countries);
      if (!rules) return;
      // Switching it on or off changes what every cart pays: asked first.
      if (rules.enabled !== saved.enabled && !confirmed.current) {
        setConfirming(rules);
        return;
      }
      confirmed.current = false;
      try {
        // The whole document, every time (34).
        const result = await save.mutateAsync(rules);
        form.reset(shippingDefaults(result.shipping));
        notify.success(
          "Shipping rules saved",
          result.shipping.enabled
            ? "Carts and new orders are priced by the box from now on."
            : "Box-based shipping is off: the flat delivery fee is charged. The rules stay saved.",
        );
      } catch (error) {
        if (placeTexts(error)) return;
        throw error;
      }
    },
    { aliases },
  );

  const capacity = boxCapacity(maxBoxWeight, boxTareWeight);
  const threshold = noFreeDelivery ? null : parseEuros(freeThreshold);
  const highest = tiers.reduce<number | null>((max, row) => {
    const upTo = parseEuros(row.upTo);
    return upTo !== null && (max === null || upTo > max) ? upTo : max;
  }, null);
  const tiersError = form.formState.errors.tiers;
  const tiersMessage =
    typeof tiersError?.message === "string"
      ? tiersError.message
      : typeof tiersError?.root?.message === "string"
        ? tiersError.root.message
        : null;
  const aboveError = fieldMessage(form, "aboveFee");
  const advancedHasError = Boolean(
    form.formState.errors.packagingPercent ||
    form.formState.errors.defaultWeight ||
    form.formState.errors.overweight,
  );
  const tierCount = rows.fields.length + 1;

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,42rem)_minmax(0,1fr)]">
      <SettingsFormCard
        title="Shipping rules"
        description="Delivery priced by the boxes an order needs: every time the goods reach a value again, one more box is delivered free, and every other box costs a fee. Amounts with VAT."
        onSubmit={onSubmit}
        state={state}
        pending={pending || save.isPending}
        dirty={form.formState.isDirty}
        saveLabel="Save the shipping rules"
      >
        <UnsavedGuard when={form.formState.isDirty} />
        <SwitchField
          form={form}
          name="enabled"
          label="Box-based shipping"
          disabled={!manage}
          hint={
            <>
              On: delivery is priced by the box, with the rules below. Off: the
              flat fee of the page{" "}
              <Link
                href={routes.settingsDeliveryFee}
                className="font-medium text-accent-text hover:underline"
              >
                Delivery fee
              </Link>{" "}
              is charged, and the rules stay saved for later.
            </>
          }
        />
        <WeightsNotice />

        <Group title="Free delivery">
          <SettingRow
            explanation={
              threshold === null && !noFreeDelivery
                ? "Every time the goods of an order reach this value again, the delivery of one more box is free."
                : thresholdText(threshold)
            }
          >
            <MoneyField
              form={form}
              name="freeThreshold"
              label="Goods value per free box"
              required={!noFreeDelivery}
              disabled={noFreeDelivery}
              hint="What the customer pays for the goods, VAT included."
            />
          </SettingRow>
          <SwitchField
            form={form}
            name="noFreeDelivery"
            label="No free delivery by order value"
            disabled={!manage}
            hint="On: no box is ever free by the value of the goods. A free-delivery discount code still makes an order free."
          />
        </Group>

        <Group title="Box">
          <div className="grid gap-4 sm:grid-cols-2">
            <UnitField
              form={form}
              name="maxBoxWeight"
              label="Maximum weight per box"
              unit="kg"
              decimal
              required
              hint="What one box may weigh, its packaging included."
            />
            <UnitField
              form={form}
              name="boxTareWeight"
              label="Weight of the empty box"
              unit="kg"
              decimal
              required
              hint="The carton with its filling. 0 for none."
            />
          </div>
          <p
            aria-live="polite"
            className="glass-inset rounded-lg px-3 py-2.5 text-sm text-ink"
          >
            {capacity !== null ? (
              <>
                A box holds{" "}
                <span className="font-semibold">{formatWeight(capacity)}</span>{" "}
                of goods.
              </>
            ) : (
              <span className="text-ink-muted">
                What a box holds follows once the two weights fit together.
              </span>
            )}
          </p>
        </Group>

        <Group title="Fee per paid box">
          <div className="flex flex-col gap-2">
            <div
              aria-hidden="true"
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_34px] gap-3 text-13 font-medium text-ink"
            >
              <span>Goods up to</span>
              <span>Fee per paid box</span>
              <span />
            </div>
            <ol className="flex flex-col gap-2">
              {rows.fields.map((row, index) => {
                const upToError = fieldMessage(form, `tiers.${index}.upTo`);
                const feeError = fieldMessage(form, `tiers.${index}.fee`);
                const upToErrorId = `${id}-${index}-upto`;
                const feeErrorId = `${id}-${index}-fee`;
                return (
                  <li key={row.id} className="flex flex-col gap-1">
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_34px] items-center gap-3">
                      <AmountInput
                        label={`Tier ${index + 1}: goods up to`}
                        error={upToError}
                        errorId={upToErrorId}
                        {...form.register(`tiers.${index}.upTo`)}
                      />
                      <AmountInput
                        label={`Tier ${index + 1}: fee per paid box`}
                        error={feeError}
                        errorId={feeErrorId}
                        {...form.register(`tiers.${index}.fee`)}
                      />
                      {manage ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove tier ${index + 1}`}
                          onClick={() => rows.remove(index)}
                        >
                          <X />
                        </Button>
                      ) : (
                        <span />
                      )}
                    </div>
                    {upToError ? (
                      <p id={upToErrorId} className="text-13 text-danger-fg">
                        {upToError}
                      </p>
                    ) : null}
                    {feeError ? (
                      <p id={feeErrorId} className="text-13 text-danger-fg">
                        Fee: {feeError}
                      </p>
                    ) : null}
                  </li>
                );
              })}
              {/* The tier without an upper limit: every value above the others. It cannot be removed. */}
              <li className="flex flex-col gap-1">
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_34px] items-center gap-3">
                  <span className="text-sm text-ink">
                    {highest === null
                      ? "Every order"
                      : `Goods above ${formatMoney(highest)}`}
                  </span>
                  <AmountInput
                    label={
                      highest === null
                        ? "Every order: fee per paid box"
                        : "Goods above: fee per paid box"
                    }
                    error={aboveError}
                    errorId={`${id}-above`}
                    {...form.register("aboveFee")}
                  />
                  <span />
                </div>
                {aboveError ? (
                  <p id={`${id}-above`} className="text-13 text-danger-fg">
                    Fee: {aboveError}
                  </p>
                ) : null}
              </li>
            </ol>
            {tiersMessage ? (
              <p role="alert" className="text-13 text-danger-fg">
                {tiersMessage}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-13 text-ink-subtle">
                {tierCount} of {SHIPPING_LIMITS.tiersMax} tiers. A tier includes
                its upper value; a fee of €0.00 is a free box.
              </p>
              {manage ? (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Plus />}
                  disabled={tierCount >= SHIPPING_LIMITS.tiersMax}
                  onClick={() =>
                    rows.append({ upTo: "", fee: "" }, { shouldFocus: true })
                  }
                >
                  Add a tier
                </Button>
              ) : null}
            </div>
            {typed ? (
              <ul
                aria-label="The tiers in words"
                className="flex list-disc flex-col gap-0.5 pl-4 text-13 text-ink-muted"
              >
                {tierTexts(typed.feeTiers).map((sentence) => (
                  <li key={sentence}>{sentence}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </Group>

        <details
          open={advancedOpen || advancedHasError}
          onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
          className="border-t border-line pt-4"
        >
          <summary className="cursor-pointer text-sm font-semibold text-ink select-none">
            Advanced
          </summary>
          <div className="mt-4 flex flex-col gap-5">
            <SettingRow explanation="For a pack size without a shipping weight: its stated pack size plus this percentage for its packaging, rounded up to the gram. With 5 %, a pack of 1 kg counts as 1.05 kg.">
              <UnitField
                form={form}
                name="packagingPercent"
                label="Packaging allowance"
                unit="%"
                decimal
                required
                hint="0 to 100, two decimals."
              />
            </SettingRow>
            <SettingRow explanation="For a pack size sold by the piece without a shipping weight: what one pack is taken to weigh, whatever the number of pieces.">
              <UnitField
                form={form}
                name="defaultWeight"
                label="Weight of a pack sold by the piece"
                unit="kg"
                decimal
                required
              />
            </SettingRow>
            <div className="flex flex-col gap-2">
              <p
                id={`${id}-overweight`}
                className="text-13 font-medium text-ink"
              >
                A pack heavier than a box may be
              </p>
              <Controller
                control={form.control}
                name="overweight"
                render={({ field }) => (
                  <RadioGroup
                    aria-labelledby={`${id}-overweight`}
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={!manage}
                    className="gap-3"
                  >
                    {OVERWEIGHT_RULES.map((rule) => (
                      <div key={rule} className="flex items-start gap-2.5">
                        <RadioItem
                          id={`${id}-${rule}`}
                          value={rule}
                          aria-describedby={`${id}-${rule}-hint`}
                          className="mt-0.5"
                        />
                        <div className="flex min-w-0 flex-col">
                          <label
                            htmlFor={`${id}-${rule}`}
                            className="text-sm font-medium text-ink"
                          >
                            {OVERWEIGHT_LABEL[rule]}
                          </label>
                          <p
                            id={`${id}-${rule}-hint`}
                            className="text-13 text-ink-muted"
                          >
                            {OVERWEIGHT_MEANING[rule]}
                          </p>
                        </div>
                      </div>
                    ))}
                  </RadioGroup>
                )}
              />
            </div>
            <dl className="flex flex-col gap-0.5">
              <dt className="text-13 font-medium text-ink">
                Delivery countries
              </dt>
              <dd className="text-sm text-ink">
                {saved.countries.map(countryName).join(", ")}
              </dd>
              <dd className="text-13 text-ink-subtle">
                Only Germany can be chosen today.
              </dd>
            </dl>
          </div>
        </details>

        {refused.length > 0 ? (
          <Alert tone="danger" title="The API did not accept the rules">
            <ul className="list-disc pl-4">
              {refused.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <ul className="flex list-disc flex-col gap-1 border-t border-line pt-4 pl-4 text-13 text-ink-muted">
          <li>
            A change counts for carts and new orders from the next request.
            Orders that are placed keep the fee, the boxes and the rules they
            were placed with.
          </li>
          <li>
            The value of the goods is what the customer pays for them after a
            discount code and redeemed coins, VAT included.
          </li>
          <li>
            Packs are never divided: the boxes are counted by packing the packs,
            the heaviest first.
          </li>
          <li>
            What every pack size weighs is entered on the page{" "}
            {can("catalog.read") ? (
              <Link
                href={routes.shippingWeights}
                className="font-medium text-accent-text hover:underline"
              >
                Shipping weights
              </Link>
            ) : (
              <>Shipping weights</>
            )}
            {weights && weights.estimated > 0
              ? ` (${weights.estimated.toLocaleString("en")} without a weight)`
              : ""}
            .
          </li>
        </ul>
      </SettingsFormCard>

      <div className="flex min-w-0 flex-col gap-6">
        <ShippingTrial rules={trialRules} />
        <ShippingExamples rules={trialRules} />
      </div>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        title={
          confirming?.enabled
            ? "Switch box-based shipping on?"
            : "Switch box-based shipping off?"
        }
        description={
          confirming?.enabled
            ? "From the next request every cart is priced by the boxes it needs, with the rules of this form. Orders that are placed keep their fee. Until the website shows the boxes, a customer whose cart needs a second box sees the right fee without an explanation."
            : "From the next request every cart is charged the flat delivery fee again. The rules stay saved, and orders that are placed keep their fee."
        }
        facts={
          confirming?.enabled
            ? [
                {
                  label: "One box free per",
                  value:
                    confirming.freeThresholdPerBox === null
                      ? "Never by value"
                      : formatMoney(confirming.freeThresholdPerBox),
                },
                {
                  label: "A box may weigh",
                  value: formatWeight(confirming.maxBoxWeight),
                },
                ...(weights
                  ? [
                      {
                        label: "Pack sizes without a shipping weight",
                        value: weights.estimated.toLocaleString("en"),
                      },
                      {
                        label: "Pack sizes heavier than a box",
                        value: weights.overweight.toLocaleString("en"),
                      },
                    ]
                  : []),
              ]
            : []
        }
        confirmLabel={
          confirming?.enabled ? "Save and switch on" : "Save and switch off"
        }
        onConfirm={async () => {
          // The same way a save goes, so a refusal lands on the form.
          confirmed.current = true;
          try {
            await onSubmit();
          } finally {
            confirmed.current = false;
          }
        }}
      />
    </div>
  );
}

/**
 * Settings → Shipping rules (34). A group of `GET /settings`:
 * `settings.read` to see it, `settings.manage` to save.
 */
export function ShippingSection() {
  const settings = useCurrentSettings();
  if (!settings) return null;
  if (!settings.shipping) {
    // An API from before 2026-11-20 has no such group.
    return (
      <Alert
        tone="info"
        title="The API does not offer box-based shipping yet"
        className="max-w-3xl"
      >
        The settings it answered have no shipping rules. Once the API is up to
        date they can be set here; until then the flat delivery fee is charged.
      </Alert>
    );
  }
  return <ShippingForm saved={settings.shipping} />;
}
