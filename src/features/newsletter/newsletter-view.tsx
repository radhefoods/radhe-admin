"use client";

import { useId } from "react";
import { RequirePermission } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/controls";
import { Alert, Card, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/error-text";
import type { NewsletterSettings, NewsletterSummary } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { plural } from "@/lib/format/names";
import { pageFailed } from "@/lib/query/page-state";
import {
  useNewsletterSettings,
  useNewsletterSummary,
  useSaveNewsletterSettings,
} from "./queries";
import { sourcesText, summaryText } from "./rules";
import { SubscribersList } from "./subscribers-list";

const count = (value: number) => value.toLocaleString("en");

const tile =
  "flex min-h-[5.25rem] flex-col justify-center gap-1.5 px-4 py-3.5 sm:px-5";

/**
 * Who gets the announcements (`GET /newsletter/summary`): the sentence, and
 * under it, quieter, the same people by subscription source and how many
 * addresses unsubscribed. Every number is the API's.
 */
function Summary({ summary }: { summary: NewsletterSummary }) {
  const text = summaryText(summary);
  return (
    <Card aria-label="Who gets your announcements" className={tile}>
      <p className="text-sm text-ink-muted">
        <span className="text-base font-semibold text-ink">
          <span className="font-display text-xl leading-none tabular">
            {count(summary.recipients)}
          </span>{" "}
          {text.reach}
        </span>
        : {text.parts}
      </p>
      <p className="text-13 text-ink-subtle tabular">
        {summary.sources ? `${sourcesText(summary.sources)}. ` : null}
        {plural(summary.subscribers.unsubscribed, "address", "addresses")}{" "}
        without an account unsubscribed.
      </p>
    </Card>
  );
}

/**
 * The switch of the sign-up (`GET` / `PUT /newsletter/settings`). It saves
 * at once: the setting is this one value.
 */
function SignUpSwitch({ settings }: { settings: NewsletterSettings }) {
  const id = useId();
  const can = useCan();
  const save = useSaveNewsletterSettings();
  return (
    <Card aria-label="The sign-up in the shop" className={tile}>
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          Newsletter sign-up in the shop
        </label>
        <span className="flex shrink-0 items-center gap-2 text-13 text-ink-muted">
          <span aria-hidden="true">{settings.enabled ? "On" : "Off"}</span>
          <Switch
            id={id}
            checked={settings.enabled}
            disabled={!can("notifications.manage") || save.isPending}
            onCheckedChange={(enabled) =>
              save.mutate(
                { enabled },
                {
                  onSuccess: (saved) =>
                    notify.success(
                      saved.enabled
                        ? "Sign-up switched on"
                        : "Sign-up switched off",
                      saved.enabled
                        ? "The shop shows the field again."
                        : "The field disappears from the shop. Subscribers stay subscribed.",
                    ),
                  onError: (error) => notify.error(error),
                },
              )
            }
          />
        </span>
      </div>
      <p className="text-13 text-ink-muted">
        Off: the field disappears from the shop. Subscribers stay subscribed and
        keep getting announcements.
      </p>
    </Card>
  );
}

/**
 * The newsletter (41): how many get the announcements, the switch of the
 * sign-up in the shop, and everybody who said yes: the addresses that
 * signed up without an account, and the customers. Reading needs `notifications.read`, the switch, "Unsubscribe"
 * and "Delete" need `notifications.manage`.
 */
export function NewsletterView() {
  const settings = useNewsletterSettings();
  const summary = useNewsletterSummary();
  // The switch is the setting itself; the summary repeats it.
  const enabled = settings.data?.enabled ?? summary.data?.enabled;

  return (
    <RequirePermission permission="notifications.read">
      <PageHeader
        title="Newsletter"
        description="A visitor signs up in the footer of the shop with an email address and is subscribed at once: no account, no confirmation email. These addresses get your announcements, as the customers do who switched the news on. The list holds both."
      />
      <PageBody className="gap-4">
        {enabled === false ? (
          <Alert tone="warning" title="The sign-up is switched off.">
            The shop shows no field for the newsletter, and nobody new can sign
            up.
          </Alert>
        ) : null}

        <div className="grid gap-3 lg:grid-cols-2">
          {pageFailed(summary) ? (
            <Alert
              tone="danger"
              title="The counts could not be loaded"
              actions={
                <Button onClick={() => void summary.refetch()}>
                  Try again
                </Button>
              }
            >
              {errorMessage(summary.error)}
            </Alert>
          ) : summary.data ? (
            <Summary summary={summary.data} />
          ) : (
            <Skeleton className="h-[5.25rem] rounded-xl" />
          )}

          {pageFailed(settings) ? (
            <Alert
              tone="danger"
              title="The switch could not be loaded"
              actions={
                <Button onClick={() => void settings.refetch()}>
                  Try again
                </Button>
              }
            >
              {errorMessage(settings.error)}
            </Alert>
          ) : settings.data ? (
            <SignUpSwitch settings={settings.data} />
          ) : (
            <Skeleton className="h-[5.25rem] rounded-xl" />
          )}
        </div>

        <SubscribersList />
      </PageBody>
    </RequirePermission>
  );
}
