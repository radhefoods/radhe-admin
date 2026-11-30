"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { SwitchField, UnitField } from "@/components/form/fields";
import {
  FormError,
  SelectField,
  TextField,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { ActionButton, Can } from "@/components/domain/permission";
import { Button } from "@/components/ui/button";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  FactRows,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { useFollowSaved, useSettings } from "@/features/settings/queries";
import {
  SettingRow,
  SettingsFormCard,
} from "@/features/settings/settings-card";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import {
  TRUSTPILOT_RULES,
  type Locale,
  type TrustpilotSettings,
  type TrustpilotStatus,
  type TrustpilotTemplate,
  type TrustpilotTestInvitationResult,
} from "@/lib/api/types";
import { LOCALE_LABEL } from "@/lib/format/names";
import { pageFailed } from "@/lib/query/page-state";
import {
  useSaveTrustpilotSettings,
  useTestInvitation,
  useTrustpilotSettings,
  useTrustpilotStatus,
  useTrustpilotTemplates,
} from "./queries";
import { invitationsTested, switchBlocked, templateChoices } from "./rules";
import {
  repeatMeaning,
  settingsDefaults,
  testInvitationSchema,
  toSettings,
  trustpilotSettingsSchema,
} from "./settings-schema";

/** One group of fields inside the form, with its heading. */
function Group({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-4 border-t border-line pt-5 first:border-t-0 first:pt-0"
    >
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="text-13 text-ink-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

const LOCALES: readonly Locale[] = ["en", "de"];

function SettingsForm({
  saved,
  status,
}: {
  saved: TrustpilotSettings;
  status: TrustpilotStatus | undefined;
}) {
  const client = useQueryClient();
  const defaults = settingsDefaults(saved);
  const form = useZodForm(trustpilotSettingsSchema, {
    defaultValues: defaults,
  });
  useFollowSaved(form, defaults);
  const save = useSaveTrustpilotSettings();
  const company = useSettings().data?.company;
  // The templates are read from Trustpilot: only once the account is there.
  const accountReady = status ? status.missing.invitations.length === 0 : false;
  const templates = useTrustpilotTemplates(accountReady);

  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    try {
      const result = await save.mutateAsync(toSettings(values));
      form.reset(settingsDefaults(result));
      notify.success(
        "Trustpilot settings saved",
        !result.enabled
          ? "The integration is off: no figures in the shop, no invitations."
          : result.invitations.enabled
            ? "Delivered orders are invited by these rules."
            : "The shop shows the figures. Invitations are off.",
      );
    } catch (error) {
      // What the API refuses depends on the account and the last test:
      // read how they stand now.
      if (
        hasErrorCode(
          error,
          "TRUSTPILOT_NOT_CONFIGURED",
          "TRUSTPILOT_SETTINGS_INVALID",
        )
      ) {
        void client.invalidateQueries({
          queryKey: queryKeys.trustpilot.status,
        });
      }
      throw error;
    }
  });

  const values = form.watch();
  const integrationOn = values.enabled;
  // Invitations need the integration: switching it off switches them off,
  // in view, before the form is saved.
  useEffect(() => {
    if (!integrationOn && form.getValues("invitations.enabled")) {
      form.setValue("invitations.enabled", false, { shouldDirty: true });
    }
  }, [integrationOn, form]);

  const displayBlocked = switchBlocked("display", status);
  const invitationsBlocked = switchBlocked("invitations", status);
  const tested = invitationsTested(status);
  const invitationsHint = !integrationOn
    ? "Needs the integration to be switched on."
    : invitationsBlocked
      ? invitationsBlocked
      : !tested
        ? "Test the connection first: invitations can be switched on once the test passed."
        : "One invitation per delivered order, for guests and customers with an account alike.";

  return (
    <SettingsFormCard
      title="Settings"
      description="What is switched on, when a customer is invited, and what the shop is given. The whole setting is saved at once."
      onSubmit={onSubmit}
      state={state}
      pending={pending}
      dirty={form.formState.isDirty}
      saveLabel="Save the settings"
      permission="reviews.manage"
      className="max-w-4xl"
    >
      <Group
        title="The integration"
        description="Off: the shop shows nothing of Trustpilot and nobody is invited."
      >
        <SwitchField
          form={form}
          name="enabled"
          label="Trustpilot is on"
          hint={
            displayBlocked ??
            "The shop is given the TrustScore, the number of reviews and the newest reviews."
          }
          // A switch that is on can always be switched off.
          disabled={Boolean(displayBlocked) && !values.enabled}
        />
      </Group>

      <Group
        title="Invitations"
        description="Trustpilot sends the email, with its own template. The rules look at the order alone and are the same for every customer."
      >
        <SwitchField
          form={form}
          name="invitations.enabled"
          label="Delivered orders are invited"
          hint={invitationsHint}
          disabled={
            !integrationOn ||
            (Boolean(invitationsBlocked) && !values.invitations.enabled)
          }
        />
        <SettingRow explanation="The invitation is due this many days after the delivery, so that the customer has seen the goods.">
          <UnitField
            form={form}
            name="invitations.delayDays"
            label="Days after the delivery"
            unit="days"
            hint={`0 to ${TRUSTPILOT_RULES.delayDaysMax}.`}
          />
        </SettingRow>
        <SettingRow
          explanation={
            repeatMeaning(values.invitations.repeatAfterDays) ??
            "So that a customer who orders every week is not asked every week."
          }
        >
          <UnitField
            form={form}
            name="invitations.repeatAfterDays"
            label="Invite the same address again after"
            unit="days"
            hint={`0 to ${TRUSTPILOT_RULES.repeatAfterDaysMax}. 0: after every order.`}
          />
        </SettingRow>
        <SettingRow
          explanation={
            <TemplatesNote
              ready={accountReady}
              loading={templates.isPending && accountReady}
              error={templates.error}
              onRetry={() => void templates.refetch()}
            />
          }
        >
          <div className="flex flex-col gap-4">
            {LOCALES.map((locale) => (
              <TemplateField
                key={locale}
                form={form}
                locale={locale}
                templates={templates.data}
                saved={saved.invitations.templates[locale]}
              />
            ))}
          </div>
        </SettingRow>
        <SettingRow explanation="Who the invitation comes from and where a reply goes. Empty: the name and the email address of the company settings.">
          <div className="flex flex-col gap-4">
            <TextField
              form={form}
              name="invitations.senderName"
              label="Sender name"
              optional
              maxLength={TRUSTPILOT_RULES.senderNameMax}
              placeholder={company?.name || "The name of the company"}
            />
            <TextField
              form={form}
              name="invitations.replyTo"
              label="Reply address"
              optional
              type="email"
              inputMode="email"
              autoComplete="off"
              maxLength={TRUSTPILOT_RULES.emailMax}
              placeholder={company?.email || "The email address of the company"}
            />
          </div>
        </SettingRow>
      </Group>

      <Group
        title="In the shop"
        description="The shop is answered from a copy of the profile, so a visitor never waits for Trustpilot. Reviews are shown as Trustpilot shows them: the newest ones, whatever their stars."
      >
        <SwitchField
          form={form}
          name="display.reviews"
          label="The shop is given the newest reviews"
          hint="Off: the figures only."
        />
        <SettingRow explanation="How many of the newest reviews the shop is given.">
          <UnitField
            form={form}
            name="display.reviewCount"
            label="Number of reviews"
            unit="reviews"
            hint={`${TRUSTPILOT_RULES.reviewCountMin} to ${TRUSTPILOT_RULES.reviewCountMax}.`}
            disabled={!values.display.reviews}
          />
        </SettingRow>
        <SettingRow explanation="The figures are kept this long before Trustpilot is asked again. “Refresh” on the statistics reads them at once.">
          <UnitField
            form={form}
            name="display.cacheMinutes"
            label="Keep the figures for"
            unit="minutes"
            hint={`${TRUSTPILOT_RULES.cacheMinutesMin} to ${TRUSTPILOT_RULES.cacheMinutesMax.toLocaleString("en")}.`}
          />
        </SettingRow>
      </Group>
    </SettingsFormCard>
  );
}

/** What stands next to the two template fields: where the list comes from, or why it is missing. */
function TemplatesNote({
  ready,
  loading,
  error,
  onRetry,
}: {
  ready: boolean;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (!ready) {
    return (
      <>
        The templates of the account can be chosen once the account is on the
        server. Until then the default of the account is used.
      </>
    );
  }
  if (loading)
    return <>Reading the templates of the account from Trustpilot…</>;
  if (error) {
    return (
      <span className="flex flex-col items-start gap-1.5">
        <span className="text-danger-fg">
          The templates could not be read. {errorMessage(error)}
        </span>
        <Button size="sm" onClick={onRetry}>
          Try again
        </Button>
      </span>
    );
  }
  return (
    <>
      The templates for service reviews of the Trustpilot account, per language.
      Without a choice the default of the account for that language is used.
    </>
  );
}

function TemplateField({
  form,
  locale,
  templates,
  saved,
}: {
  form: ReturnType<typeof useZodForm<typeof trustpilotSettingsSchema>>;
  locale: Locale;
  templates: TrustpilotTemplate[] | undefined;
  saved: string | null;
}) {
  return (
    <SelectField
      form={form}
      name={`invitations.templates.${locale}`}
      label={`Template, ${LOCALE_LABEL[locale]}`}
    >
      <option value="">Default of the account</option>
      {templateChoices(templates, locale, saved).map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </SelectField>
  );
}

/**
 * One real invitation of Trustpilot to an address of the admin
 * (`POST /trustpilot/invitations/test`), to see that the account, the
 * template and the sender work. It works while the integration is off.
 */
function TestInvitationCard({
  status,
}: {
  status: TrustpilotStatus | undefined;
}) {
  const send = useTestInvitation();
  const form = useZodForm(testInvitationSchema, {
    defaultValues: { email: "", name: "", locale: "en" },
  });
  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    send.reset();
    await send.mutateAsync({
      email: values.email,
      ...(values.name ? { name: values.name } : {}),
      locale: values.locale,
    });
  });
  const result: TrustpilotTestInvitationResult | undefined = state
    ? undefined
    : send.data;

  return (
    <Card className="max-w-4xl">
      <form onSubmit={onSubmit} noValidate>
        <CardHeader
          title="Test invitation"
          description="Shows that the account, the template and the sender work, before the first customer is invited."
        />
        <CardBody className="flex flex-col gap-5">
          <Alert tone="warning" title="This sends a real invitation">
            Trustpilot emails the address below at once, as it would a customer.
            Use an address of your own. The invitation belongs to no order and
            is not kept in the list.
          </Alert>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              form={form}
              name="email"
              label="Send it to"
              required
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={TRUSTPILOT_RULES.emailMax}
              placeholder="you@radhefoods.de"
            />
            <TextField
              form={form}
              name="name"
              label="Name in the invitation"
              optional
              maxLength={TRUSTPILOT_RULES.senderNameMax}
            />
            <SelectField
              form={form}
              name="locale"
              label="Language"
              hint="The language decides the template, as for a customer."
            >
              {LOCALES.map((locale) => (
                <option key={locale} value={locale}>
                  {LOCALE_LABEL[locale]}
                </option>
              ))}
            </SelectField>
          </div>
          <FormError state={state} />
          {result ? (
            <Alert
              tone="success"
              title="Trustpilot accepted it. Check the inbox."
            >
              <FactRows
                className="mt-1"
                rows={[
                  { label: "Language", value: result.locale },
                  {
                    label: "Template",
                    value: (
                      <span className="font-mono text-xs break-all">
                        {result.templateId}
                      </span>
                    ),
                  },
                  { label: "Reference", value: result.referenceNumber },
                ]}
              />
            </Alert>
          ) : null}
        </CardBody>
        <div className="flex justify-end border-t border-line px-4 py-3 sm:px-5">
          <ActionButton
            permission="reviews.manage"
            type="submit"
            variant="primary"
            icon={<Send />}
            loading={pending}
            blocked={switchBlocked("invitations", status)}
          >
            Send a real invitation
          </ActionButton>
        </div>
      </form>
    </Card>
  );
}

/**
 * The setting (`GET` / `PUT /trustpilot/settings`) and the test
 * invitation. The form has no field for a key or a secret: the account is
 * set on the server.
 */
export function SettingsTab() {
  const settings = useTrustpilotSettings();
  const status = useTrustpilotStatus().data;
  if (pageFailed(settings)) {
    return (
      <Alert
        tone="danger"
        title="The settings could not be loaded"
        actions={
          <Button onClick={() => void settings.refetch()}>Try again</Button>
        }
      >
        {errorMessage(settings.error)}
      </Alert>
    );
  }
  if (!settings.data) {
    return <Skeleton className="h-[48rem] max-w-4xl rounded-lg" />;
  }
  return (
    <div className="flex flex-col gap-4">
      <SettingsForm saved={settings.data} status={status} />
      <Can permission="reviews.manage">
        <TestInvitationCard status={status} />
      </Can>
    </div>
  );
}
