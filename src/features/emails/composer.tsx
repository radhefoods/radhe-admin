"use client";

import { Eye, FlaskConical, Paperclip, Send, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { ActionButton } from "@/components/domain/permission";
import { UnsavedGuard } from "@/components/form/fields";
import { Field, useControlProps } from "@/components/form/form";
import { storedHtml } from "@/components/rich-text/html";
import {
  RichTextEditor,
  type RichText,
  type RichTextHandle,
} from "@/components/rich-text/rich-text-editor";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { EMAIL_PROBLEM_TEXT, errorMessage } from "@/lib/api/error-text";
import { fieldProblems, hasErrorCode, isSessionError } from "@/lib/api/errors";
import {
  EMAIL_CATEGORIES,
  EMAIL_RULES,
  type ComposedEmail,
  type EmailAttachment,
  type EmailCategory,
  type EmailComposerSettings,
  type EmailPreview,
  type EmailProblem,
  type Locale,
} from "@/lib/api/types";
import { useAdmin } from "@/lib/auth/auth-provider";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { AttachmentList } from "./attachments";
import {
  PROBLEM_PLACE,
  changedFields,
  draftOf,
  inputOf,
  mergedDraft,
  openProblems,
  withoutAddresses,
  type Draft,
  type DraftField,
} from "./draft";
import { EmailPreviewFrame } from "./email-preview";
import {
  CATEGORY_HELP,
  CATEGORY_LABEL,
  fileSize,
  isEmailAddress,
  subjectOf,
} from "./labels";
import {
  useAddEmailImage,
  useAttachFiles,
  useDetachFile,
  useDiscardEmail,
  useLoadEmailPreview,
  useSaveEmail,
  useSendEmail,
  useTestEmail,
} from "./queries";
import { RecipientField } from "./recipient-field";

const LOCALES: readonly Locale[] = ["en", "de"];

const count = (value: number) => value.toLocaleString("en-GB");

/** What the page holds of the draft between two saves. */
interface Held {
  /** The form as the admin has it. */
  form: Draft;
  /** The form as the API has it. */
  base: Draft;
  /** The editor exists and its text is known. */
  ready: boolean;
  /** The text in the editor, as a save sends it; `""` for none. */
  body: string;
  /** The text the API has, as the editor writes it. */
  baseBody: string;
}

const bodyOf = (text: RichText): string => (text.blank ? "" : text.html);

/** What went wrong outside a field, said above the form. */
interface Failure {
  title: string;
  text: string;
  /** Field problems of the API that the form has no place for. */
  fields?: [string, string[]][];
}

// --- Controls that sit inside a `Field` ------------------------------------------

function FieldSelect({
  value,
  onChange,
  disabled,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Select
      {...useControlProps()}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {children}
    </Select>
  );
}

function FieldInput(props: ComponentProps<typeof Input>) {
  return <Input {...useControlProps()} {...props} />;
}

function FieldTextarea(props: ComponentProps<typeof Textarea>) {
  return <Textarea {...useControlProps()} {...props} />;
}

/** A switch with its label and what it does. */
function LabelledSwitch({
  checked,
  onChange,
  disabled,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label: string;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="mt-0.5"
      />
      <div className="flex min-w-0 flex-col">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        {hint ? (
          <p id={`${id}-hint`} className="text-13 text-ink-muted">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}

// --- The test email ------------------------------------------------------------

function TestDialog({
  open,
  onClose,
  onSend,
}: {
  open: boolean;
  onClose: () => void;
  /** Saves the draft and sends the test; answers the address it went to. */
  onSend: (to: string | undefined) => Promise<string | null>;
}) {
  const own = useAdmin().email;
  const [to, setTo] = useState(own);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const address = to.trim().toLowerCase();

  function close(): void {
    setProblem(null);
    setTo(own);
    onClose();
  }

  async function send(): Promise<void> {
    if (address !== "" && !isEmailAddress(address)) {
      setProblem("This is not an email address.");
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      const went = await onSend(address === "" ? undefined : address);
      if (went !== null) {
        notify.success(`Test email sent to ${went}`);
        close();
      }
    } catch (error) {
      // `EMAIL_TEST_FAILED` carries the reason of the mail provider.
      if (!isSessionError(error)) setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) close();
      }}
    >
      <DialogContent size="sm">
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader
            title="Send a test email"
            description="The email goes to one address now, as it stands, with [Test] before the subject. It is not part of the history, and the recipients of the draft get nothing."
          />
          <DialogBody>
            <Field
              label="Send the test to"
              error={problem}
              hint="Left empty, it goes to your own address."
            >
              <FieldInput
                value={to}
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={EMAIL_RULES.address}
                onChange={(event) => {
                  setTo(event.target.value);
                  setProblem(null);
                }}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" size="lg" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="lg" loading={busy}>
              Send test email
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- The composer --------------------------------------------------------------

/**
 * A draft of the email composer (44). The form holds what the admin
 * typed; "Save as draft" sends all of it (`PATCH /emails/{id}`), and so do
 * Preview, Send test email and Send before they ask the API. The answer of
 * a save is the draft as stored: its text, cleaned, goes back into the
 * editor, and its `problems` are what the form marks as missing.
 */
export function Composer({
  email,
  settings,
  manage,
}: {
  email: ComposedEmail;
  /** `undefined` while the senders and the limits load. */
  settings: EmailComposerSettings | undefined;
  /** Whether the admin may change, test and send (`notifications.manage`). */
  manage: boolean;
}) {
  const router = useRouter();
  const ids = useId();
  const saveEmail = useSaveEmail(email.id);
  const sendEmail = useSendEmail(email.id);
  const discardEmail = useDiscardEmail(email.id);
  const loadPreview = useLoadEmailPreview(email.id);
  const testEmail = useTestEmail(email.id);
  const attach = useAttachFiles(email.id);
  const detach = useDetachFile(email.id);
  const addImage = useAddEmailImage(email.id);

  const editor = useRef<RichTextHandle | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [held, setHeld] = useState<Held>(() => {
    const form = draftOf(email);
    return { form, base: form, ready: false, body: "", baseBody: "" };
  });
  // The same for the handlers, which run between two renderings.
  const latest = useRef(held);
  // The draft of the API the form was last brought in line with.
  const adopted = useRef(email);
  const saving = useRef(false);

  const [failure, setFailure] = useState<Failure | null>(null);
  const [refusedCustomer, setRefusedCustomer] = useState<string | null>(null);
  const [senderRefused, setSenderRefused] = useState(false);
  const [preview, setPreview] = useState<EmailPreview | null>(null);
  const [testing, setTesting] = useState(false);
  const [confirming, setConfirming] = useState<"send" | "discard" | null>(null);
  // The addresses the API named when it refused to send a marketing email.
  const [withoutConsent, setWithoutConsent] = useState<string[] | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState<
    "save" | "preview" | "send" | "consent" | null
  >(null);

  function commit(next: Held): void {
    latest.current = next;
    setHeld(next);
  }

  function change(part: Partial<Draft>): void {
    const now = latest.current;
    commit({ ...now, form: { ...now.form, ...part } });
  }

  /**
   * Brings the form in line with a state of the draft the API answered.
   * What the admin did not change since the last state takes the answer;
   * what was changed stays as typed. The text of the API goes back into
   * the editor unless the admin typed on.
   */
  function adopt(next: ComposedEmail): void {
    adopted.current = next;
    const now = latest.current;
    const nextBase = draftOf(next);
    let { body, baseBody } = now;
    if (now.ready) {
      const normal = storedHtml(next.body, "email");
      if (now.body !== now.baseBody) {
        baseBody = normal;
      } else {
        if (normal !== now.body) {
          const text = editor.current?.load(
            next.body,
            next.images.map((image) => image.url),
          );
          body = text ? bodyOf(text) : normal;
        }
        baseBody = body;
      }
    }
    commit({
      ...now,
      form: mergedDraft(now.form, now.base, nextBase),
      base: nextBase,
      body,
      baseBody,
    });
  }

  // Files attached, a picture stored, another tab: the form follows the draft.
  const follow = useEffectEvent((next: ComposedEmail) => {
    if (next === adopted.current || saving.current) return;
    adopt(next);
  });
  useEffect(() => follow(email), [email]);

  const { form } = held;
  const marketing = form.category === "marketing";
  const changed = new Set<DraftField>(changedFields(form, held.base));
  if (held.ready && held.body !== held.baseBody) changed.add("body");
  const dirty = changed.size > 0;
  const problems = openProblems(email.problems, changed);
  const problemAt = (place: (typeof PROBLEM_PLACE)[EmailProblem["code"]]) => {
    const found = problems.find(
      (problem) => PROBLEM_PLACE[problem.code] === place,
    );
    return found ? (EMAIL_PROBLEM_TEXT[found.code] ?? found.message) : null;
  };
  const consent = problems.find((problem) => problem.code === "consent");
  const tooLong = held.body.length > EMAIL_RULES.body;
  const working = busy !== null;
  const locked = !manage || working;

  // --- Senders ---
  const senders = settings?.senders.filter((sender) => sender.isActive) ?? [];
  const chosen = senders.find((sender) => sender.id === form.senderId);
  const standardSignature =
    settings?.signature.text[form.locale] ??
    (form.locale === email.locale && !email.signature.custom
      ? (email.signature.text ?? "")
      : "");

  // --- Saving ---

  /** Says what a refused save or send was about. */
  function refused(title: string, error: unknown): void {
    if (isSessionError(error)) return;
    if (hasErrorCode(error, "EMAIL_RECIPIENT_INVALID")) {
      setRefusedCustomer(error.details?.customerId ?? null);
    }
    if (
      hasErrorCode(error, "EMAIL_SENDER_INVALID") &&
      error.details?.senderId
    ) {
      setSenderRefused(true);
    }
    const fields = Object.entries(fieldProblems(error));
    setFailure({ title, text: errorMessage(error), fields });
  }

  /** Saves the form. Answers the draft as stored, or `null` when it was refused. */
  async function save(): Promise<ComposedEmail | null> {
    const sent = latest.current;
    if (sent.body.length > EMAIL_RULES.body) {
      editor.current?.focus();
      return null;
    }
    setFailure(null);
    setRefusedCustomer(null);
    setSenderRefused(false);
    saving.current = true;
    try {
      const answer = await saveEmail.mutateAsync(inputOf(sent.form, sent.body));
      // The answer speaks of what was sent: what was typed since stays.
      latest.current = {
        ...latest.current,
        base: sent.form,
        baseBody: sent.body,
      };
      adopt(answer);
      return answer;
    } catch (error) {
      refused("The draft could not be saved", error);
      return null;
    } finally {
      saving.current = false;
    }
  }

  /** The draft as the API has it, saved first when the form differs. */
  async function saved(): Promise<ComposedEmail | null> {
    const now = latest.current;
    const differs =
      changedFields(now.form, now.base).size > 0 ||
      (now.ready && now.body !== now.baseBody);
    return differs ? save() : adopted.current;
  }

  async function onSave(): Promise<void> {
    setBusy("save");
    try {
      if (await save()) notify.success("Draft saved");
    } finally {
      setBusy(null);
    }
  }

  async function onPreview(): Promise<void> {
    setBusy("preview");
    try {
      // A reader cannot save, and has nothing unsaved.
      if (manage && !(await saved())) return;
      setPreview(await loadPreview.mutateAsync());
    } catch (error) {
      refused("The preview could not be loaded", error);
    } finally {
      setBusy(null);
    }
  }

  async function onTest(to: string | undefined): Promise<string | null> {
    if (!(await saved())) {
      setTesting(false);
      return null;
    }
    return (await testEmail.mutateAsync(to)).to;
  }

  async function onSend(): Promise<void> {
    setBusy("send");
    try {
      const draft = await saved();
      if (!draft) return;
      if (draft.problems.length > 0) {
        notify.info(
          "The email cannot be sent yet",
          "The form shows what is missing.",
        );
        return;
      }
      setConfirming("send");
    } finally {
      setBusy(null);
    }
  }

  async function send(): Promise<void> {
    setFailure(null);
    try {
      const sent = await sendEmail.mutateAsync();
      setLeaving(true);
      notify.success(
        sent.messages.length > 1
          ? `${sent.messages.length} emails are on their way`
          : "The email is on its way",
      );
    } catch (error) {
      if (isSessionError(error)) return;
      if (hasErrorCode(error, "EMAIL_MARKETING_CONSENT_MISSING")) {
        setWithoutConsent(error.details?.addresses ?? []);
        return;
      }
      if (hasErrorCode(error, "CONFLICT")) {
        setFailure({
          title: "The email was not sent",
          text: "The draft was changed in the meantime, in another tab or by another admin. It is shown here as it is now: check it and send again.",
        });
        return;
      }
      if (hasErrorCode(error, "SERVICE_UNAVAILABLE")) {
        setFailure({
          title: "The email was not sent",
          text: "The email could not be queued. Nothing was sent, and it is still a draft: try again.",
        });
        return;
      }
      if (hasErrorCode(error, "EMAIL_NOT_READY", "EMAIL_NOT_DRAFT")) {
        // The page reads the email again and shows what it is now.
        refused("The email was not sent", error);
        return;
      }
      throw error;
    }
  }

  /** Takes addresses out of To and saves, so that the API says what stands now. */
  async function removeFromTo(addresses: readonly string[]): Promise<void> {
    setBusy("consent");
    try {
      const now = latest.current;
      commit({ ...now, form: withoutAddresses(now.form, addresses) });
      if (await save()) {
        notify.success(
          `${plural(addresses.length, "address", "addresses")} removed from To`,
        );
      }
    } finally {
      setBusy(null);
    }
  }

  async function discard(): Promise<void> {
    await discardEmail.mutateAsync();
    setLeaving(true);
    notify.success("Draft discarded");
    router.replace(routes.emails);
  }

  // --- Files ---

  async function addFiles(files: File[]): Promise<void> {
    setFileProblem(null);
    const limits = settings?.limits;
    if (limits) {
      const endings = new Set(limits.attachmentEndings);
      const wrong = files.filter(
        (file) => !endings.has(file.name.split(".").pop()?.toLowerCase() ?? ""),
      );
      if (wrong.length > 0) {
        setFileProblem(
          `${wrong.map((file) => file.name).join(", ")} cannot be attached. An email carries files ending in ${limits.attachmentEndings.join(", ")}.`,
        );
        return;
      }
      if (email.attachments.length + files.length > limits.attachments) {
        setFileProblem(`An email carries ${limits.attachments} files at most.`);
        return;
      }
      const bytes =
        email.attachments.reduce((sum, file) => sum + file.size, 0) +
        files.reduce((sum, file) => sum + file.size, 0);
      if (bytes > limits.attachmentBytes) {
        setFileProblem(
          `The files of one email may have ${fileSize(limits.attachmentBytes)} together. With ${files.length === 1 ? "this file" : "these files"} it would be ${fileSize(bytes)}.`,
        );
        return;
      }
    }
    setProgress(0);
    try {
      await attach.mutateAsync({ files, onProgress: setProgress });
    } catch (error) {
      if (isSessionError(error)) return;
      setFileProblem(
        hasErrorCode(error, "FILE_TOO_LARGE")
          ? "One of the files is larger than the server takes in one upload."
          : errorMessage(error),
      );
    } finally {
      setProgress(null);
    }
  }

  async function removeFile(file: EmailAttachment): Promise<void> {
    setFileProblem(null);
    try {
      await detach.mutateAsync(file.id);
    } catch (error) {
      if (!isSessionError(error)) setFileProblem(errorMessage(error));
    }
  }

  const limits = settings?.limits;
  const attachedBytes = email.attachments.reduce(
    (sum, file) => sum + file.size,
    0,
  );
  const bodyError = tooLong
    ? `This text is ${count(held.body.length)} characters of HTML long. At most ${count(EMAIL_RULES.body)} fit: shorten it.`
    : problemAt("body");
  const bodyErrorId = `${ids}-body-error`;
  const copies = form.cc.length + form.bcc.length;
  const title = form.subject.trim() || "New email";
  const messages = marketing || form.individual ? form.to.length : 1;

  return (
    <>
      <UnsavedGuard when={manage && dirty && !leaving} />
      <PageHeader
        title={title}
        back={{ href: routes.emails, label: "Emails" }}
        badges={
          <>
            <Badge tone="neutral">Draft</Badge>
            {manage && dirty ? (
              <Badge tone="attention">Not saved yet</Badge>
            ) : null}
          </>
        }
        actions={
          <>
            <ActionButton
              permission="notifications.manage"
              variant="ghost"
              icon={<Trash2 />}
              disabled={working}
              onClick={() => setConfirming("discard")}
            >
              Discard draft
            </ActionButton>
            <Button
              icon={<Eye />}
              loading={busy === "preview"}
              disabled={working && busy !== "preview"}
              onClick={() => void onPreview()}
            >
              Preview
            </Button>
            <ActionButton
              permission="notifications.manage"
              icon={<FlaskConical />}
              disabled={working}
              blocked={
                form.subject.trim() === "" || held.body === ""
                  ? "A test needs a subject and a text."
                  : null
              }
              onClick={() => setTesting(true)}
            >
              Send test email
            </ActionButton>
            <ActionButton
              permission="notifications.manage"
              loading={busy === "save"}
              disabled={!dirty || (working && busy !== "save")}
              onClick={() => void onSave()}
            >
              Save as draft
            </ActionButton>
            <ActionButton
              permission="notifications.manage"
              variant="primary"
              icon={<Send />}
              loading={busy === "send"}
              disabled={working && busy !== "send"}
              blocked={
                problems.length > 0
                  ? "The email cannot be sent yet: the form shows what is missing."
                  : tooLong
                    ? "The text is too long."
                    : null
              }
              onClick={() => void onSend()}
            >
              Send
            </ActionButton>
          </>
        }
      />
      <PageBody className="gap-4">
        {failure ? (
          <Alert tone="danger" title={failure.title}>
            <p>{failure.text}</p>
            {failure.fields && failure.fields.length > 0 ? (
              <ul className="mt-1 list-disc pl-4">
                {failure.fields.map(([field, texts]) => (
                  <li key={field}>
                    <span className="font-mono text-xs">{field}</span>:{" "}
                    {texts.join(", ")}
                  </li>
                ))}
              </ul>
            ) : null}
          </Alert>
        ) : null}

        {problems.length > 0 ? (
          <Alert
            tone="warning"
            title="Before this email can be sent"
            actions={
              consent?.addresses?.length && manage ? (
                <Button
                  loading={busy === "consent"}
                  disabled={working && busy !== "consent"}
                  onClick={() => void removeFromTo(consent.addresses ?? [])}
                >
                  Remove{" "}
                  {consent.addresses.length === 1
                    ? "this address"
                    : `these ${consent.addresses.length} addresses`}{" "}
                  from To
                </Button>
              ) : null
            }
          >
            <ul className="list-disc pl-4">
              {problems.map((problem) => (
                <li key={problem.code}>
                  {EMAIL_PROBLEM_TEXT[problem.code] ?? problem.message}
                  {problem.addresses?.length ? (
                    <span className="[overflow-wrap:anywhere]">
                      {" "}
                      {problem.addresses.join(", ")}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <Card>
          <CardHeader title="Message" />
          <CardBody className="flex flex-col gap-4">
            <div className="grid gap-4 md:grid-cols-3">
              <Field
                label="From"
                error={
                  senderRefused
                    ? "This sender does not exist any more or is switched off. Choose another."
                    : problemAt("senderId")
                }
                hint={
                  chosen
                    ? `${chosen.address}${chosen.replyTo ? ` · answers go to ${chosen.replyTo}` : ""}`
                    : undefined
                }
              >
                <FieldSelect
                  value={form.senderId}
                  disabled={locked}
                  onChange={(senderId) => {
                    change({ senderId });
                    setSenderRefused(false);
                  }}
                >
                  {chosen ? null : (
                    <option value={form.senderId}>
                      {settings
                        ? "Not available any more"
                        : (email.from?.name ?? "Loading the senders")}
                    </option>
                  )}
                  {senders.map((sender) => (
                    <option key={sender.id} value={sender.id}>
                      {sender.name}
                    </option>
                  ))}
                </FieldSelect>
              </Field>
              <Field label="Category" hint={CATEGORY_HELP[form.category]}>
                <FieldSelect
                  value={form.category}
                  disabled={locked}
                  onChange={(value) =>
                    change({ category: value as EmailCategory })
                  }
                >
                  {EMAIL_CATEGORIES.map((value) => (
                    <option key={value} value={value}>
                      {CATEGORY_LABEL[value]}
                    </option>
                  ))}
                </FieldSelect>
              </Field>
              <Field
                label="Language"
                hint="Of the signature and of the foot. Write the text in this language."
              >
                <FieldSelect
                  value={form.locale}
                  disabled={locked}
                  onChange={(value) => change({ locale: value as Locale })}
                >
                  {LOCALES.map((locale) => (
                    <option key={locale} value={locale}>
                      {LOCALE_LABEL[locale]}
                    </option>
                  ))}
                </FieldSelect>
              </Field>
            </div>

            <RecipientField
              label="To"
              required
              recipients={form.to}
              onChange={(to) => change({ to })}
              max={EMAIL_RULES.to}
              taken={
                marketing
                  ? []
                  : [
                      { label: "CC", recipients: form.cc },
                      { label: "BCC", recipients: form.bcc },
                    ]
              }
              marketing={marketing}
              refusedCustomerId={refusedCustomer}
              error={problemAt("to")}
              hint={
                marketing
                  ? "A marketing email goes only to addresses that asked for news. After a save, the ones that did not are marked."
                  : "Find a customer by name or address, or type any email address."
              }
              disabled={locked}
            />

            {marketing ? (
              <p className="text-13 text-ink-muted">
                A marketing email goes to each recipient separately and has no
                CC or BCC.
                {copies > 0
                  ? ` The ${plural(copies, "address", "addresses")} in CC and BCC of this draft ${copies === 1 ? "is" : "are"} removed with the next save.`
                  : ""}
              </p>
            ) : (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  <RecipientField
                    label="CC"
                    recipients={form.cc}
                    onChange={(cc) => change({ cc })}
                    max={EMAIL_RULES.copies}
                    taken={[
                      { label: "To", recipients: form.to },
                      { label: "BCC", recipients: form.bcc },
                    ]}
                    refusedCustomerId={refusedCustomer}
                    error={problemAt("copies")}
                    disabled={locked}
                  />
                  <RecipientField
                    label="BCC"
                    recipients={form.bcc}
                    onChange={(bcc) => change({ bcc })}
                    max={EMAIL_RULES.copies}
                    taken={[
                      { label: "To", recipients: form.to },
                      { label: "CC", recipients: form.cc },
                    ]}
                    refusedCustomerId={refusedCustomer}
                    disabled={locked}
                  />
                </div>
                <LabelledSwitch
                  label="Send separately to each recipient"
                  checked={form.individual}
                  disabled={locked}
                  onChange={(individual) => change({ individual })}
                  hint={
                    form.individual
                      ? "Each address in To gets its own email and sees no other address. CC and BCC are not possible."
                      : "One email goes to everybody in To, with the copies. The recipients see each other's addresses."
                  }
                />
              </>
            )}

            <Field
              label="Subject"
              required
              error={problemAt("subject")}
              aside={
                form.subject.length > EMAIL_RULES.subject - 40 ? (
                  <span className="text-xs text-ink-subtle tabular">
                    {form.subject.length} of {EMAIL_RULES.subject}
                  </span>
                ) : null
              }
            >
              <FieldInput
                value={form.subject}
                disabled={locked}
                maxLength={EMAIL_RULES.subject}
                lang={form.locale}
                onChange={(event) => change({ subject: event.target.value })}
              />
            </Field>

            <div className="flex min-w-0 flex-col gap-1">
              <span
                id={`${ids}-body-label`}
                className="text-13 font-medium text-ink"
              >
                Text
                <span aria-hidden="true" className="ml-0.5 text-danger-fg">
                  *
                </span>
              </span>
              <RichTextEditor
                ref={editor}
                label="Text of the email"
                lang={form.locale}
                format="email"
                initialHtml={email.body}
                editable={manage}
                pictures={
                  manage
                    ? {
                        urls: email.images.map((image) => image.url),
                        upload: async (file) =>
                          (await addImage.mutateAsync(file)).url,
                      }
                    : { urls: email.images.map((image) => image.url) }
                }
                invalid={Boolean(bodyError)}
                describedBy={bodyError ? bodyErrorId : undefined}
                onReady={(text) => {
                  const body = bodyOf(text);
                  commit({
                    ...latest.current,
                    ready: true,
                    body,
                    baseBody: body,
                  });
                }}
                onChange={(text) =>
                  commit({ ...latest.current, body: bodyOf(text) })
                }
              />
              {bodyError ? (
                <p id={bodyErrorId} className="text-13 text-danger-fg">
                  {bodyError}
                </p>
              ) : null}
              <p className="text-xs leading-snug text-ink-subtle">
                The email is drawn in the type and the colours of the
                shop&apos;s emails: colours, fonts and sizes of a pasted text
                are left out, and so is a picture that was not inserted with the
                Picture button.
              </p>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Signature"
            description="The lines the email ends with, above the foot with the company details."
          />
          <CardBody className="flex flex-col gap-4">
            <LabelledSwitch
              label="End the email with a signature"
              checked={form.signatureEnabled}
              disabled={locked}
              onChange={(signatureEnabled) => change({ signatureEnabled })}
            />
            {form.signatureEnabled ? (
              <Field
                label={
                  form.signatureKind === "standard"
                    ? `Standard signature, ${LOCALE_LABEL[form.locale]}`
                    : "Signature of this email"
                }
                hint={
                  form.signatureKind === "stored"
                    ? "This email has lines of its own. They show here after the next save. Type to replace them."
                    : form.signatureKind === "own"
                      ? "Written for this email only. Plain text; web and email addresses become links."
                      : standardSignature.trim() === ""
                        ? `The settings have no ${LOCALE_LABEL[form.locale]} signature: the email ends without one. Type here to give this email its own.`
                        : "From the settings. Type here to write other lines for this email only."
                }
                aside={
                  form.signatureKind !== "standard" && manage ? (
                    <button
                      type="button"
                      disabled={working}
                      onClick={() =>
                        change({ signatureKind: "standard", signatureText: "" })
                      }
                      className="rounded-xs text-13 font-medium text-link underline-offset-2 hover:underline disabled:opacity-50"
                    >
                      Use the standard signature
                    </button>
                  ) : null
                }
              >
                <FieldTextarea
                  value={
                    form.signatureKind === "own"
                      ? form.signatureText
                      : form.signatureKind === "stored"
                        ? ""
                        : standardSignature
                  }
                  disabled={locked}
                  rows={5}
                  maxLength={EMAIL_RULES.signature}
                  lang={form.locale}
                  onChange={(event) =>
                    change({
                      signatureKind: "own",
                      signatureText: event.target.value,
                    })
                  }
                />
              </Field>
            ) : (
              <p className="text-13 text-ink-muted">
                The email ends with its text. The foot with the company details
                stays.
              </p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Attachments"
            description={
              limits
                ? `At most ${limits.attachments} files and ${fileSize(limits.attachmentBytes)} together. ${email.attachments.length > 0 ? `${plural(email.attachments.length, "file")}, ${fileSize(attachedBytes)} so far.` : ""}`
                : undefined
            }
            actions={
              <ActionButton
                permission="notifications.manage"
                icon={<Paperclip />}
                loading={attach.isPending}
                disabled={working || detach.isPending}
                blocked={
                  limits && email.attachments.length >= limits.attachments
                    ? `An email carries ${limits.attachments} files at most.`
                    : null
                }
                onClick={() => fileInput.current?.click()}
              >
                Attach files
              </ActionButton>
            }
          />
          <CardBody className="flex flex-col gap-3">
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={limits?.attachmentEndings
                .map((ending) => `.${ending}`)
                .join(",")}
              disabled={!manage}
              className="sr-only"
              tabIndex={-1}
              aria-label="Choose files to attach"
              onChange={(event) => {
                const picked = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (picked.length > 0) void addFiles(picked);
              }}
            />
            {progress !== null ? (
              <p role="status" className="text-13 text-ink-muted tabular">
                Uploading… {Math.round(progress * 100)} %
              </p>
            ) : null}
            {fileProblem ? (
              <Alert tone="danger" title="The files were not attached">
                {fileProblem}
              </Alert>
            ) : null}
            {email.attachments.length > 0 ? (
              <AttachmentList
                emailId={email.id}
                attachments={email.attachments}
                onRemove={manage ? (file) => void removeFile(file) : undefined}
                disabled={working || attach.isPending || detach.isPending}
              />
            ) : (
              <p className="text-13 text-ink-muted">
                No file is attached.
                {limits
                  ? ` Allowed: ${limits.attachmentEndings.join(", ")}.`
                  : ""}
              </p>
            )}
            <p className="text-xs leading-snug text-ink-subtle">
              A file is stored with the draft at once, without a save.
            </p>
          </CardBody>
        </Card>
      </PageBody>

      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent size="xl">
          <DialogHeader
            title="Preview"
            description="The email as its readers get it, with the look of the shop, the signature and the foot. Nothing is sent by a preview."
          />
          <DialogBody>
            {preview ? (
              <EmailPreviewFrame preview={preview} locale={email.locale} />
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button size="lg" onClick={() => setPreview(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TestDialog
        open={testing}
        onClose={() => setTesting(false)}
        onSend={onTest}
      />

      <ConfirmDialog
        open={confirming === "send"}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        title={
          messages > 1
            ? `Send ${messages} emails now?`
            : `Send this email to ${plural(form.to.length, "recipient")} now?`
        }
        description={
          <>
            It cannot be changed, stopped or sent again afterwards.{" "}
            {marketing || form.individual
              ? "Each recipient gets an email of their own and sees no other address."
              : form.to.length > 1
                ? "All recipients get the same email and see each other's addresses."
                : ""}
          </>
        }
        facts={[
          {
            label: "From",
            value: email.from
              ? `${email.from.name} <${email.from.address}>`
              : "—",
          },
          {
            label: "Recipients in To",
            value: form.to.length,
            strong: true,
          },
          ...(!marketing && copies > 0
            ? [{ label: "In CC and BCC", value: copies }]
            : []),
          { label: "Subject", value: subjectOf(form) },
          ...(email.attachments.length > 0
            ? [
                {
                  label: "Attached",
                  value: plural(email.attachments.length, "file"),
                },
              ]
            : []),
        ]}
        confirmLabel={
          messages > 1 ? `Send ${messages} emails` : "Send the email"
        }
        onConfirm={send}
      />

      <ConfirmDialog
        open={confirming === "discard"}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        title="Discard this draft?"
        description={`The draft “${subjectOf(form)}” is deleted with its text${email.attachments.length > 0 ? `, its ${plural(email.attachments.length, "file")}` : ""} and its pictures. This cannot be undone. Nothing was sent.`}
        confirmLabel="Discard the draft"
        tone="danger"
        onConfirm={discard}
      />

      <ConfirmDialog
        open={withoutConsent !== null}
        onOpenChange={(open) => {
          if (!open) setWithoutConsent(null);
        }}
        title="Nothing was sent: some recipients did not ask for news"
        description="A marketing email goes only to addresses that asked for news. These did not, or unsubscribed. Remove them from To, then send again."
        confirmLabel={
          withoutConsent && withoutConsent.length === 1
            ? "Remove the address from To"
            : "Remove them from To"
        }
        cancelLabel="Keep them"
        canConfirm={Boolean(withoutConsent?.length)}
        onConfirm={async () => {
          await removeFromTo(withoutConsent ?? []);
        }}
      >
        <ul className="glass-inset max-h-48 overflow-y-auto rounded-lg px-3 py-2 text-13 [overflow-wrap:anywhere] text-ink">
          {(withoutConsent ?? []).map((address) => (
            <li key={address}>{address}</li>
          ))}
        </ul>
      </ConfirmDialog>
    </>
  );
}
