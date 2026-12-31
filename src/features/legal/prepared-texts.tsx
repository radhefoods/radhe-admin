"use client";

import { useMemo, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { TwoLine } from "@/components/domain/values";
import { SectionTitle } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Alert, Card, CardBody, Fact, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import type { LegalType, Locale, PreparedLegalPage } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import { LEGAL_TYPE, hasText, preparedStatusText } from "./legal";
import { MarkdownText } from "./markdown";
import {
  usePreparedLegalText,
  usePreparedLegalTexts,
  usePublishPreparedLegalTexts,
} from "./queries";
import { Segmented } from "./segmented";

// The legal texts written for the shop are files of the API (seven pages,
// each in German and English). This block says what publishing them would
// do, opens each text to read, and publishes them all after a confirmation.
// The panel keeps none of these texts and changes none: a text is corrected
// in its file, or afterwards as a new version in the usual way.

/** German first: it is the text the shop is bound by. */
const LANGUAGES: readonly Locale[] = ["de", "en"];

const NOT_READY = "The prepared texts cannot be published yet:";

/** The name of a page as the panel says it; a type it does not know by its key. */
const labelOf = (type: LegalType) => LEGAL_TYPE[type]?.label ?? type;

/** Opens the text of a page. The name says which, for whoever cannot see the row. */
function ReadButton({
  type,
  onRead,
}: {
  type: LegalType;
  onRead: (type: LegalType) => void;
}) {
  return (
    <Button
      variant="link"
      aria-label={`Read the prepared text: ${labelOf(type)}`}
      onClick={() => onRead(type)}
    >
      Read
    </Button>
  );
}

/** A row on a phone: the same four things, under each other. */
function PreparedCard({
  page,
  onRead,
}: {
  page: PreparedLegalPage;
  onRead: (type: LegalType) => void;
}) {
  return (
    <div className="glass-card flex items-start gap-3 rounded-xl p-3.5">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-semibold text-ink">
          {labelOf(page.type)}
        </span>
        <span lang="de" className="text-13 text-ink-subtle">
          {page.title.de}
        </span>
        <span
          className={cn(
            "text-13",
            page.outcome === "unchanged" ? "text-ink-muted" : "text-ink",
          )}
        >
          {preparedStatusText(page)}
        </span>
      </span>
      <ReadButton type={page.type} onRead={onRead} />
    </div>
  );
}

function preparedColumns(
  onRead: (type: LegalType) => void,
): Column<PreparedLegalPage>[] {
  return [
    {
      id: "page",
      header: "Page",
      cell: ({ row }) => (
        <TwoLine
          primary={
            <span className="font-semibold">{labelOf(row.original.type)}</span>
          }
          secondary={<span lang="de">{row.original.title.de}</span>}
        />
      ),
      meta: { skeleton: "w-40" },
    },
    {
      id: "status",
      header: "Status",
      cell: ({ row }) => (
        <span
          className={
            row.original.outcome === "unchanged" ? "text-ink-muted" : undefined
          }
        >
          {preparedStatusText(row.original)}
        </span>
      ),
      meta: { skeleton: "w-40" },
    },
    {
      id: "text",
      header: "Text",
      cell: ({ row }) => (
        <ReadButton type={row.original.type} onRead={onRead} />
      ),
      meta: { skeleton: "w-10", className: "w-[12%]" },
    },
  ];
}

/** One prepared page as the API answers it: its titles, its summary, its text. */
function PreparedText({
  type,
  onClose,
}: {
  type: LegalType;
  onClose: () => void;
}) {
  const text = usePreparedLegalText(type);
  const [language, setLanguage] = useState<Locale>("de");
  const page = text.data;

  return (
    <>
      <DialogHeader
        title={`${labelOf(type)}: the prepared text`}
        description="As it is on the server, to read before publishing. It cannot be changed here: a text is corrected in its file, or afterwards as a new version."
      />
      <DialogBody>
        {page ? (
          <>
            <dl className="glass-inset grid gap-x-6 gap-y-3 rounded-lg px-4 py-3 sm:grid-cols-2">
              <Fact label="Title, German">
                <span lang="de">{page.title.de}</span>
              </Fact>
              <Fact label="Title, English">{page.title.en}</Fact>
              <Fact label="Summary of changes" className="sm:col-span-2">
                <span className="whitespace-pre-line">{page.note}</span>
              </Fact>
            </dl>
            <Segmented
              label="Language"
              value={language}
              onChange={setLanguage}
              className="self-start"
              options={LANGUAGES.map((locale) => ({
                value: locale,
                label: LOCALE_LABEL[locale],
              }))}
            />
            <Card aria-label={`${LOCALE_LABEL[language]} text`}>
              <CardBody>
                {hasText(page.content[language]) ? (
                  <MarkdownText lang={language}>
                    {page.content[language]}
                  </MarkdownText>
                ) : (
                  <p className="py-6 text-center text-13 text-ink-muted">
                    There is no {LOCALE_LABEL[language]} text on the server.
                  </p>
                )}
              </CardBody>
            </Card>
          </>
        ) : text.isError ? (
          <Alert
            tone="danger"
            title="The prepared text could not be loaded"
            actions={
              <Button onClick={() => void text.refetch()}>Try again</Button>
            }
          >
            {errorMessage(text.error)}
          </Alert>
        ) : (
          <div aria-busy="true" className="flex flex-col gap-2">
            <span className="sr-only" role="status">
              Loading the prepared text
            </span>
            <Skeleton className="h-16 rounded-lg" />
            <Skeleton className="h-64 rounded-lg" />
          </div>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" size="lg" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * The prepared legal texts above the cards of the pages. Nothing is shown
 * once every prepared text is live. Publishing is offered only to an admin
 * who may manage legal texts, and only behind a confirmation.
 */
export function PreparedLegalTexts() {
  const can = useCan();
  const prepared = usePreparedLegalTexts();
  const publish = usePublishPreparedLegalTexts();
  const [reading, setReading] = useState<LegalType | null>(null);
  const [confirming, setConfirming] = useState(false);
  // The API refused to publish (`409 LEGAL_TEXTS_NOT_READY`): its lines stand
  // until the block is read again.
  const [refused, setRefused] = useState<{
    problems: string[];
    at: number;
  } | null>(null);
  const columns = useMemo(() => preparedColumns(setReading), []);

  const data = prepared.data;
  const problems = !data
    ? null
    : !data.ready
      ? data.problems
      : refused && refused.at === prepared.dataUpdatedAt
        ? refused.problems
        : null;
  const count = data?.toPublish ?? 0;

  return (
    <>
      {!data ? (
        prepared.isError ? (
          <Alert
            tone="danger"
            title="The prepared legal texts could not be loaded"
            actions={
              <Button onClick={() => void prepared.refetch()}>Try again</Button>
            }
          >
            {errorMessage(prepared.error)}
          </Alert>
        ) : null
      ) : count === 0 && !problems ? null : (
        // Everything prepared is live: no block. Otherwise the seven pages.
        <section
          className="flex flex-col gap-3"
          aria-label="Prepared legal texts"
        >
          <SectionTitle
            description={
              problems ? undefined : (
                // Kept to the width of a line that reads well: the button
                // then stands beside it, as on the cards below.
                <span className="block max-w-3xl">
                  The legal texts written for the shop are ready on the server.
                  Publishing creates a new version of each page below; the
                  versions that are live now are archived and stay in the
                  history.
                </span>
              )
            }
            actions={
              can("legal.manage") && !problems && count > 0 ? (
                <Button variant="primary" onClick={() => setConfirming(true)}>
                  Publish all ({count})
                </Button>
              ) : null
            }
          >
            Prepared legal texts
          </SectionTitle>
          {problems ? (
            <Alert tone="warning" title={NOT_READY}>
              {problems.length > 0 ? (
                <ul className="flex list-disc flex-col gap-0.5 pl-4">
                  {problems.map((problem) => (
                    <li key={problem} className="break-words">
                      {problem}
                    </li>
                  ))}
                </ul>
              ) : (
                "A text is missing or unfinished on the server."
              )}
            </Alert>
          ) : null}
          <DataTable
            caption="The prepared legal texts, in the order they are published"
            columns={columns}
            data={data.pages}
            getRowId={(page) => page.type}
            card={(page) => <PreparedCard page={page} onRead={setReading} />}
            empty={null}
          />
        </section>
      )}

      <Dialog
        open={reading !== null}
        onOpenChange={(open) => {
          if (!open) setReading(null);
        }}
      >
        <DialogContent size="xl">
          {reading ? (
            <PreparedText type={reading} onClose={() => setReading(null)} />
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Publish ${plural(count, "legal text")}?`}
        description="Each page gets a new version that customers see at once. For the terms and the privacy policy, customers accept the new version at checkout from now on. A published version cannot be changed or deleted; a correction is another version. The versions that are live now are archived and stay in the history."
        confirmLabel="Publish now"
        cancelLabel="Cancel"
        onConfirm={async () => {
          try {
            const result = await publish.mutateAsync();
            setRefused(null);
            if (result.published > 0) {
              notify.success(
                `${plural(result.published, "legal text")} published.`,
              );
            } else {
              // Somebody published them meanwhile: nothing was left to do.
              notify.info(
                "No legal text was published",
                "Every prepared text is live already.",
              );
            }
          } catch (error) {
            // A file is missing or unfinished: nothing was published. The
            // dialog closes and the block says what the API named.
            if (!hasErrorCode(error, "LEGAL_TEXTS_NOT_READY")) throw error;
            setRefused({
              problems: error.details?.problems ?? [],
              at: prepared.dataUpdatedAt,
            });
          }
        }}
      />
    </>
  );
}
