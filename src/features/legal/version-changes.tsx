"use client";

import { GitCompareArrows } from "lucide-react";
import { useId, useState } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";
import { Alert, EmptyState, Skeleton } from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import type {
  Id,
  LegalComparedVersion,
  LegalComparison,
  LegalDiffLine,
  LegalDocumentSummary,
  LegalType,
  Locale,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import { LEGAL_STATE } from "@/lib/status";
import { foldUnchanged, inOrder, legalTypeMeta, validityText } from "./legal";
import { useLegalComparison } from "./queries";
import { Segmented } from "./segmented";

// What changed between two versions of a legal text, as the API compares
// them (`GET …/compare`): per language the titles and the text line by
// line. A removed line carries "−" and the word "Removed", an added line
// "+" and "Added": the colour only repeats what the sign and the word say.

const LANGUAGES: readonly Locale[] = ["en", "de"];

const CHANGE = {
  added: { sign: "+", word: "Added" },
  removed: { sign: "−", word: "Removed" },
} as const;

/** One of the two versions: its number, its place in the history, its dates. */
function Side({
  label,
  version,
}: {
  label: string;
  version: LegalComparedVersion;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs font-medium text-ink-subtle">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
        <span className="font-semibold">Version {version.version}</span>
        <StatusBadge kind="legalState" value={version.state} />
        <span className="text-13 text-ink-muted">{validityText(version)}</span>
      </dd>
    </div>
  );
}

function Line({ line }: { line: LegalDiffLine }) {
  const change = line.op === "equal" ? null : CHANGE[line.op];
  // An empty line keeps its height.
  const text = line.text === "" ? "\u00a0" : line.text;
  const number =
    "px-2 py-1.5 text-right font-sans text-xs text-ink-subtle tabular-nums select-none";
  return (
    <tr
      className={cn(
        "border-t border-line align-top",
        line.op === "added" && "bg-success-bg/40",
        line.op === "removed" && "bg-danger-bg/40",
      )}
    >
      <td
        className={cn(
          "px-2 py-1.5 text-center font-semibold select-none",
          line.op === "added" && "text-success-fg",
          line.op === "removed" && "text-danger-fg",
        )}
      >
        {change ? (
          <>
            <span aria-hidden="true">{change.sign}</span>
            <span className="sr-only">{change.word}</span>
          </>
        ) : (
          <span className="sr-only">Unchanged</span>
        )}
      </td>
      <td className={number}>{line.fromLine ?? ""}</td>
      <td className={number}>{line.toLine ?? ""}</td>
      <td className="px-3 py-1.5 break-words whitespace-pre-wrap">
        {line.op === "removed" ? (
          <del className="text-danger-fg no-underline">{text}</del>
        ) : line.op === "added" ? (
          <ins className="text-success-fg no-underline">{text}</ins>
        ) : (
          text
        )}
      </td>
    </tr>
  );
}

/** The title and the text of one language. */
function LanguageChanges({
  comparison,
  language,
}: {
  comparison: LegalComparison;
  language: Locale;
}) {
  // The unchanged passages the admin opened, by the place of their first line.
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const { from, to } = comparison;
  const name = LOCALE_LABEL[language];
  const title = comparison.title[language];
  const diff = comparison.content[language];
  const had = from.languages.includes(language);
  const has = to.languages.includes(language);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink">
        <span className="font-medium">{name} title: </span>
        {title.changed ? (
          <>
            {title.from ? (
              <del className="rounded-xs bg-danger-bg px-1 text-danger-fg no-underline">
                <span aria-hidden="true">− </span>
                <span className="sr-only">Removed: </span>
                {title.from}
              </del>
            ) : null}{" "}
            {title.to ? (
              <ins className="rounded-xs bg-success-bg px-1 text-success-fg no-underline">
                <span aria-hidden="true">+ </span>
                <span className="sr-only">Added: </span>
                {title.to}
              </ins>
            ) : (
              <span className="text-ink-muted">
                Version {to.version} has no {name} title.
              </span>
            )}
          </>
        ) : title.to ? (
          <>
            {title.to} <span className="text-ink-muted">(unchanged)</span>
          </>
        ) : (
          <span className="text-ink-muted">Neither version has one.</span>
        )}
      </p>

      {had && !has ? (
        <Alert
          tone="warning"
          title={`${name} is missing in version ${to.version}`}
        >
          Version {from.version} had a {name} text: every line of it shows as
          removed.
        </Alert>
      ) : !had && has ? (
        <Alert
          tone="info"
          title={`Version ${from.version} had no ${name} text`}
        >
          Every line of the {name} text is new in version {to.version}.
        </Alert>
      ) : null}

      {had || has ? (
        <>
          <p className="flex flex-wrap items-center gap-2" role="status">
            {diff.changed ? (
              <>
                <Badge tone="success" dot={false}>
                  + {plural(diff.added, "line")} added
                </Badge>
                <Badge tone="danger" dot={false}>
                  − {plural(diff.removed, "line")} removed
                </Badge>
                <Badge tone="neutral" dot={false}>
                  {plural(diff.unchanged, "line")} unchanged
                </Badge>
              </>
            ) : (
              <Badge tone="neutral" dot={false}>
                The {name} text is the same: {plural(diff.unchanged, "line")}{" "}
                unchanged
              </Badge>
            )}
          </p>
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table
              lang={language}
              className="w-full border-collapse font-mono text-13 leading-relaxed text-ink"
            >
              <caption className="sr-only">
                {name} text of version {from.version} and version {to.version},
                line by line
              </caption>
              <thead className="bg-sunken font-sans text-xs text-ink-muted">
                <tr>
                  <th scope="col" className="w-9 px-2 py-2 font-semibold">
                    <span className="sr-only">Change</span>
                  </th>
                  <th
                    scope="col"
                    className="w-12 px-2 py-2 text-right font-semibold"
                  >
                    <span className="sr-only">Line in </span>v{from.version}
                  </th>
                  <th
                    scope="col"
                    className="w-12 px-2 py-2 text-right font-semibold"
                  >
                    <span className="sr-only">Line in </span>v{to.version}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-semibold">
                    Text
                  </th>
                </tr>
              </thead>
              <tbody>
                {foldUnchanged(diff.lines, open).map((stretch) =>
                  stretch.kind === "folded" ? (
                    <tr key={`folded-${stretch.key}`}>
                      <td
                        colSpan={4}
                        className="border-t border-line bg-sunken px-3 py-1"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpen((current) =>
                              new Set(current).add(stretch.key),
                            )
                          }
                          className="font-sans text-13 font-medium text-link hover:underline"
                        >
                          Show {plural(stretch.lines.length, "unchanged line")}
                        </button>
                      </td>
                    </tr>
                  ) : (
                    stretch.lines.map((line) => (
                      <Line
                        key={`${line.op}-${line.fromLine}-${line.toLine}`}
                        line={line}
                      />
                    ))
                  ),
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="text-13 text-ink-muted">
          Neither version has a {name} text.
        </p>
      )}
    </div>
  );
}

/**
 * Two versions of one legal text compared by the API. `fromId` is the
 * earlier version, `toId` the later one.
 */
export function VersionChanges({ fromId, toId }: { fromId: Id; toId: Id }) {
  const comparison = useLegalComparison(fromId, toId);
  const [language, setLanguage] = useState<Locale>("en");

  if (comparison.isError && !comparison.data) {
    return (
      <Alert
        tone="danger"
        title="The two versions could not be compared"
        actions={
          <Button onClick={() => void comparison.refetch()}>Try again</Button>
        }
      >
        {errorMessage(comparison.error)}
      </Alert>
    );
  }
  if (!comparison.data) {
    return (
      <div aria-busy="true" className="flex flex-col gap-2">
        <span className="sr-only" role="status">
          Comparing the two versions
        </span>
        <Skeleton className="h-6 w-72" />
        <Skeleton className="h-64 rounded-lg" />
      </div>
    );
  }

  const data = comparison.data;
  const changedIn = (locale: Locale) =>
    data.title[locale].changed || data.content[locale].changed;
  return (
    <div className="flex flex-col gap-4">
      <dl className="glass-inset grid gap-x-6 gap-y-3 rounded-lg px-4 py-3 sm:grid-cols-2">
        <Side label="Earlier version" version={data.from} />
        <Side label="Later version" version={data.to} />
      </dl>
      {data.changed ? null : (
        <Alert tone="info" title="Nothing changed">
          The titles and the texts of version {data.from.version} and version{" "}
          {data.to.version} are the same, in English and in German.
        </Alert>
      )}
      <Segmented
        label="Language"
        value={language}
        onChange={setLanguage}
        className="self-start"
        options={LANGUAGES.map((locale) => ({
          value: locale,
          label: (
            <>
              {LOCALE_LABEL[locale]}{" "}
              <span className="text-ink-muted">
                ({changedIn(locale) ? "changed" : "no change"})
              </span>
            </>
          ),
        }))}
      />
      <LanguageChanges key={language} comparison={data} language={language} />
    </div>
  );
}

/**
 * The changes of a version against another one of its type, chosen from a
 * list. The earlier of the two is always read as the one before.
 */
export function VersionCompare({
  version,
  others,
  defaultOtherId,
}: {
  version: { id: Id; type: LegalType; version: number };
  /** The other versions of the same type, newest first. */
  others: readonly LegalDocumentSummary[];
  defaultOtherId: Id | null;
}) {
  const selectId = useId();
  const [chosen, setChosen] = useState<Id | null>(defaultOtherId);
  const other =
    others.find((entry) => entry.id === chosen) ?? others[0] ?? null;

  if (!other) {
    return (
      <div className="glass-inset rounded-lg">
        <EmptyState
          icon={<GitCompareArrows />}
          title="Nothing to compare with yet"
        >
          This is the only version of the {legalTypeMeta(version.type).short}.
          The next version is compared with this one.
        </EmptyState>
      </div>
    );
  }

  const [from, to] = inOrder(version, other);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1.5 self-start">
        <label htmlFor={selectId} className="text-13 font-medium text-ink">
          Compare with
        </label>
        <Select
          id={selectId}
          value={other.id}
          onChange={(event) => setChosen(event.target.value)}
          className="min-w-64"
        >
          {others.map((entry) => (
            <option key={entry.id} value={entry.id}>
              Version {entry.version} · {LEGAL_STATE[entry.state].label} ·{" "}
              {validityText(entry)}
            </option>
          ))}
        </Select>
      </div>
      <VersionChanges
        key={`${from.id}-${to.id}`}
        fromId={from.id}
        toId={to.id}
      />
    </div>
  );
}

/** Two versions of one type to compare: the earlier one first. */
export interface ComparePair {
  type: LegalType;
  from: { id: Id; version: number };
  to: { id: Id; version: number };
}

/** The comparison of two versions, opened from a row of the history. */
export function CompareDialog({
  pair,
  onClose,
}: {
  pair: ComparePair | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={pair !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="xl">
        {pair ? (
          <>
            <DialogHeader
              title={`${legalTypeMeta(pair.type).label}: changes from version ${pair.from.version} to version ${pair.to.version}`}
              description="Removed lines are marked “−”, added lines “+”. Line endings and spaces at the end of a line are no change."
            />
            <DialogBody>
              <VersionChanges fromId={pair.from.id} toId={pair.to.id} />
            </DialogBody>
            <DialogFooter>
              <Button variant="secondary" size="lg" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
