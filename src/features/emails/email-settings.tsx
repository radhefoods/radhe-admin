"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useMemo } from "react";
import { Controller, useFieldArray, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { SwitchField, UnsavedGuard } from "@/components/form/fields";
import {
  FormError,
  TextField,
  TextareaField,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioItem, Switch } from "@/components/ui/controls";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { LockableFields } from "@/features/settings/settings-card";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  EMAIL_RULES,
  type EmailComposerSettings,
  type EmailComposerSettingsInput,
  type EmailSender,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { useEmailSettings, useSaveEmailSettings } from "./queries";

// Emails → Email Settings (44): who an email of the composer can be from,
// which sender a new draft starts with, and the lines an email ends with.
// `PUT /emails/settings` saves all of it at once. Until 2026-12-25 this
// stood under the shop settings; the setting and its two calls are the same.

/** The default mark of the sender of the server; a row is `row:{index}`. */
const BUILT_IN = "default";
const rowKey = (index: number) => `row:${index}`;

const address = z.email();
const isAddress = (text: string) => address.safeParse(text).success;
const clean = (text: string) => text.trim().toLowerCase();

/** The rules of the API, said before the request (email-composer.md, "Senders"). */
function settingsSchema(domain: string, serverAddress: string) {
  return z
    .object({
      senders: z
        .array(
          z.object({
            /** Of a sender that is stored; empty for a new one. */
            senderId: z.string(),
            name: z
              .string()
              .trim()
              .min(1, "Enter the name the recipients see.")
              .max(
                EMAIL_RULES.senderName,
                `At most ${EMAIL_RULES.senderName} characters.`,
              )
              .regex(
                /^[^<>"\\\r\n]+$/,
                'A name cannot contain < > " or a backslash.',
              ),
            address: z
              .string()
              .trim()
              .min(1, "Enter the email address.")
              .max(EMAIL_RULES.address, "At most 254 characters.")
              .refine(isAddress, "This is not an email address.")
              .refine(
                (value) => clean(value).endsWith(`@${domain}`),
                `A sender must be an address of ${domain}.`,
              )
              .refine(
                (value) => clean(value) !== serverAddress,
                "This is the sender of the server. It is always available.",
              ),
            replyTo: z
              .string()
              .trim()
              .max(EMAIL_RULES.address, "At most 254 characters.")
              .refine(
                (value) => value === "" || isAddress(value),
                "This is not an email address.",
              ),
            isActive: z.boolean(),
          }),
        )
        .max(EMAIL_RULES.senders),
      defaultKey: z.string(),
      signature: z.object({
        enabled: z.boolean(),
        logo: z.boolean(),
        en: z
          .string()
          .max(
            EMAIL_RULES.signature,
            `At most ${EMAIL_RULES.signature} characters.`,
          ),
        de: z
          .string()
          .max(
            EMAIL_RULES.signature,
            `At most ${EMAIL_RULES.signature} characters.`,
          ),
      }),
    })
    .superRefine((values, context) => {
      const seen = new Set<string>();
      values.senders.forEach((sender, index) => {
        const key = clean(sender.address);
        if (seen.has(key)) {
          context.addIssue({
            code: "custom",
            path: ["senders", index, "address"],
            message: "This address is in the list twice.",
          });
        }
        seen.add(key);
      });
    });
}

type FormValues = z.input<ReturnType<typeof settingsSchema>>;

/**
 * An API from before 2026-12-25 answers no `logo` and refuses a field it
 * does not know: the switch is left out then, and nothing of it is sent.
 */
const knowsLogo = (settings: EmailComposerSettings) =>
  typeof settings.signature.logo === "boolean";

function defaultsOf(settings: EmailComposerSettings): FormValues {
  const own = settings.senders.filter((sender) => !sender.builtIn);
  const chosen = own.findIndex((sender) => sender.isDefault);
  return {
    senders: own.map((sender) => ({
      senderId: sender.id,
      name: sender.name,
      address: sender.address,
      replyTo: sender.replyTo ?? "",
      isActive: sender.isActive,
    })),
    defaultKey: chosen >= 0 ? rowKey(chosen) : BUILT_IN,
    signature: {
      enabled: settings.signature.enabled,
      logo: settings.signature.logo === true,
      en: settings.signature.text.en,
      de: settings.signature.text.de,
    },
  };
}

function inputOf(
  values: FormValues,
  withLogo: boolean,
): EmailComposerSettingsInput {
  const senders = values.senders.map((sender) => ({
    ...(sender.senderId ? { id: sender.senderId } : {}),
    name: sender.name.trim(),
    address: clean(sender.address),
    replyTo: clean(sender.replyTo) || null,
    isActive: sender.isActive,
  }));
  const chosen = values.senders.findIndex(
    (sender, index) => values.defaultKey === rowKey(index) && sender.isActive,
  );
  const sender = senders[chosen];
  return {
    senders,
    // A new sender has no id yet: the API takes its address.
    defaultSender: sender ? (sender.id ?? sender.address) : BUILT_IN,
    signature: {
      enabled: values.signature.enabled,
      ...(withLogo ? { logo: values.signature.logo } : {}),
      text: { en: values.signature.en, de: values.signature.de },
    },
  };
}

/** What the mail provider knows of an address, or that it is asked after the save. */
function Verification({
  stored,
  address: typed,
}: {
  stored: EmailSender | undefined;
  address: string;
}) {
  if (!stored || clean(typed) !== stored.address) {
    return <Badge tone="neutral">Checked after the save</Badge>;
  }
  return <StatusBadge kind="emailSender" value={stored.verification} />;
}

function SettingsForm({
  settings,
  onDirtyChange,
}: {
  settings: EmailComposerSettings;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const ids = useId();
  const manage = useCan()("settings.manage");
  const withLogo = knowsLogo(settings);
  const server = settings.senders.find((sender) => sender.builtIn);
  const stored = useMemo(
    () => new Map(settings.senders.map((sender) => [sender.id, sender])),
    [settings.senders],
  );
  const schema = useMemo(
    () => settingsSchema(settings.senderDomain, server?.address ?? ""),
    [settings.senderDomain, server?.address],
  );
  const form = useZodForm(schema, { defaultValues: defaultsOf(settings) });
  const rows = useFieldArray({ control: form.control, name: "senders" });
  const watched = useWatch({ control: form.control, name: "senders" });
  const defaultKey = useWatch({ control: form.control, name: "defaultKey" });
  const save = useSaveEmailSettings();
  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    try {
      const result = await save.mutateAsync(inputOf(values, withLogo));
      form.reset(defaultsOf(result));
      notify.success("Senders and signature saved");
    } catch (error) {
      // The API names the address it refuses: the message goes to its row.
      if (hasErrorCode(error, "EMAIL_SENDER_INVALID")) {
        const refused = error.details?.address;
        const index = refused
          ? values.senders.findIndex(
              (sender) => clean(sender.address) === refused,
            )
          : -1;
        if (index >= 0) {
          form.setError(
            `senders.${index}.address`,
            { type: "server", message: describeError(error).message },
            { shouldFocus: true },
          );
          return;
        }
      }
      throw error;
    }
  });
  const dirty = form.formState.isDirty;
  const full = rows.fields.length >= EMAIL_RULES.senders;

  // The page asks before another tab takes the place of unsaved changes.
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  function setDefault(key: string): void {
    form.setValue("defaultKey", key, { shouldDirty: true });
  }

  function remove(index: number): void {
    const current = form.getValues("defaultKey");
    const at = current.startsWith("row:") ? Number(current.slice(4)) : -1;
    if (at === index) setDefault(BUILT_IN);
    else if (at > index) setDefault(rowKey(at - 1));
    rows.remove(index);
  }

  const anyUnverified = settings.senders.some(
    (sender) => sender.verification === "not_verified",
  );

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex max-w-4xl flex-col gap-4"
    >
      <UnsavedGuard when={dirty} />
      <LockableFields locked={!manage} className="gap-4">
        <Card>
          <CardHeader
            title="Senders"
            description={`Who an email written in the panel can be from. An address must be of ${settings.senderDomain} and must be verified with the mail provider: the provider sends for no other. A new draft starts with the default sender.`}
          />
          <CardBody className="flex flex-col gap-4">
            {anyUnverified ? (
              <Alert tone="warning" title="A sender is not verified">
                The mail provider does not know every address here. An email
                from an address it does not know is refused by the provider;
                “Send test email” in a draft shows it. The address is verified
                in the account of the mail provider, not in the panel.
              </Alert>
            ) : null}
            <RadioGroup
              aria-label="Default sender"
              value={defaultKey}
              onValueChange={setDefault}
              className="gap-3"
            >
              {server ? (
                <div className="glass-inset flex flex-col gap-2 rounded-lg p-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="flex min-w-0 flex-col">
                      <span className="text-sm font-medium text-ink">
                        {server.name}
                      </span>
                      <span className="text-13 [overflow-wrap:anywhere] text-ink-muted">
                        {server.address}
                        {server.replyTo
                          ? ` · answers go to ${server.replyTo}`
                          : ""}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="neutral">Sender of the server</Badge>
                      <StatusBadge
                        kind="emailSender"
                        value={server.verification}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioItem id={`${ids}-default-server`} value={BUILT_IN} />
                    <label
                      htmlFor={`${ids}-default-server`}
                      className="text-13 text-ink"
                    >
                      Default sender
                    </label>
                    <span className="text-13 text-ink-subtle">
                      Always available. It is changed on the server, not here.
                    </span>
                  </div>
                </div>
              ) : null}

              {rows.fields.map((field, index) => {
                const row = watched?.[index];
                const active = row?.isActive ?? true;
                const name = row?.name.trim() || `Sender ${index + 1}`;
                return (
                  <div
                    key={field.id}
                    role="group"
                    aria-label={name}
                    className="glass-inset flex flex-col gap-3 rounded-lg p-3"
                  >
                    <div className="grid gap-3 md:grid-cols-3">
                      <TextField
                        form={form}
                        name={`senders.${index}.name`}
                        label="Name"
                        required
                        maxLength={EMAIL_RULES.senderName}
                        autoComplete="off"
                      />
                      <TextField
                        form={form}
                        name={`senders.${index}.address`}
                        label="Address"
                        required
                        inputMode="email"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder={`name@${settings.senderDomain}`}
                      />
                      <TextField
                        form={form}
                        name={`senders.${index}.replyTo`}
                        label="Reply address"
                        optional
                        inputMode="email"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        hint="Where answers go. Empty: to the address itself."
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        <span className="flex items-center gap-2">
                          <Controller
                            control={form.control}
                            name={`senders.${index}.isActive`}
                            render={({ field: control }) => (
                              <Switch
                                id={`${ids}-active-${index}`}
                                checked={control.value}
                                onCheckedChange={(checked) => {
                                  control.onChange(checked);
                                  // A sender that is off cannot be the default.
                                  if (
                                    !checked &&
                                    form.getValues("defaultKey") ===
                                      rowKey(index)
                                  ) {
                                    setDefault(BUILT_IN);
                                  }
                                }}
                                onBlur={control.onBlur}
                                ref={control.ref}
                              />
                            )}
                          />
                          <label
                            htmlFor={`${ids}-active-${index}`}
                            className="text-13 text-ink"
                          >
                            Can be chosen in an email
                          </label>
                        </span>
                        <span className="flex items-center gap-2">
                          <RadioItem
                            id={`${ids}-default-${index}`}
                            value={rowKey(index)}
                            disabled={!active}
                          />
                          <label
                            htmlFor={`${ids}-default-${index}`}
                            className="text-13 text-ink"
                          >
                            Default sender
                          </label>
                        </span>
                        <Verification
                          stored={stored.get(row?.senderId ?? "")}
                          address={row?.address ?? ""}
                        />
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<Trash2 />}
                        aria-label={`Remove the sender ${name}`}
                        onClick={() => remove(index)}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                );
              })}
            </RadioGroup>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                icon={<Plus />}
                disabled={full}
                onClick={() =>
                  rows.append({
                    senderId: "",
                    name: "",
                    address: "",
                    replyTo: "",
                    isActive: true,
                  })
                }
              >
                Add a sender
              </Button>
              <span className="text-13 text-ink-subtle">
                {full
                  ? `The list holds ${EMAIL_RULES.senders} senders at most.`
                  : "Removing or changing a sender changes nothing in emails that were sent. A draft that uses a removed sender needs another before it can be sent."}
              </span>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Signature"
            description="The lines an email ends with, above the foot with the company details. An email takes the signature in its language; in a draft it can be switched off or replaced for that email. Plain text; web and email addresses become links."
          />
          <CardBody className="flex flex-col gap-4">
            <SwitchField
              form={form}
              name="signature.enabled"
              label="A new email starts with the signature switched on"
            />
            {withLogo ? (
              <SwitchField
                form={form}
                name="signature.logo"
                label="Show the logo above the signature"
                hint="The shop draws its logo above the lines, as a link to the shop. The logo is no part of the text below; the preview of an email shows it."
              />
            ) : null}
            <div className="grid gap-4 md:grid-cols-2">
              <TextareaField
                form={form}
                name="signature.en"
                label="English"
                rows={6}
                lang="en"
                maxLength={EMAIL_RULES.signature}
              />
              <TextareaField
                form={form}
                name="signature.de"
                label="German"
                rows={6}
                lang="de"
                maxLength={EMAIL_RULES.signature}
              />
            </div>
          </CardBody>
        </Card>
      </LockableFields>

      <FormError state={state} />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-13 text-ink-subtle" aria-live="polite">
          {!manage
            ? "Your role can read the email settings, not change them."
            : dirty
              ? "Changes are not saved yet."
              : "No unsaved changes. The senders and the signature are saved together."}
        </p>
        <ActionButton
          permission="settings.manage"
          type="submit"
          variant="primary"
          loading={pending}
          disabled={!dirty}
        >
          Save senders and signature
        </ActionButton>
      </div>
    </form>
  );
}

/**
 * Emails → Email Settings: the senders and the signature. Seen with
 * `notifications.read`, the permission of the call that reads the
 * setting; saved with `settings.manage`, without which it is read-only.
 */
export function EmailSettings({
  onDirtyChange,
}: {
  /** Hears whether something was changed and is not saved yet. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  return (
    <RequirePermission permission="notifications.read">
      <SettingsBox onDirtyChange={onDirtyChange} />
    </RequirePermission>
  );
}

/** Inside the permission: nothing is asked of the API without it. */
function SettingsBox({
  onDirtyChange,
}: {
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const settings = useEmailSettings();
  let body;
  if (settings.data) {
    body = (
      <SettingsForm settings={settings.data} onDirtyChange={onDirtyChange} />
    );
  } else if (settings.isError) {
    const notice = describeError(settings.error);
    body = (
      <Alert
        tone="danger"
        title="The senders and the signature could not be loaded"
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
      <div className="flex max-w-4xl flex-col gap-4" aria-busy="true">
        <span className="sr-only" role="status">
          Loading the senders and the signature
        </span>
        <Skeleton className="h-64 rounded-lg" />
        <Skeleton className="h-56 rounded-lg" />
      </div>
    );
  }
  return body;
}
