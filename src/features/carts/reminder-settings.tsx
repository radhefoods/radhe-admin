"use client";

import { Eye, Send } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { ActionButton } from "@/components/domain/permission";
import {
  BilingualField,
  SwitchField,
  UnitField,
  UnsavedGuard,
} from "@/components/form/fields";
import {
  Field,
  useControlProps,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { EmailPreviewFrame } from "@/features/emails/email-preview";
import { Segmented } from "@/features/legal/segmented";
import { useFollowSaved } from "@/features/settings/queries";
import {
  SettingRow,
  SettingsFormCard,
} from "@/features/settings/settings-card";
import { describeError, errorMessage } from "@/lib/api/error-text";
import { fieldProblems, hasErrorCode } from "@/lib/api/errors";
import {
  LOCALES,
  type CartReminderDraft,
  type CartReminderSettings,
  type CartReminderSettingsInput,
  type Locale,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import { zInt, zText } from "@/lib/validation";
import {
  useCartReminderSettings,
  usePreviewCartReminder,
  useSaveCartReminderSettings,
  useTestCartReminder,
} from "./queries";

// "Abandoned Cart Reminders" on the Cart Analytics page (47, since
// 2026-12-27): whether the reminder email goes by itself, after how many
// hours, and its subject and text in both languages; a look at the email
// with the texts of the form, and a test to one address. Reading needs
// `carts.read`; saving and the test need `settings.manage`.

/** The limits of the API. Whether the hours fit the retention, the API says. */
export const reminderSettingsSchema = z.object({
  automatic: z.boolean(),
  afterHours: zInt({ min: 1, max: 720 }),
  subject: z.object({
    en: zText(150, "Write the subject in English."),
    de: zText(150, "Write the subject in German."),
  }),
  message: z.object({
    en: zText(2000, "Write the message in English."),
    de: zText(2000, "Write the message in German."),
  }),
});
type ReminderValues = z.output<typeof reminderSettingsSchema>;

export function reminderSettingsDefaults(saved: CartReminderSettings) {
  return {
    automatic: saved.automatic,
    afterHours: String(saved.afterHours),
    subject: { en: saved.subject.en, de: saved.subject.de },
    message: { en: saved.message.en, de: saved.message.de },
  };
}

/** What differs from the saved settings: the API takes any part, a single language included. */
export function reminderSettingsPatch(
  values: ReminderValues,
  saved: CartReminderSettings,
): CartReminderSettingsInput {
  const patch: CartReminderSettingsInput = {};
  if (values.automatic !== saved.automatic) patch.automatic = values.automatic;
  if (values.afterHours !== saved.afterHours) {
    patch.afterHours = values.afterHours;
  }
  for (const part of ["subject", "message"] as const) {
    const changed: Partial<Record<Locale, string>> = {};
    for (const locale of LOCALES) {
      if (values[part][locale] !== saved[part][locale]) {
        changed[locale] = values[part][locale];
      }
    }
    if (Object.keys(changed).length > 0) patch[part] = changed;
  }
  return patch;
}

/** The fixed rules of the reminders, in sentences: the numbers are the API's. */
function Rules({ rules }: { rules: CartReminderSettings["rules"] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-13 font-medium text-ink">Rules that are fixed</p>
      <ul className="flex list-disc flex-col gap-1 pl-4 text-13 text-ink-muted">
        <li>
          A cart gets one reminder, automatic or by hand, until it is changed
          again.
        </li>
        <li>
          No automatic reminder goes to a cart that became due more than{" "}
          {plural(rules.automaticWindowHours, "hour")} ago: switching the
          reminders on mails no old cart.
        </li>
        <li>
          By hand, a cart can be reminded at most once in{" "}
          {plural(rules.manualGapHours, "hour")}.
        </li>
        <li>
          The link back to the cart works for {plural(rules.linkDays, "day")}.
        </li>
      </ul>
    </div>
  );
}

function TestAddress({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <Input
      type="email"
      autoComplete="off"
      placeholder="Your own address"
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      {...useControlProps()}
    />
  );
}

const LANGUAGE_OPTIONS = LOCALES.map((locale) => ({
  value: locale,
  label: LOCALE_LABEL[locale],
}));

function ReminderSettingsForm({ saved }: { saved: CartReminderSettings }) {
  const manage = useCan()("settings.manage");
  const defaults = reminderSettingsDefaults(saved);
  const form = useZodForm(reminderSettingsSchema, { defaultValues: defaults });
  useFollowSaved(form, defaults);
  const save = useSaveCartReminderSettings();
  /** What the API said when the hours do not fit the retention. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    setRefusal(null);
    const patch = reminderSettingsPatch(values, saved);
    if (Object.keys(patch).length === 0) {
      form.reset(defaults);
      return;
    }
    try {
      const { reminders } = await save.mutateAsync(patch);
      form.reset(reminderSettingsDefaults(reminders));
      notify.success(
        "Reminder settings saved",
        reminders.automatic
          ? `A reminder goes by itself ${plural(reminders.afterHours, "hour")} after the last change of a cart.`
          : "Reminders go only by hand, with “Send reminder” on an abandoned cart.",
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

  // --- Preview and test: the texts of the form as they stand, saved or not ----
  const [locale, setLocale] = useState<Locale>("en");
  const [to, setTo] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const preview = usePreviewCartReminder();
  const test = useTestCartReminder();

  /** The texts of one language as the form has them, or `null` while they cannot be sent. */
  async function draftOf(language: Locale): Promise<CartReminderDraft | null> {
    const valid = await form.trigger([
      `subject.${language}`,
      `message.${language}`,
    ]);
    if (!valid) {
      setProblem(
        `Write the subject and the message in ${LOCALE_LABEL[language]} first.`,
      );
      return null;
    }
    setProblem(null);
    const { subject, message } = form.getValues();
    return {
      locale: language,
      subject: subject[language].trim(),
      message: message[language].trim(),
    };
  }

  async function show(language: Locale) {
    const draft = await draftOf(language);
    if (draft) preview.mutate(draft);
  }

  async function sendTest() {
    const draft = await draftOf(locale);
    if (!draft) return;
    const address = to.trim();
    test.mutate(address ? { ...draft, to: address } : draft);
  }

  const shown = preview.data;
  const shownLocale = preview.variables?.locale ?? locale;

  return (
    <>
      <SettingsFormCard
        title="Abandoned Cart Reminders"
        description="An email for a cart that was left behind: its products at the prices of the moment it is sent, a button back to the cart and an unsubscribe link. It is marketing, so the API sends it only to customers who agreed to it, and checks that again when the email leaves."
        onSubmit={onSubmit}
        state={state}
        pending={pending}
        dirty={form.formState.isDirty}
        saveLabel="Save the reminders"
      >
        <UnsavedGuard when={form.formState.isDirty} />
        <SettingRow explanation="Off: a reminder goes only by hand, with “Send reminder” on an abandoned cart. On: it also goes by itself.">
          <SwitchField
            form={form}
            name="automatic"
            label="Send reminders automatically"
          />
        </SettingRow>
        <SettingRow explanation="The automatic reminder goes after this many hours without a change of the cart. It must be shorter than the time the records of the carts are kept.">
          <UnitField
            form={form}
            name="afterHours"
            label="Send after"
            unit="hours"
            required
            hint="1 to 720 hours."
          />
        </SettingRow>
        <BilingualField
          form={form}
          name="subject"
          label="Subject"
          requiredEn
          maxLength={150}
          counter
          hint="Also the heading of the email. Each customer gets the language of the account, or of the order for a guest."
        />
        <BilingualField
          form={form}
          name="message"
          label="Message"
          requiredEn
          multiline
          rows={5}
          maxLength={2000}
          counter
          hint="Plain text above the products of the cart. Line breaks are kept; HTML is not read."
        />
        {refusal ? (
          <Alert tone="danger" title="The hours do not fit the settings">
            {refusal}
          </Alert>
        ) : null}
        <Rules rules={saved.rules} />
        <Alert tone="info" title="Who gets a reminder">
          <span className="flex flex-col gap-1.5">
            <span>
              Every customer with a yes to marketing emails in force can be
              reminded, whatever words they agreed to.
            </span>
            {saved.consent.label?.en ? (
              <span lang="en" className="font-semibold text-ink">
                {saved.consent.label.en}
              </span>
            ) : null}
            <span lang="en" className="font-medium text-ink">
              “{saved.consent.text.en}”
            </span>
            <span className="text-ink-subtle">
              Version {saved.consent.version} of the words beside the box for
              news by email.
            </span>
          </span>
        </Alert>
      </SettingsFormCard>

      <Card aria-label="Preview and test email">
        <CardHeader
          title="Preview and test email"
          description="The email as a customer gets it, with products of the shop in the place of a cart and the texts as they stand above, saved or not."
          actions={
            <Segmented<Locale>
              label="Language of the preview"
              value={locale}
              options={LANGUAGE_OPTIONS}
              onChange={(language) => {
                setLocale(language);
                // A preview that is open follows the language.
                if (shown) void show(language);
              }}
            />
          }
        />
        <CardBody className="flex flex-col gap-4">
          {/* The buttons stand on the line of the field, below its label. */}
          <div className="flex flex-wrap items-start gap-x-2 gap-y-3">
            <Button
              icon={<Eye />}
              loading={preview.isPending}
              onClick={() => void show(locale)}
              className="mt-[1.4375rem] mr-4"
            >
              Preview
            </Button>
            <Field
              label="Send the test to"
              hint="Left empty: your own address. The subject begins with “[Test]”; nothing is recorded."
              className="w-72 max-w-full"
            >
              <TestAddress value={to} onChange={setTo} disabled={!manage} />
            </Field>
            <ActionButton
              permission="settings.manage"
              icon={<Send />}
              loading={test.isPending}
              onClick={() => void sendTest()}
              className="mt-[1.4375rem]"
            >
              Send test email
            </ActionButton>
          </div>

          {problem ? (
            <Alert tone="warning" title="The texts are not complete">
              {problem}
            </Alert>
          ) : null}
          {test.isSuccess ? (
            <Alert
              tone="success"
              title={`Sent to ${test.data.to}`}
              role="status"
            >
              The test email in {LOCALE_LABEL[test.variables.locale]} left with
              the texts as they stand above.
            </Alert>
          ) : test.isError ? (
            <Alert tone="danger" title="The test email was not sent">
              {errorMessage(test.error)}
            </Alert>
          ) : null}
          {preview.isError ? (
            <Alert tone="danger" title="The preview could not be made">
              {errorMessage(preview.error)}
            </Alert>
          ) : null}

          {shown ? (
            <EmailPreviewFrame
              preview={shown}
              locale={shownLocale}
              title={`Preview of the reminder email in ${LOCALE_LABEL[shownLocale]}`}
            />
          ) : (
            <p className="text-13 text-ink-muted">
              “Preview” shows the email in the chosen language. Press it again
              after a change of the texts.
            </p>
          )}
        </CardBody>
      </Card>
    </>
  );
}

/**
 * The section "Abandoned Cart Reminders" of the Cart Analytics page: the
 * settings of the reminder emails (`GET` and `PUT
 * /shopping-carts/reminders/settings`), the preview and the test.
 */
export function CartReminderSettingsSection() {
  const settings = useCartReminderSettings();
  let body;
  if (settings.data) {
    body = <ReminderSettingsForm saved={settings.data} />;
  } else if (settings.isError) {
    const notice = describeError(settings.error);
    body = (
      <Alert
        tone="danger"
        title="The settings of the reminders could not be loaded"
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
      <div aria-busy="true">
        <span className="sr-only" role="status">
          Loading the settings of the reminders
        </span>
        <Skeleton className="h-80 rounded-xl" />
      </div>
    );
  }
  return (
    <section
      id="abandoned-cart-reminders"
      aria-label="Abandoned Cart Reminders"
      className="flex scroll-mt-4 flex-col gap-4"
    >
      {body}
    </section>
  );
}
