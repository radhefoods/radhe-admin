"use client";

import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { SwitchField, UnitField, UnsavedGuard } from "@/components/form/fields";
import { useSubmit, useZodForm } from "@/components/form/form";
import { RequirePermission } from "@/components/domain/permission";
import { Button } from "@/components/ui/button";
import { Alert, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { useCartSettings, useSaveCartSettings } from "@/features/carts/queries";
import { describeError } from "@/lib/api/error-text";
import { fieldProblems, hasErrorCode } from "@/lib/api/errors";
import type { ShoppingCartSettings } from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { zInt } from "@/lib/validation";
import { useFollowSaved } from "./queries";
import { SettingRow, SettingsFormCard } from "./settings-card";

/** The limits of the API (47). Whether the periods fit each other, the API says. */
export const cartSettingsSchema = z.object({
  enabled: z.boolean(),
  inactiveAfterMinutes: zInt({ min: 5, max: 1440 }),
  abandonedAfterHours: zInt({ min: 1, max: 720 }),
  retentionDays: zInt({ min: 7, max: 730 }),
});

export function cartSettingsDefaults(saved: ShoppingCartSettings) {
  return {
    enabled: saved.enabled,
    inactiveAfterMinutes: String(saved.inactiveAfterMinutes),
    abandonedAfterHours: String(saved.abandonedAfterHours),
    retentionDays: String(saved.retentionDays),
  };
}

function ShoppingCartsForm({ saved }: { saved: ShoppingCartSettings }) {
  const defaults = cartSettingsDefaults(saved);
  const form = useZodForm(cartSettingsSchema, { defaultValues: defaults });
  useFollowSaved(form, defaults);
  const save = useSaveCartSettings();
  /** What the API said when the periods contradict each other. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    setRefusal(null);
    try {
      const { shoppingCarts } = await save.mutateAsync(values);
      form.reset(cartSettingsDefaults(shoppingCarts));
      notify.success(
        "Shopping carts saved",
        "The periods count from now on, for every cart.",
      );
    } catch (error) {
      // The API names the rule that was broken: show its sentence.
      if (
        hasErrorCode(error, "VALIDATION_FAILED") &&
        Object.keys(fieldProblems(error)).length === 0 &&
        error.message
      ) {
        setRefusal(error.message);
        return;
      }
      throw error;
    }
  });

  return (
    <SettingsFormCard
      title="Shopping carts"
      description={
        <>
          The shop records every cart, from its first product to its paid order.
          These periods decide what a cart counts as in{" "}
          <Link
            href={routes.carts}
            className="font-medium text-link hover:underline"
          >
            Shopping Carts
          </Link>
          .
        </>
      }
      onSubmit={onSubmit}
      state={state}
      pending={pending}
      dirty={form.formState.isDirty}
      saveLabel="Save the shopping carts"
      className="max-w-3xl"
    >
      <UnsavedGuard when={form.formState.isDirty} />
      <SettingRow explanation="Off: no cart is recorded any more. What is recorded stays until its time is up.">
        <SwitchField
          form={form}
          name="enabled"
          label="Record the carts of the shop"
        />
      </SettingRow>
      <SettingRow explanation="A cart that did not change for this long is inactive: nobody is shopping in it right now.">
        <UnitField
          form={form}
          name="inactiveAfterMinutes"
          label="Inactive after"
          unit="min"
          required
          hint="5 to 1,440 minutes."
        />
      </SettingRow>
      <SettingRow explanation="A cart with something in it that did not change for this long, and was never paid, is abandoned. It must be longer than the inactivity period.">
        <UnitField
          form={form}
          name="abandonedAfterHours"
          label="Abandoned after"
          unit="hours"
          required
          hint="1 to 720 hours."
        />
      </SettingRow>
      <SettingRow explanation="The record of a cart is deleted this many days after its last change. It must be longer than the abandonment period.">
        <UnitField
          form={form}
          name="retentionDays"
          label="Keep the records for"
          unit="days"
          required
          hint="7 to 730 days."
        />
      </SettingRow>
      {refusal ? (
        <Alert tone="danger" title="The periods do not fit each other">
          {refusal}
        </Alert>
      ) : null}
      <p className="border-t border-line pt-4 text-13 text-ink-muted">
        The periods count from the moment they are saved, for every cart: the
        lists show at once what the carts count as under the new periods.
      </p>
    </SettingsFormCard>
  );
}

/**
 * Settings → Shopping carts (47): the switch and the three periods of the
 * module. Reading needs `carts.read`, saving `settings.manage`.
 */
export function ShoppingCartsSection() {
  const settings = useCartSettings();
  let body;
  if (settings.data) {
    body = <ShoppingCartsForm saved={settings.data} />;
  } else if (settings.isError) {
    const notice = describeError(settings.error);
    body = (
      <Alert
        tone="danger"
        title="The periods of the shopping carts could not be loaded"
        actions={
          <Button onClick={() => void settings.refetch()}>Try again</Button>
        }
      >
        {notice.message}
        {notice.requestId ? (
          <span className="mt-1 block font-mono text-2xs break-all">
            {notice.technical} · Request {notice.requestId}
          </span>
        ) : null}
      </Alert>
    );
  } else {
    body = (
      <div className="flex max-w-3xl flex-col gap-4" aria-busy="true">
        <span className="sr-only" role="status">
          Loading the periods of the shopping carts
        </span>
        <Skeleton className="h-80 rounded-lg" />
      </div>
    );
  }
  return <RequirePermission permission="carts.read">{body}</RequirePermission>;
}
