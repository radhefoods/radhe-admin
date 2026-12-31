"use client";

import { Download, FilePlus2, Plus, ScrollText, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  useDeferredValue,
  useEffect,
  useId,
  useState,
  type ReactNode,
} from "react";
import { useWatch, type Control } from "react-hook-form";
import { z } from "zod";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import { BilingualField, UnsavedGuard } from "@/components/form/fields";
import {
  FormError,
  TextareaField,
  useFollowRecord,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Textarea } from "@/components/ui/input";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import {
  Alert,
  Card,
  CardBody,
  EmptyState,
  Fact,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import type {
  AdminRef,
  LegalDocument,
  LegalDocumentSummary,
  Locale,
  UpdateLegalDocumentInput,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { LOCALE_LABEL } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { translatedDefaults } from "@/lib/validation";
import {
  CONTENT_MAX,
  NOTE_MAX,
  STILL_IN_FORCE,
  TITLE_MAX,
  hasText,
  languagesText,
  legalTypeMeta,
  onlyLanguage,
  previousVersion,
  toContent,
  toTitle,
  versionName,
} from "./legal";
import { LegalCompare } from "./legal-compare";
import { MarkdownText } from "./markdown";
import { NewVersionDialog } from "./new-version-dialog";
import {
  useCreateLegalVersion,
  useDeleteLegalDocument,
  useDownloadLegalVersion,
  useLegalDocument,
  useLegalDocuments,
  usePublishLegalDocument,
  useUpdateLegalDocument,
} from "./queries";
import { VersionCompare } from "./version-changes";

/** What the API answers to a draft that a later published version overtook. */
const NEWER_PUBLISHED =
  "A newer version is already published. Create a new draft from this text.";

const atMost = (max: number) =>
  `At most ${max.toLocaleString("en")} characters.`;

// The rules of the API for a draft (documentation, 6).
export const draftSchema = z.object({
  title: z.object({
    en: z
      .string()
      .trim()
      .min(1, "The English title is required.")
      .max(TITLE_MAX, atMost(TITLE_MAX)),
    de: z.string().trim().max(TITLE_MAX, atMost(TITLE_MAX)),
  }),
  content: z.object({
    en: z.string().max(CONTENT_MAX, atMost(CONTENT_MAX)),
    de: z.string().max(CONTENT_MAX, atMost(CONTENT_MAX)),
  }),
  note: z.string().trim().max(NOTE_MAX, atMost(NOTE_MAX)),
});

export type DraftFormValues = z.input<typeof draftSchema>;

export function draftDefaults(document: LegalDocument): DraftFormValues {
  return {
    title: translatedDefaults(document.title),
    content: translatedDefaults(document.content),
    note: document.note ?? "",
  };
}

/** Only what changed. A language without text is left out of its field. */
export function toDraftPatch(
  values: DraftFormValues,
  document: LegalDocument,
): UpdateLegalDocumentInput {
  const before = draftDefaults(document);
  const patch: UpdateLegalDocumentInput = {};
  if (
    values.title.en !== before.title.en ||
    values.title.de !== before.title.de
  ) {
    patch.title = toTitle(values.title);
  }
  if (
    values.content.en !== before.content.en ||
    values.content.de !== before.content.de
  ) {
    patch.content = toContent(values.content);
  }
  // An emptied note is removed: `null` clears it (6).
  if (values.note !== (before.note ?? "")) patch.note = values.note || null;
  return patch;
}

const LANGUAGES: readonly Locale[] = ["en", "de"];

/** What a version needs before it is published: its text, in one language at least. */
const TEXT_NEEDED = "The text is needed, in English or German, to publish.";

/**
 * One language is enough to publish (6). The shop then shows that text to
 * readers of the other language, and the panel says so.
 */
function OneLanguageHint({
  content,
}: {
  content: { en?: string | null; de?: string | null };
}) {
  const only = onlyLanguage(content);
  if (!only) return null;
  return (
    <p className="text-13 text-ink-muted" role="status">
      Only the {LOCALE_LABEL[only]} text is written. Readers of the other
      language will see this text.
    </p>
  );
}

function WrittenIn({ control }: { control: Control<DraftFormValues> }) {
  const content = useDeferredValue(useWatch({ control, name: "content" }));
  return <OneLanguageHint content={content} />;
}

function Person({ value }: { value: AdminRef | null }) {
  return value ? (
    value.name
  ) : (
    <span className="text-ink-subtle">Not known</span>
  );
}

/** Both languages as customers read them, next to each other. */
function RenderedText({
  content,
}: {
  content: { en?: string | null; de?: string | null };
}) {
  const only = onlyLanguage(content);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {LANGUAGES.map((language) => {
        const text = content[language];
        return (
          <Card key={language} aria-label={`${LOCALE_LABEL[language]} text`}>
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5 sm:px-5">
              <h3 className="text-13 font-semibold text-ink">
                {LOCALE_LABEL[language]}
              </h3>
              {hasText(text) ? null : <Badge tone="attention">Missing</Badge>}
            </div>
            <CardBody>
              {hasText(text) ? (
                <MarkdownText lang={language}>{text ?? ""}</MarkdownText>
              ) : (
                <p className="py-6 text-center text-13 text-ink-muted">
                  {only
                    ? `There is no ${LOCALE_LABEL[language]} text. Readers of ${LOCALE_LABEL[language]} will see the ${LOCALE_LABEL[only]} text.`
                    : "There is no text yet. A version cannot be published without its text in English or German."}
                </p>
              )}
            </CardBody>
          </Card>
        );
      })}
    </div>
  );
}

function Frame({
  document,
  description,
  actions,
  children,
}: {
  document: LegalDocument;
  description: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader
        back={{ href: routes.legal, label: "Legal texts" }}
        title={versionName(document)}
        // Draft, Active or Archived: where the version stands in the history.
        badges={<StatusBadge kind="legalState" value={document.state} />}
        description={description}
        actions={actions}
      />
      {children}
    </>
  );
}

/** The version as a file for the records, in each language it has a text in. */
function Downloads({ document }: { document: LegalDocument }) {
  const download = useDownloadLegalVersion();
  if (document.languages.length === 0) {
    return <span className="text-ink-muted">No text to download yet</span>;
  }
  return (
    <span className="flex flex-wrap gap-1.5">
      {document.languages.map((locale) => (
        <Button
          key={locale}
          size="sm"
          icon={<Download />}
          aria-label={`Download version ${document.version} in ${LOCALE_LABEL[locale]}`}
          loading={download.isPending && download.variables?.locale === locale}
          disabled={download.isPending}
          onClick={() => download.mutate({ document, locale })}
        >
          {LOCALE_LABEL[locale]} (Markdown)
        </Button>
      ))}
    </span>
  );
}

// --- A draft: the editor -----------------------------------------------------

function LivePreview({ control }: { control: Control<DraftFormValues> }) {
  const content = useDeferredValue(useWatch({ control, name: "content" }));
  return <RenderedText content={content} />;
}

function LiveCompare({
  control,
  document,
  others,
  previous,
}: {
  control: Control<DraftFormValues>;
  document: LegalDocument;
  others: readonly LegalDocumentSummary[];
  previous: LegalDocumentSummary | null;
}) {
  const title = useDeferredValue(useWatch({ control, name: "title" }));
  const content = useDeferredValue(useWatch({ control, name: "content" }));
  return (
    <LegalCompare
      current={{
        type: document.type,
        version: document.version,
        status: document.status,
        title,
        content,
        live: true,
      }}
      others={others}
      defaultOtherId={previous?.id ?? null}
    />
  );
}

function DraftEditor({
  document,
  others,
  previous,
  accepted,
  onDone,
}: {
  document: LegalDocument;
  others: readonly LegalDocumentSummary[];
  previous: LegalDocumentSummary | null;
  /** True for the texts customers accept at checkout; the others inform. */
  accepted: boolean;
  /** The draft was published: the page shows it as it now is. */
  onDone: () => void;
}) {
  const router = useRouter();
  const summaryId = useId();
  const update = useUpdateLegalDocument(document.id);
  const publish = usePublishLegalDocument(document.id);
  const remove = useDeleteLegalDocument();
  const restart = useCreateLegalVersion();
  const form = useZodForm(draftSchema, {
    defaultValues: draftDefaults(document),
  });
  const [tab, setTab] = useState("write");
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  // The summary of changes as the confirmation of publishing asks for it.
  const [summary, setSummary] = useState("");
  // The API refused to publish: a later version is published (its number).
  const [overtakenBy, setOvertakenBy] = useState<number | null>(null);
  const [restartError, setRestartError] = useState<unknown>(null);

  const dirty = form.formState.isDirty;
  // The draft changed underneath (another tab or admin): untouched fields
  // follow, what was typed stays.
  useFollowRecord(form, document, draftDefaults);
  // Another admin published this version while it was open here.
  const publishedMeanwhile = document.status === "published";
  useEffect(() => {
    if (publishedMeanwhile && !dirty) onDone();
  }, [publishedMeanwhile, dirty, onDone]);

  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    setRefused(null);
    const patch = toDraftPatch(values, document);
    if (Object.keys(patch).length === 0) {
      form.reset(values);
      return;
    }
    const saved = await update.mutateAsync(patch);
    form.reset(draftDefaults(saved));
    notify.success(
      "Draft saved",
      "Customers see nothing of it until it is published.",
    );
  });

  const type = legalTypeMeta(document.type);
  // One language is enough: the shop shows it to readers of the other.
  const written = onlyLanguage(document.content);
  const noText = !hasText(document.content.en) && !hasText(document.content.de);
  // The version that applies now: publishing this draft archives it.
  const active = others.find((entry) => entry.state === "active") ?? null;
  // A draft that a later published version overtook can never be published:
  // it would be archived in the same breath (`409 LEGAL_VERSION_SUPERSEDED`).
  const newer =
    overtakenBy ??
    (active && active.version > document.version ? active.version : null);
  const publishBlocked = publishedMeanwhile
    ? "This version is published already."
    : newer !== null
      ? NEWER_PUBLISHED
      : dirty
        ? "Save your changes first."
        : noText
          ? TEXT_NEEDED
          : null;

  /** A new draft with the title and the text of this one, as it is saved. */
  async function startAgain() {
    setRestartError(null);
    try {
      const created = await restart.mutateAsync({
        type: document.type,
        from: null,
        source: { title: document.title, content: document.content },
        note: document.note ?? undefined,
      });
      notify.success(
        `Version ${created.version} created as a draft`,
        `It has the text of version ${document.version}, which stays a draft until you delete it.`,
      );
      router.push(routes.legalDocument(created.id));
    } catch (error) {
      setRestartError(error);
    }
  }

  return (
    <Frame
      document={document}
      description="A draft. Customers do not see it, and it can change, until it is published."
      actions={
        <Button
          variant="danger-outline"
          icon={<Trash2 />}
          disabled={publishedMeanwhile}
          onClick={() => setDeleting(true)}
        >
          Delete the draft
        </Button>
      }
    >
      <form
        noValidate
        onSubmit={(event) => {
          void onSubmit(event).then(() => {
            // A problem in the text is shown where the text is written.
            if (form.formState.errors.content) setTab("write");
          });
        }}
        className="flex flex-col"
      >
        <UnsavedGuard when={dirty} />
        <PageBody className="pb-6">
          {publishedMeanwhile && dirty ? (
            <Alert
              tone="danger"
              title="This version was published while you were editing"
            >
              A published version can never change, so what you typed cannot be
              saved here. Copy what you still need, then start a new version
              from the list of legal texts.
            </Alert>
          ) : null}

          {newer !== null && !publishedMeanwhile ? (
            <Alert
              tone="warning"
              title="A newer version is already published"
              actions={
                <ActionButton
                  permission="legal.manage"
                  variant="primary"
                  icon={<FilePlus2 />}
                  loading={restart.isPending}
                  blocked={dirty ? "Save your changes first." : null}
                  onClick={() => void startAgain()}
                >
                  Create a new draft from this text
                </ActionButton>
              }
            >
              Version {newer} of the {type.short} is published, so version{" "}
              {document.version} cannot be published any more: it would be
              archived at once. Create a new draft from this text: it gets the
              next number, with the title and the text saved here.
              {restartError ? (
                <span className="mt-1 block font-medium text-danger-fg">
                  The new draft was not created. {errorMessage(restartError)}
                </span>
              ) : null}
            </Alert>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <BilingualField
              form={form}
              name="title"
              label="Title"
              hint="The heading customers see above the text."
              requiredEn
              maxLength={TITLE_MAX}
            />
            <TextareaField
              form={form}
              name="note"
              label="Summary of changes"
              hint="What changed against the version before. It is kept with the version; customers never see it."
              optional
              rows={1}
              maxLength={NOTE_MAX}
              className="min-h-9"
            />
          </div>

          <Tabs
            value={tab}
            onValueChange={setTab}
            className="flex flex-col gap-4"
          >
            <TabsList>
              <TabsTrigger value="write">Write</TabsTrigger>
              <TabsTrigger value="preview">Preview</TabsTrigger>
              <TabsTrigger value="changes">
                {previous
                  ? `Changes since version ${previous.version}`
                  : "Changes"}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="write">
              <BilingualField
                form={form}
                name="content"
                label="Text"
                hint="Markdown: # for headings, **bold**, lists with -, [links](https://…), tables. HTML is not shown. One language is enough to publish; the other can follow."
                multiline
                mono
                rows={24}
                maxLength={CONTENT_MAX}
              />
              <div className="mt-2">
                <WrittenIn control={form.control} />
              </div>
            </TabsContent>
            <TabsContent value="preview">
              <LivePreview control={form.control} />
            </TabsContent>
            <TabsContent value="changes">
              <LiveCompare
                control={form.control}
                document={document}
                others={others}
                previous={previous}
              />
            </TabsContent>
          </Tabs>

          <FormError state={state} />
          {refused ? (
            <Alert tone="danger" title="This version cannot be published yet">
              {refused}
            </Alert>
          ) : null}
        </PageBody>

        <div
          className={cn(
            gutter,
            "sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-glass-line bg-glass py-3 backdrop-blur-xl",
          )}
        >
          <p className="text-13 text-ink-muted" aria-live="polite">
            {dirty
              ? "Changes are not saved yet."
              : `Saved ${formatDateTime(document.updatedAt)}.`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              variant={dirty ? "primary" : "secondary"}
              size="lg"
              loading={pending}
              disabled={!dirty || publishedMeanwhile}
            >
              Save the draft
            </Button>
            <ActionButton
              permission="legal.manage"
              variant={dirty ? "secondary" : "primary"}
              size="lg"
              blocked={publishBlocked}
              onClick={() => {
                setRefused(null);
                setSummary(document.note ?? "");
                setPublishing(true);
              }}
            >
              Publish
            </ActionButton>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={publishing}
        onOpenChange={setPublishing}
        title={`Publish version ${document.version} of the ${type.short}?`}
        description={
          <>
            {accepted
              ? "Customers accept this version from now on, with their next order."
              : "The shop shows this version from now on."}{" "}
            {active
              ? `The current version ${active.version} will be archived and stays unchanged. `
              : null}
            A published version can never change: a correction is a new version.
          </>
        }
        facts={[
          { label: "Text", value: type.label },
          { label: "Version", value: document.version },
          {
            label: "Replaces",
            value: active
              ? `Version ${active.version}, valid since ${formatDate(active.validFrom)}`
              : "Nothing: the first published version",
          },
          {
            label: "Languages",
            value: written
              ? `${LOCALE_LABEL[written]} only: readers of the other language will see this text`
              : "English and German",
          },
        ]}
        confirmLabel={`Publish version ${document.version}`}
        canConfirm={summary.trim().length <= NOTE_MAX}
        onConfirm={async () => {
          const note = summary.trim();
          try {
            // The summary as written here is saved with the draft first.
            if (note !== (document.note ?? "")) {
              const saved = await update.mutateAsync({ note: note || null });
              form.reset(draftDefaults(saved));
            }
            await publish.mutateAsync();
          } catch (error) {
            if (hasErrorCode(error, "LEGAL_VERSION_SUPERSEDED")) {
              // A later version was published meanwhile: the page says so
              // and offers the new draft.
              setOvertakenBy(
                error.details?.current ?? active?.version ?? document.version,
              );
              return;
            }
            if (!hasErrorCode(error, "VALIDATION_FAILED")) throw error;
            // The only rule of publishing: the text must be there, in one
            // language at least.
            setTab("write");
            setRefused(
              "A legal text needs its text, in English or German, before it is published. Write it, save the draft and publish again.",
            );
            form.setError("content.en", {
              type: "server",
              message: TEXT_NEEDED,
            });
            return;
          }
          notify.success(
            `Version ${document.version} of the ${type.short} is published`,
            accepted
              ? "Customers accept it from now on."
              : "The shop shows it from now on.",
          );
          onDone();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor={summaryId} className="text-13 font-medium text-ink">
            Summary of changes
            <span className="ml-1.5 font-normal text-ink-subtle">optional</span>
          </label>
          <Textarea
            id={summaryId}
            rows={3}
            maxLength={NOTE_MAX}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            aria-describedby={`${summaryId}-hint`}
            className="min-h-0"
          />
          <p id={`${summaryId}-hint`} className="text-13 text-ink-subtle">
            {previous
              ? `What changed against version ${previous.version}.`
              : "What this first version is."}{" "}
            It is kept with the version for good and shown in the history;
            customers never see it.
          </p>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete the draft of version ${document.version}?`}
        description={`The draft of the ${type.short} is removed for good, with everything written in it. Published versions are not touched.`}
        confirmLabel="Delete the draft"
        cancelLabel="Keep it"
        tone="danger"
        onConfirm={async () => {
          await remove.mutateAsync(document.id);
          notify.success(`Draft of version ${document.version} deleted`);
          router.replace(routes.legal);
        }}
      />
    </Frame>
  );
}

// --- A published version, or a draft without the right to change it ---------

function ReadOnlyDocument({
  document,
  accepted,
  versions,
  others,
  previous,
}: {
  document: LegalDocument;
  /** True for the texts customers accept at checkout; the others inform. */
  accepted: boolean;
  /** Every version of the type, newest first. */
  versions: readonly LegalDocumentSummary[];
  others: readonly LegalDocumentSummary[];
  previous: LegalDocumentSummary | null;
}) {
  const [starting, setStarting] = useState(false);
  const { state, supersededBy } = document;
  const published = state !== "draft";

  return (
    <Frame
      document={document}
      description={
        state === "active"
          ? accepted
            ? "The active version: customers accept it at checkout. A published version can never change: a correction is a new version."
            : "The active version: the shop shows it. A published version can never change: a correction is a new version."
          : state === "archived"
            ? accepted
              ? "An archived version: orders placed while it was in force refer to it. It can be read, compared and downloaded, and never changes."
              : "An archived version: the shop showed it until a newer one was published. It can be read, compared and downloaded, and never changes."
            : "A draft. Customers do not see it until it is published."
      }
      actions={
        <ActionButton
          permission="legal.manage"
          variant={published ? "primary" : "secondary"}
          icon={<Plus />}
          onClick={() => setStarting(true)}
        >
          New version
        </ActionButton>
      }
    >
      <PageBody>
        <Card>
          <CardBody>
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
              <Fact label="Title, English">{document.title.en}</Fact>
              <Fact label="Title, German">
                {document.title.de ? (
                  <span lang="de">{document.title.de}</span>
                ) : (
                  <Badge tone="attention">Missing</Badge>
                )}
              </Fact>
              <Fact label="Created">
                <DateTime value={document.createdAt} />
              </Fact>
              <Fact label="Created by">
                <Person value={document.createdByAdmin} />
              </Fact>
              <Fact label="Valid from">
                {published ? (
                  <DateTime value={document.validFrom} />
                ) : (
                  <span className="text-ink-muted">Not published</span>
                )}
              </Fact>
              <Fact label="Valid until">
                {state === "active" ? (
                  STILL_IN_FORCE
                ) : state === "archived" ? (
                  <>
                    <DateTime value={document.validUntil} />
                    {supersededBy ? (
                      <>
                        {", replaced by "}
                        <Link
                          href={routes.legalDocument(supersededBy.id)}
                          className="font-medium text-link hover:underline"
                        >
                          version {supersededBy.version}
                        </Link>
                      </>
                    ) : null}
                  </>
                ) : (
                  <span className="text-ink-muted">—</span>
                )}
              </Fact>
              <Fact label="Modified by">
                <Person value={document.modifiedByAdmin} />
              </Fact>
              <Fact label="Published by">
                {published ? (
                  <Person value={document.publishedByAdmin} />
                ) : (
                  <span className="text-ink-muted">Not published</span>
                )}
              </Fact>
              <Fact label="Languages">{languagesText(document.languages)}</Fact>
              <Fact label="Download">
                <Downloads document={document} />
              </Fact>
              <Fact
                label="Summary of changes"
                className="sm:col-span-2 lg:col-span-4"
              >
                {document.note ? (
                  <span className="whitespace-pre-line">{document.note}</span>
                ) : (
                  <span className="text-ink-subtle">No summary</span>
                )}
              </Fact>
            </dl>
          </CardBody>
        </Card>

        <Tabs defaultValue="text" className="flex flex-col gap-4">
          <TabsList>
            <TabsTrigger value="text">Text</TabsTrigger>
            <TabsTrigger value="changes">
              {previous
                ? `Changes since version ${previous.version}`
                : "Changes"}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="text">
            <RenderedText content={document.content} />
          </TabsContent>
          <TabsContent value="changes">
            <VersionCompare
              version={document}
              others={others}
              defaultOtherId={previous?.id ?? null}
            />
          </TabsContent>
        </Tabs>
      </PageBody>

      <NewVersionDialog
        type={document.type}
        versions={versions}
        acceptedAtCheckout={accepted}
        open={starting}
        onOpenChange={setStarting}
      />
    </Frame>
  );
}

function Loaded({
  document,
  items,
  accepted,
}: {
  document: LegalDocument;
  items: readonly LegalDocumentSummary[];
  /** True for the texts customers accept at checkout (`requiredTypes`). */
  accepted: boolean;
}) {
  const can = useCan();
  // A draft opens as an editor and stays one until this admin publishes it
  // or leaves: what was typed is never thrown away by a refresh.
  const [editing, setEditing] = useState(
    document.status === "draft" && can("legal.manage"),
  );
  const versions = items
    .filter((item) => item.type === document.type)
    .sort((a, b) => b.version - a.version);
  const others = versions.filter((item) => item.id !== document.id);
  const previous = previousVersion(items, document);

  return editing ? (
    <DraftEditor
      document={document}
      others={others}
      previous={previous}
      accepted={accepted}
      onDone={() => setEditing(false)}
    />
  ) : (
    <ReadOnlyDocument
      document={document}
      accepted={accepted}
      versions={versions}
      others={others}
      previous={previous}
    />
  );
}

/** One version of a legal text: the editor of a draft, or the published text. */
export function LegalDocumentView() {
  const { id } = useParams<{ id: string }>();
  const document = useLegalDocument(id);
  const list = useLegalDocuments();
  const back = { href: routes.legal, label: "Legal texts" };

  if (document.isError && !document.isFetching) {
    const gone = hasErrorCode(
      document.error,
      "LEGAL_DOCUMENT_NOT_FOUND",
      "VALIDATION_FAILED",
    );
    if (gone || !document.data) {
      return (
        <RequirePermission permission="legal.read">
          <PageHeader title="Legal text" back={back} />
          <div className={gutter}>
            {gone ? (
              <div className="glass-inset rounded-lg">
                <EmptyState
                  icon={<ScrollText />}
                  title="This legal text does not exist"
                >
                  It may have been a draft that was deleted.
                </EmptyState>
              </div>
            ) : (
              <Alert
                tone="danger"
                title="The legal text could not be loaded"
                actions={
                  <Button onClick={() => void document.refetch()}>
                    Try again
                  </Button>
                }
              >
                {errorMessage(document.error)}
              </Alert>
            )}
          </div>
        </RequirePermission>
      );
    }
  }

  if (!document.data) {
    return (
      <RequirePermission permission="legal.read">
        <PageHeader title={<Skeleton className="h-9 w-72" />} back={back} />
        <div className={cn(gutter, "flex flex-col gap-4")} aria-busy="true">
          <span className="sr-only" role="status">
            Loading the legal text
          </span>
          <Skeleton className="h-20 rounded-lg" />
          <Skeleton className="h-96 rounded-lg" />
        </div>
      </RequirePermission>
    );
  }

  return (
    <RequirePermission permission="legal.read">
      <Loaded
        key={document.data.id}
        document={document.data}
        items={list.data?.items ?? []}
        accepted={
          list.data?.requiredTypes.includes(document.data.type) ?? false
        }
      />
    </RequirePermission>
  );
}
