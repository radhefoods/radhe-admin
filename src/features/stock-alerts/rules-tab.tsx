"use client";

import { SwitchField, UnitField } from "@/components/form/fields";
import { useSubmit, useZodForm } from "@/components/form/form";
import { Button } from "@/components/ui/button";
import { Alert, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { useFollowSaved } from "@/features/settings/queries";
import {
  SettingRow,
  SettingsFormCard,
} from "@/features/settings/settings-card";
import { errorMessage } from "@/lib/api/error-text";
import { STOCK_ALERT_RULES, type StockAlertSettings } from "@/lib/api/types";
import { pageFailed } from "@/lib/query/page-state";
import { useSaveStockAlertSettings, useStockAlertSettings } from "./queries";
import {
  expiryMeaning,
  perUnitMeaning,
  settingsDefaults,
  stockAlertSettingsSchema,
  toSettings,
} from "./settings-schema";

const max = (value: number) => value.toLocaleString("en");

function RulesForm({ saved }: { saved: StockAlertSettings }) {
  const defaults = settingsDefaults(saved);
  const form = useZodForm(stockAlertSettingsSchema, {
    defaultValues: defaults,
  });
  useFollowSaved(form, defaults);
  const save = useSaveStockAlertSettings();
  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    const result = await save.mutateAsync(toSettings(values));
    form.reset(settingsDefaults(result));
    notify.success(
      "Rules saved",
      result.enabled
        ? "Customers can ask, and the emails follow these rules."
        : "Back-in-stock emails are off: customers cannot ask, nothing is sent.",
    );
  });
  const values = form.watch();

  return (
    <SettingsFormCard
      title="Rules of the back-in-stock emails"
      description="When customers can ask, and when and to how many the email goes out. All six rules are saved at once."
      onSubmit={onSubmit}
      state={state}
      pending={pending}
      dirty={form.formState.isDirty}
      saveLabel="Save the rules"
      permission="notifications.manage"
      className="max-w-4xl"
    >
      <SettingRow explanation="Off: the shop offers no “Notify me”, and nothing is sent. Requests that wait are kept and go on when it is switched on again.">
        <SwitchField
          form={form}
          name="enabled"
          label="Customers can ask to be told"
          hint="The shop shows “Notify me” on a pack size that cannot be ordered."
        />
      </SettingRow>

      <SettingRow explanation="Every five minutes the shop looks for pack sizes that are back, whatever brought the stock back. Off: nothing goes out by itself; tell the customers of a pack size with “Notify now”.">
        <SwitchField
          form={form}
          name="automatic"
          label="Send by themselves when a pack size is back"
        />
      </SettingRow>

      <SettingRow explanation="A visitor gets one email with a link, and the request counts once the link is used. Signed-in customers never confirm: their account proves the address.">
        <div className="flex flex-col gap-3">
          <SwitchField
            form={form}
            name="guestConfirmation"
            label="Visitors confirm their address first"
          />
          {values.guestConfirmation ? null : (
            <Alert tone="warning" title="Anybody can enter anybody's address">
              Without the confirmation a visitor&apos;s request counts at once,
              and the email goes to an address nobody proved to be theirs.
            </Alert>
          )}
        </div>
      </SettingRow>

      <SettingRow explanation="A pack size counts as back once it can be ordered and has at least this many units. “Notify now” needs only one.">
        <UnitField
          form={form}
          name="minStock"
          label="Stock from which customers are told"
          unit="units"
          hint={`${STOCK_ALERT_RULES.minStockMin} to ${max(STOCK_ALERT_RULES.minStockMax)}.`}
        />
      </SettingRow>

      <SettingRow
        explanation={
          perUnitMeaning(values.perUnit) ??
          "So that a handful of units does not send a hundred customers to a product that is gone again when they arrive."
        }
      >
        <UnitField
          form={form}
          name="perUnit"
          label="Emails per unit in stock"
          unit="per unit"
          hint={`0 to ${max(STOCK_ALERT_RULES.perUnitMax)}. 0: everybody at once.`}
        />
      </SettingRow>

      <SettingRow
        explanation={
          expiryMeaning(values.expireAfterDays) ??
          "A request that waited this long is closed as expired."
        }
      >
        <UnitField
          form={form}
          name="expireAfterDays"
          label="A waiting request lapses after"
          unit="days"
          hint={`0 to ${max(STOCK_ALERT_RULES.expireAfterDaysMax)}. 0: never.`}
        />
      </SettingRow>
    </SettingsFormCard>
  );
}

/** The rules (`GET` / `PUT /stock-alerts/settings`), one form. */
export function RulesTab() {
  const settings = useStockAlertSettings();
  if (pageFailed(settings)) {
    return (
      <Alert
        tone="danger"
        title="The rules could not be loaded"
        actions={
          <Button onClick={() => void settings.refetch()}>Try again</Button>
        }
      >
        {errorMessage(settings.error)}
      </Alert>
    );
  }
  if (!settings.data)
    return <Skeleton className="h-[34rem] max-w-4xl rounded-lg" />;
  return <RulesForm saved={settings.data} />;
}
