"use client";

import { Eye, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { useWatch } from "react-hook-form";
import { z } from "zod";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import {
  FormError,
  SelectField,
  TextField,
  applyFieldErrors,
  useZodForm,
  type SubmitState,
} from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import { withoutLinkTargets } from "@/features/announcements/schema";
import { describeError } from "@/lib/api/error-text";
import { fieldProblems, hasErrorCode, isSessionError } from "@/lib/api/errors";
import type { Locale } from "@/lib/api/types";
import { LOCALE_LABEL } from "@/lib/format/names";
import {
  useEmailTestOptions,
  usePreviewTestEmail,
  useSendTestEmail,
} from "./queries";
import type {
  EmailTestChoice,
  EmailTestDesign,
  EmailTestOptions,
  EmailTestPreview,
  EmailTestSendResult,
  EmailTestType,
} from "./types";

// Shop settings → Email testing (37). TEMPORARY: the owner chooses the
// design of the shop's emails here; then the section is removed. How:
// docs/features/shop-settings.md, "Email testing (temporary)".

const schema = z.object({
  type: z.string().min(1, "Choose an email."),
  design: z.string().min(1, "Choose a design."),
  locale: z.enum(["en", "de"]),
  // Needed for sending only, so it is checked when "Send" is pressed.
  to: z.string().max(254, "At most 254 characters."),
});

const address = z.email();

/** What the API allows per minute, said in the admin's words (`429`). */
const TOO_MANY = {
  send: "Too many test emails. Try again in a minute.",
  preview: "Too many previews. Try again in a minute.",
} as const;
type Action = keyof typeof TOO_MANY;

/** The two widths an email is built for: a mail program and a phone. */
const WIDTHS = [
  { key: "wide", label: "Wide, 640 px", px: 640 },
  { key: "narrow", label: "Narrow, 390 px", px: 390 },
] as const;
type Width = (typeof WIDTHS)[number]["key"];

/**
 * The types under the headings of their groups, in the order the API gives
 * them. A group has one heading, also when the API names it again later in
 * its list: "News" stands before and after "Back in stock" there.
 */
export function groupTypes(
  types: readonly EmailTestType[],
): { group: string; types: EmailTestType[] }[] {
  const groups: { group: string; types: EmailTestType[] }[] = [];
  for (const entry of types) {
    const known = groups.find((group) => group.group === entry.group);
    if (known) known.types.push(entry);
    else groups.push({ group: entry.group, types: [entry] });
  }
  return groups;
}

/** "Current design" for the one in use, "07 · Soft Pill" for the others. */
export function designLabel(design: EmailTestDesign): string {
  return design.id === "current"
    ? design.name
    : `${design.id} · ${design.name}`;
}

function sameChoice(a: EmailTestChoice, b: EmailTestChoice): boolean {
  return a.type === b.type && a.design === b.design && a.locale === b.locale;
}

/** What the mail service answered to "Send test email". Both come with a `200`. */
function SendResult({
  result,
  onRetry,
  retrying,
}: {
  result: EmailTestSendResult;
  onRetry: () => void;
  retrying: boolean;
}) {
  if (result.status === "failed") {
    return (
      <Alert
        tone="danger"
        title="Not sent."
        actions={
          result.error.retryable ? (
            <Button loading={retrying} onClick={onRetry}>
              Try again
            </Button>
          ) : null
        }
      >
        <p>What the email service answered:</p>
        <p className="mt-1 font-mono text-13 [overflow-wrap:anywhere] text-ink">
          {result.error.message}
        </p>
      </Alert>
    );
  }
  return (
    <Alert tone="success" title={`Sent to ${result.to}.`}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
        <dt>Subject</dt>
        <dd className="text-ink" lang={result.locale}>
          {result.subject}
        </dd>
        <dt>Email service</dt>
        <dd className="text-ink">{result.provider}</dd>
        {result.messageId ? (
          <>
            <dt>Message id</dt>
            <dd className="font-mono text-13 [overflow-wrap:anywhere] text-ink">
              {result.messageId}
            </dd>
          </>
        ) : null}
      </dl>
      <p className="mt-1.5">
        The email service has taken the email. Look into the mailbox, and into
        its spam folder.
      </p>
    </Alert>
  );
}

/**
 * The email as the backend drew it. The frame is sandboxed without any
 * permission (`sandbox=""`): nothing in it can run a script, submit a form
 * or reach the panel around it. The panel styles nothing of the email; it
 * only takes the targets off the links, as the preview of an announcement
 * does, so that a click does not load the shop into the frame.
 */
function PreviewCard({
  preview,
  stale,
}: {
  preview: EmailTestPreview | null;
  /** The choices of the form are no longer the ones of this preview. */
  stale: boolean;
}) {
  const [width, setWidth] = useState<Width>("wide");
  const px = WIDTHS.find((entry) => entry.key === width)?.px ?? 640;
  return (
    <Card className="min-w-0">
      <CardHeader
        title="Preview"
        description="As the backend draws it; the panel styles nothing of an email. Its buttons and links are switched off here."
        actions={
          <div
            role="group"
            aria-label="Width of the preview"
            className="flex gap-1.5"
          >
            {WIDTHS.map((entry) => (
              <Button
                key={entry.key}
                size="sm"
                variant={width === entry.key ? "soft" : "ghost"}
                aria-pressed={width === entry.key}
                onClick={() => setWidth(entry.key)}
              >
                {entry.label}
              </Button>
            ))}
          </div>
        }
      />
      <CardBody className="flex flex-col gap-3">
        {preview ? (
          <>
            {stale ? (
              <Alert>
                The choices changed since this preview. Press “Preview” to see
                them.
              </Alert>
            ) : null}
            <p className="text-sm">
              <span className="text-ink-muted">Subject: </span>
              <span className="font-medium text-ink" lang={preview.locale}>
                {preview.subject}
              </span>
            </p>
            <iframe
              title="The test email"
              srcDoc={withoutLinkTargets(preview.html)}
              sandbox=""
              style={{ width: px }}
              className="mx-auto block h-[44rem] max-w-full rounded-md border border-line bg-paper"
            />
          </>
        ) : (
          <p className="text-13 text-ink-muted">
            Choose an email, a design and a language, then press “Preview”.
            Nothing is sent by a preview.
          </p>
        )}
      </CardBody>
    </Card>
  );
}

function EmailTestForm({ options }: { options: EmailTestOptions }) {
  const form = useZodForm(schema, {
    defaultValues: {
      // The order confirmation shows the most: products, pictures, a summary.
      type:
        options.types.find((entry) => entry.type === "order_confirmed")?.type ??
        options.types[0]?.type ??
        "",
      design:
        options.designs.find((entry) => entry.id === "current")?.id ??
        options.designs[0]?.id ??
        "",
      locale: "en" as Locale,
      to: "",
    },
  });
  const type = useWatch({ control: form.control, name: "type" });
  const designId = useWatch({ control: form.control, name: "design" });
  const locale = useWatch({ control: form.control, name: "locale" });
  const design = options.designs.find((entry) => entry.id === designId);
  // Only the languages the chosen email exists in.
  const locales =
    options.types.find((entry) => entry.type === type)?.locales ??
    options.locales;

  // An email that exists in English only takes the choice back to English.
  useEffect(() => {
    if (!locales.includes(form.getValues("locale"))) {
      form.setValue("locale", locales[0] ?? "en");
    }
  }, [form, locales]);

  const preview = usePreviewTestEmail();
  const send = useSendTestEmail();
  const [shown, setShown] = useState<{
    choice: EmailTestChoice;
    preview: EmailTestPreview;
  } | null>(null);
  const [result, setResult] = useState<EmailTestSendResult | null>(null);
  const [limited, setLimited] = useState<Action | null>(null);
  const [failure, setFailure] = useState<SubmitState | null>(null);

  async function run(action: Action) {
    setLimited(null);
    setFailure(null);
    if (!(await form.trigger(["type", "design", "locale"]))) return;
    const values = form.getValues();
    const choice: EmailTestChoice = {
      type: values.type,
      design: values.design,
      locale: values.locale,
    };
    try {
      if (action === "preview") {
        setShown({ choice, preview: await preview.mutateAsync(choice) });
        return;
      }
      const to = values.to.trim();
      if (!address.safeParse(to).success) {
        form.setError(
          "to",
          {
            type: "manual",
            message: to
              ? "This is not an email address."
              : "Enter the address the test email goes to.",
          },
          { shouldFocus: true },
        );
        return;
      }
      form.clearErrors("to");
      setResult(null);
      setResult(await send.mutateAsync({ ...choice, to }));
    } catch (error) {
      if (isSessionError(error)) return;
      if (hasErrorCode(error, "RATE_LIMITED")) {
        setLimited(action);
        return;
      }
      // `400 VALIDATION_FAILED`: the message at its field.
      const unplaced = applyFieldErrors(form, error);
      const placed =
        Object.keys(fieldProblems(error)).length > 0 &&
        Object.keys(unplaced).length === 0;
      if (!placed) setFailure({ error, unplaced });
    }
  }

  const current: EmailTestChoice = { type, design: designId, locale };

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <Card className="min-w-0">
        <CardHeader
          title={
            <span className="flex flex-wrap items-center gap-2">
              Email testing
              <Badge tone="attention">Temporary</Badge>
            </span>
          }
          description="Temporary: for choosing the design of the emails. Preview any email of the shop, or send it to an address of your own."
        />
        <CardBody>
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run("send");
            }}
          >
            <SelectField form={form} name="type" label="Email type" required>
              {groupTypes(options.types).map((group) => (
                <optgroup key={group.group} label={group.group}>
                  {group.types.map((entry) => (
                    <option key={entry.type} value={entry.type}>
                      {entry.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </SelectField>
            <SelectField
              form={form}
              name="design"
              label="Design"
              required
              hint={design?.summary}
            >
              {options.designs.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {designLabel(entry)}
                </option>
              ))}
            </SelectField>
            <SelectField
              form={form}
              name="locale"
              label="Language"
              required
              hint={
                locales.length === 1
                  ? `This email exists in ${LOCALE_LABEL[locales[0] as Locale] ?? locales[0]} only.`
                  : undefined
              }
            >
              {locales.map((entry) => (
                <option key={entry} value={entry}>
                  {LOCALE_LABEL[entry] ?? entry}
                </option>
              ))}
            </SelectField>
            <TextField
              form={form}
              name="to"
              type="email"
              label="Recipient"
              autoComplete="email"
              inputMode="email"
              maxLength={254}
              hint="The address the test email is sent to. Not needed for the preview."
            />

            <p className="text-13 text-ink-muted">
              Test emails use sample data of a customer who does not exist. They
              create no order, payment, stock change or message to a customer.
              The products shown are products of the shop where it has some with
              a picture. A test email carries no invoice or quotation
              attachment.
            </p>

            {options.provider === "console" ? (
              <Alert tone="warning">
                This server prints emails to its log and delivers none.
              </Alert>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button
                icon={<Eye />}
                loading={preview.isPending}
                onClick={() => void run("preview")}
              >
                Preview
              </Button>
              <ActionButton
                type="submit"
                variant="primary"
                permission="settings.manage"
                icon={<Send />}
                loading={send.isPending}
              >
                Send test email
              </ActionButton>
            </div>

            {limited ? <Alert tone="warning">{TOO_MANY[limited]}</Alert> : null}
            <FormError state={failure} />
            {result ? (
              <SendResult
                result={result}
                retrying={send.isPending}
                onRetry={() => void run("send")}
              />
            ) : null}
          </form>
        </CardBody>
      </Card>

      <PreviewCard
        preview={shown?.preview ?? null}
        stale={shown ? !sameChoice(shown.choice, current) : false}
      />
    </div>
  );
}

/**
 * Shop settings → Email testing (37, temporary): preview any email of the
 * shop, or send it to an address of one's own, in the design in use or in
 * one of twenty others. All three calls need `settings.manage`. Nothing is
 * stored and nothing of the shop is touched.
 */
export function EmailTestingSection() {
  const options = useEmailTestOptions();
  let body;
  if (options.data) {
    body = <EmailTestForm options={options.data} />;
  } else if (options.isError) {
    const notice = describeError(options.error);
    body = (
      <Alert
        tone="danger"
        title="Email testing could not be loaded"
        actions={
          <Button onClick={() => void options.refetch()}>Try again</Button>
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
          Loading email testing
        </span>
        <Skeleton className="h-96 rounded-lg" />
      </div>
    );
  }
  return (
    <RequirePermission permission="settings.manage">{body}</RequirePermission>
  );
}
