"use client";

import { FileText, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { UnsavedGuard } from "@/components/form/fields";
import {
  RICH_TEXT_COUNT_FROM,
  RICH_TEXT_MAX_LENGTH,
  htmlLength,
  storedHtml,
} from "@/components/rich-text/html";
import {
  RichTextEditor,
  type RichText,
  type RichTextHandle,
} from "@/components/rich-text/rich-text-editor";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert, EmptyState, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/error-text";
import { fieldProblems, hasErrorCode, isSessionError } from "@/lib/api/errors";
import {
  RICH_DESCRIPTION_LOCALES as LOCALES,
  type CategoryDetail,
  type RichDescription,
  type RichDescriptionInput,
  type RichDescriptionLocale as Locale,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { translated } from "@/lib/format/names";
import { pageFailed } from "@/lib/query/page-state";
import { routes } from "@/lib/routes";
import { useCategory, useSaveCategoryDescription } from "./queries";

const LANGUAGE: Record<Locale, string> = { en: "English", de: "German" };

const other = (locale: Locale): Locale => (locale === "en" ? "de" : "en");

const count = (value: number) => value.toLocaleString("en-GB");

/** What the page holds of one language. */
interface Held {
  /** The editor exists and its text is known. */
  ready: boolean;
  /** The text the API has, as the editor writes it; `null` for none. */
  stored: string | null;
  /** The text in the editor. */
  html: string;
  /** The editor has no visible character: stored as none. */
  blank: boolean;
}

const NOT_READY: Held = { ready: false, stored: null, html: "", blank: true };

/** What a save sends for a language: its HTML, or `null` for none. */
const valueOf = (held: Held): string | null => (held.blank ? null : held.html);

const isChanged = (held: Held): boolean =>
  held.ready && valueOf(held) !== held.stored;

/** The question before something is removed. */
type Ask =
  | { kind: "save"; locales: Locale[] }
  | { kind: "remove"; locale: Locale }
  | { kind: "remove-all" };

function sentence(problems: string[]): string {
  const text = problems.join(". ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Editors({
  category,
  manage,
}: {
  category: CategoryDetail;
  manage: boolean;
}) {
  const name = translated(category.name);
  const save = useSaveCategoryDescription(category.id);
  const ids = useId();
  const handles = useRef<Record<Locale, RichTextHandle | null>>({
    en: null,
    de: null,
  });
  // The text of the API that was last shown in each editor, as it came.
  const loaded = useRef<RichDescription>({
    en: category.richDescription?.en ?? null,
    de: category.richDescription?.de ?? null,
  });
  const [held, setHeld] = useState<Record<Locale, Held>>({
    en: NOT_READY,
    de: NOT_READY,
  });
  // The same for the handlers, which run between two renderings.
  const latest = useRef(held);
  const [refused, setRefused] = useState<Partial<Record<Locale, string>>>({});
  const [ask, setAsk] = useState<Ask | null>(null);
  // The words of the question stay while it fades out.
  const [asked, setAsked] = useState<Ask | null>(null);
  if (ask && ask !== asked) setAsked(ask);

  function hold(locale: Locale, part: Partial<Held>): void {
    latest.current = {
      ...latest.current,
      [locale]: { ...latest.current[locale], ...part },
    };
    setHeld(latest.current);
  }

  /**
   * Shows what the API stored. A language that was `sent` takes the answer,
   * unless the admin typed on while the request was on its way. Any other
   * language takes it when nothing in it is unsaved; what was typed stays
   * and counts as a change of the text the API has now.
   */
  function show(
    rich: RichDescription | null,
    sent: Partial<Record<Locale, string | null>> = {},
    force: readonly Locale[] = [],
  ): void {
    for (const locale of LOCALES) {
      const raw = rich?.[locale] ?? null;
      const now = latest.current[locale];
      const answered =
        force.includes(locale) ||
        (locale in sent && valueOf(now) === sent[locale]);
      if (!answered && raw === loaded.current[locale]) continue;
      loaded.current = { ...loaded.current, [locale]: raw };
      const normal = raw === null ? null : storedHtml(raw);
      if (now.html === (normal ?? "")) {
        hold(locale, { stored: normal });
      } else if (!answered && isChanged(now)) {
        hold(locale, { stored: normal });
      } else {
        const handle = handles.current[locale];
        if (!handle) continue;
        const text = handle.load(raw ?? "");
        hold(locale, { ...text, stored: text.blank ? null : text.html });
      }
    }
  }

  // Another admin, another tab: the texts follow the category.
  const follow = useEffectEvent((rich: RichDescription | null) => show(rich));
  const rich = category.richDescription;
  useEffect(() => follow(rich), [rich]);

  const changed = LOCALES.filter((locale) => isChanged(held[locale]));
  const dirty = changed.length > 0;
  const busy = save.isPending;
  const lengthOf = (locale: Locale): number | null =>
    held[locale].html.length >= RICH_TEXT_COUNT_FROM
      ? htmlLength(held[locale].html)
      : null;
  const tooLong = (locale: Locale): boolean =>
    !held[locale].blank && (lengthOf(locale) ?? 0) > RICH_TEXT_MAX_LENGTH;
  const hasStored = LOCALES.some(
    (locale) => (category.richDescription?.[locale] ?? null) !== null,
  );

  async function send(locales: readonly Locale[]): Promise<void> {
    const body: RichDescriptionInput = {};
    for (const locale of locales) {
      body[locale] = valueOf(latest.current[locale]);
    }
    setRefused({});
    try {
      const answer = await save.mutateAsync(body);
      show(answer.richDescription, body);
      notify.success("Description saved");
    } catch (error) {
      if (isSessionError(error)) return;
      // The message of the API belongs to the editor it speaks of.
      const problems = fieldProblems(error);
      const placed: Partial<Record<Locale, string>> = {};
      for (const locale of LOCALES) {
        const found = problems[`richDescription.${locale}`];
        if (found?.length) placed[locale] = sentence(found);
      }
      const first = LOCALES.find((locale) => placed[locale]);
      if (!first) {
        notify.error(error, "The description could not be saved");
        return;
      }
      setRefused(placed);
      handles.current[first]?.focus();
    }
  }

  function onSave(): void {
    const over = changed.find(tooLong);
    if (over) {
      handles.current[over]?.focus();
      return;
    }
    // An empty editor counts as removed: that is asked first.
    const emptied = changed.filter((locale) => valueOf(held[locale]) === null);
    if (emptied.length > 0) {
      setAsk({ kind: "save", locales: emptied });
      return;
    }
    void send(changed);
  }

  async function remove(target: Ask): Promise<void> {
    if (target.kind === "save") {
      await send(LOCALES.filter((locale) => isChanged(latest.current[locale])));
      return;
    }
    setRefused({});
    if (target.kind === "remove-all") {
      const answer = await save.mutateAsync(null);
      show(answer.richDescription, {}, LOCALES);
      notify.success(`Description of ${name} removed`);
      return;
    }
    const answer = await save.mutateAsync({ [target.locale]: null });
    show(answer.richDescription, {}, [target.locale]);
    notify.success(`${LANGUAGE[target.locale]} text removed`);
  }

  const question = ((): {
    title: string;
    description: string;
    confirmLabel: string;
  } => {
    if (!asked || asked.kind === "remove-all") {
      return {
        title: `Remove the description of ${name}?`,
        description:
          "The text is removed in English and in German, with what is typed here and not saved. The shop shows no long description for this category any more. The short description of the Edit form stays.",
        confirmLabel: "Remove the description",
      };
    }
    if (asked.kind === "remove") {
      const language = LANGUAGE[asked.locale];
      const rest = other(asked.locale);
      return {
        title: `Remove the ${language} text of ${name}?`,
        description: [
          `The ${language} shop shows no long description for this category any more.`,
          isChanged(held[asked.locale])
            ? "What you changed in it and did not save is dropped too."
            : "",
          (category.richDescription?.[rest] ?? null) !== null
            ? `The ${LANGUAGE[rest]} text stays.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
        confirmLabel: `Remove the ${language} text`,
      };
    }
    const both = asked.locales.length === LOCALES.length;
    const language = both
      ? "English and German"
      : LANGUAGE[asked.locales[0] ?? "en"];
    return {
      title: both
        ? `Save and remove the description of ${name}?`
        : `Save and remove the ${language} text of ${name}?`,
      description: both
        ? "Both editors are empty, and an empty text is stored as none: the shop shows no long description for this category any more."
        : `The ${language} editor is empty, and an empty text is stored as none: the ${language} shop shows no long description for this category any more.`,
      confirmLabel: "Save and remove",
    };
  })();

  return (
    <>
      <UnsavedGuard when={manage && dirty} />
      <PageHeader
        title={`Description: ${name}`}
        back={{ href: routes.categories, label: "Categories" }}
        description="The long text of this category: the shop shows it on the page of the category, below the product list, in the language of the page. It is apart from the short description of the Edit form."
        actions={
          manage ? (
            <>
              {hasStored ? (
                <Button
                  variant="ghost"
                  icon={<Trash2 />}
                  disabled={busy}
                  onClick={() => setAsk({ kind: "remove-all" })}
                >
                  Remove description
                </Button>
              ) : null}
              <ActionButton
                permission="catalog.manage"
                variant="primary"
                disabled={!dirty}
                loading={busy}
                onClick={onSave}
              >
                Save description
              </ActionButton>
            </>
          ) : null
        }
      />
      <PageBody className="gap-6">
        {LOCALES.map((locale) => {
          const language = LANGUAGE[locale];
          const state = held[locale];
          const length = lengthOf(locale);
          const error =
            refused[locale] ??
            (tooLong(locale)
              ? `This text is ${count(length ?? 0)} characters of HTML long. At most ${count(RICH_TEXT_MAX_LENGTH)} fit: shorten it.`
              : null);
          const storedHere =
            (category.richDescription?.[locale] ?? null) !== null;
          const missingGerman =
            locale === "de" &&
            state.ready &&
            held.en.ready &&
            valueOf(state) === null &&
            valueOf(held.en) !== null;
          const unseen = state.ready && state.blank && state.html !== "";
          const headingId = `${ids}-${locale}`;
          const errorId = `${ids}-${locale}-error`;
          const hintId = `${ids}-${locale}-hint`;
          const describedBy =
            [error ? errorId : null, missingGerman || unseen ? hintId : null]
              .filter(Boolean)
              .join(" ") || undefined;
          return (
            <section
              key={locale}
              aria-labelledby={headingId}
              className="flex min-w-0 flex-col gap-1.5"
            >
              <div className="min-h-ctl-sm flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <h2 id={headingId} className="text-sm font-semibold text-ink">
                  {language}
                  {manage && isChanged(state) ? (
                    <span className="ml-2 text-13 font-normal text-ink-subtle">
                      Not saved yet
                    </span>
                  ) : null}
                </h2>
                {manage && storedHere ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 />}
                    disabled={busy}
                    onClick={() => setAsk({ kind: "remove", locale })}
                  >
                    Remove the {language} text
                  </Button>
                ) : null}
              </div>
              {!manage && !storedHere ? (
                <p className="glass-inset rounded-lg px-3.5 py-3 text-13 text-ink-muted">
                  No {language} text.
                </p>
              ) : (
                <RichTextEditor
                  ref={(handle) => {
                    handles.current[locale] = handle;
                  }}
                  label={language}
                  lang={locale}
                  initialHtml={category.richDescription?.[locale] ?? ""}
                  editable={manage}
                  describedBy={describedBy}
                  invalid={Boolean(error)}
                  onReady={(text: RichText) =>
                    hold(locale, {
                      ...text,
                      ready: true,
                      stored: text.blank ? null : text.html,
                    })
                  }
                  onChange={(text: RichText) => {
                    hold(locale, text);
                    setRefused((before) =>
                      before[locale]
                        ? { ...before, [locale]: undefined }
                        : before,
                    );
                  }}
                />
              )}
              {error ? (
                <p id={errorId} className="text-13 text-danger-fg">
                  {error}
                </p>
              ) : null}
              {missingGerman || unseen ? (
                <p id={hintId} className="text-13 text-attention-fg">
                  {unseen
                    ? "A text without a visible character is not stored."
                    : "The German shop shows no description for this category."}
                </p>
              ) : null}
              {length !== null && !tooLong(locale) ? (
                <p className="text-xs text-ink-subtle tabular">
                  {count(length)} of {count(RICH_TEXT_MAX_LENGTH)} characters of
                  HTML
                </p>
              ) : null}
            </section>
          );
        })}
        <p className="text-13 text-ink-muted">
          {manage
            ? "The editor writes the formatting the shop shows: headings, bold, italic, underline, strikethrough, lists, alignment, links, tables, quotes and lines. Colours, font sizes and pictures of a pasted text are left out."
            : "The text is changed by an admin with the catalogue permission."}
        </p>
      </PageBody>

      <ConfirmDialog
        open={ask !== null}
        onOpenChange={(open) => {
          if (!open) setAsk(null);
        }}
        title={question.title}
        description={question.description}
        confirmLabel={question.confirmLabel}
        tone="danger"
        onConfirm={async () => {
          if (asked) await remove(asked);
        }}
      />
    </>
  );
}

/**
 * The long description of a category (7.1): one rich text per language,
 * read from `GET /categories/{id}` and written with `PATCH`, language by
 * language. The answer of a save is what the API stored; it is what the
 * editors show afterwards.
 */
export function CategoryDescriptionView() {
  const { id } = useParams<{ id: string }>();
  const manage = useCan()("catalog.manage");
  const category = useCategory(id);
  const back = { href: routes.categories, label: "Categories" };

  if (pageFailed(category)) {
    return (
      <RequirePermission permission="catalog.read">
        <PageHeader title="Description" back={back} />
        <PageBody>
          {hasErrorCode(
            category.error,
            "CATEGORY_NOT_FOUND",
            "VALIDATION_FAILED",
          ) ? (
            <div className="glass-inset rounded-lg">
              <EmptyState
                icon={<FileText />}
                title="This category does not exist"
                action={
                  <Button asChild>
                    <Link href={routes.categories}>Back to the categories</Link>
                  </Button>
                }
              >
                It may have been deleted in the meantime.
              </EmptyState>
            </div>
          ) : (
            <Alert
              tone="danger"
              title="The description could not be loaded"
              actions={
                <Button onClick={() => void category.refetch()}>
                  Try again
                </Button>
              }
            >
              {errorMessage(category.error)}
            </Alert>
          )}
        </PageBody>
      </RequirePermission>
    );
  }

  const data = category.data;
  if (!data) {
    return (
      <RequirePermission permission="catalog.read">
        <PageHeader title={<Skeleton className="h-9 w-64" />} back={back} />
        <PageBody className="gap-6">
          <div
            role="status"
            aria-label="Loading the description"
            className="flex flex-col gap-6"
          >
            <Skeleton className="h-56 rounded-lg" />
            <Skeleton className="h-56 rounded-lg" />
          </div>
        </PageBody>
      </RequirePermission>
    );
  }

  return (
    <RequirePermission permission="catalog.read">
      <Editors key={data.id} category={data} manage={manage} />
    </RequirePermission>
  );
}
