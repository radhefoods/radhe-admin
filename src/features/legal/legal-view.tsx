"use client";

import {
  Download,
  ExternalLink,
  GitCompareArrows,
  Plus,
  ScrollText,
  Settings2,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { FilterBar, FilterSelect } from "@/components/data/filter-bar";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime, TwoLine } from "@/components/domain/values";
import { PageBody, PageHeader, SectionTitle } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState, Fact, Skeleton } from "@/components/ui/surface";
import { describeError } from "@/lib/api/error-text";
import {
  LEGAL_STATES,
  type LegalDocumentSummary,
  type LegalPage,
  type LegalType,
  type Locale,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { formatDate } from "@/lib/format/dates";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { LEGAL_STATE, statusOptions } from "@/lib/status";
import {
  LEGAL_TYPE,
  LEGAL_TYPES,
  STILL_IN_FORCE,
  groupByType,
  legalPageUrl,
  previousVersion,
  unpublishedRequiredTypes,
} from "./legal";
import { NewVersionDialog } from "./new-version-dialog";
import { PageSettingsDialog } from "./page-settings-dialog";
import { PreparedLegalTexts } from "./prepared-texts";
import {
  useDownloadLegalVersion,
  useLegalDocuments,
  useLegalPages,
} from "./queries";
import { CompareDialog, type ComparePair } from "./version-changes";

const LANGUAGES: readonly Locale[] = ["en", "de"];

const none = <span className="text-ink-subtle">—</span>;

/**
 * What a row of the history offers: the comparison with the version
 * before, and the version as a file in each language. The list does not
 * say which languages a version has a text in, so both are offered and the
 * API answers when there is none.
 */
function HistoryActions({
  version,
  previous,
  onCompare,
}: {
  version: LegalDocumentSummary;
  /** The version before this one; `null` for the first of its type. */
  previous: LegalDocumentSummary | null;
  onCompare: (pair: ComparePair) => void;
}) {
  const download = useDownloadLegalVersion();
  return (
    <div className="flex flex-col items-start gap-1.5">
      {previous ? (
        <Button
          size="sm"
          icon={<GitCompareArrows />}
          aria-label={`Compare version ${version.version} with the previous version, version ${previous.version}`}
          onClick={() =>
            onCompare({
              type: version.type,
              from: { id: previous.id, version: previous.version },
              to: { id: version.id, version: version.version },
            })
          }
        >
          Compare with version {previous.version}
        </Button>
      ) : (
        <span className="text-13 text-ink-subtle">
          First version: nothing to compare with
        </span>
      )}
      <span className="flex flex-wrap gap-1.5">
        {LANGUAGES.map((locale) => (
          <Button
            key={locale}
            size="sm"
            variant="ghost"
            icon={<Download />}
            aria-label={`Download version ${version.version} in ${LOCALE_LABEL[locale]}`}
            loading={
              download.isPending && download.variables?.locale === locale
            }
            disabled={download.isPending}
            onClick={() => download.mutate({ document: version, locale })}
          >
            {LOCALE_LABEL[locale]}
          </Button>
        ))}
      </span>
    </div>
  );
}

/** The columns of a history: one version per row, as the API answers it. */
function historyColumns(
  /** Every version of the type, whatever the filter shows. */
  all: readonly LegalDocumentSummary[],
  onCompare: (pair: ComparePair) => void,
): Column<LegalDocumentSummary>[] {
  return [
    {
      id: "version",
      header: "Version",
      cell: ({ row }) => (
        <TwoLine
          primary={
            <Link
              href={routes.legalDocument(row.original.id)}
              className="font-semibold text-link hover:underline"
            >
              Version {row.original.version}
            </Link>
          }
          secondary={row.original.title.en}
        />
      ),
      meta: { skeleton: "w-28", className: "w-[14%]" },
    },
    {
      id: "state",
      header: "State",
      cell: ({ row }) => (
        <StatusBadge kind="legalState" value={row.original.state} />
      ),
      meta: { className: "w-[9%]" },
    },
    {
      id: "created",
      header: "Created",
      cell: ({ row }) => (
        <TwoLine
          primary={<DateTime value={row.original.createdAt} short />}
          secondary={
            row.original.createdByAdmin
              ? `by ${row.original.createdByAdmin.name}`
              : undefined
          }
        />
      ),
      meta: { from: "lg", skeleton: "w-24", className: "w-[12%]" },
    },
    {
      id: "validFrom",
      header: "Valid from",
      cell: ({ row }) =>
        row.original.validFrom ? (
          <TwoLine
            primary={<DateTime value={row.original.validFrom} />}
            secondary={
              row.original.publishedByAdmin
                ? `published by ${row.original.publishedByAdmin.name}`
                : undefined
            }
          />
        ) : (
          <span className="text-ink-subtle">Not published</span>
        ),
      meta: { from: "sm", skeleton: "w-28", className: "w-[14%]" },
    },
    {
      id: "validUntil",
      header: "Valid until",
      cell: ({ row }) => {
        const { state, validUntil, supersededBy } = row.original;
        if (state === "active") return STILL_IN_FORCE;
        if (state === "draft") return none;
        return (
          <TwoLine
            primary={<DateTime value={validUntil} />}
            secondary={
              supersededBy
                ? `replaced by version ${supersededBy.version}`
                : undefined
            }
          />
        );
      },
      meta: { from: "sm", skeleton: "w-28", className: "w-[14%]" },
    },
    {
      id: "modifiedBy",
      header: "Modified by",
      cell: ({ row }) => row.original.modifiedByAdmin?.name ?? none,
      meta: { from: "xl", skeleton: "w-20", className: "w-[10%]" },
    },
    {
      id: "note",
      header: "Summary of changes",
      cell: ({ row }) =>
        row.original.note ? (
          <span className="line-clamp-3 text-ink-muted">
            {row.original.note}
          </span>
        ) : (
          none
        ),
      meta: { from: "md", skeleton: "w-32" },
    },
    {
      id: "actions",
      header: "Compare and download",
      cell: ({ row }) => (
        <HistoryActions
          version={row.original}
          previous={previousVersion(all, row.original)}
          onCompare={onCompare}
        />
      ),
      meta: { skeleton: "w-28", className: "w-[17%]" },
    },
  ];
}

/** The link of a page in the shop, in one language. */
function PageLink({ page, locale }: { page: LegalPage; locale: Locale }) {
  const url = legalPageUrl(locale, page.slug[locale]);
  // A page without a published version does not exist for customers: its
  // address is shown, but there is nothing to open yet.
  return page.current ? (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex max-w-full items-start gap-1 font-medium text-link hover:underline"
    >
      <span className="min-w-0 break-all">{url}</span>
      <ExternalLink className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  ) : (
    <span className="break-all text-ink-muted">{url}</span>
  );
}

function TypeSection({
  page,
  versions,
  all,
  filter,
  refreshing,
  onNewVersion,
  onPageSettings,
  onCompare,
}: {
  page: LegalPage;
  /** The versions of the type the filter shows, newest first: its history. */
  versions: LegalDocumentSummary[];
  /** Every version of the type, newest first. */
  all: LegalDocumentSummary[];
  /** The state the history is filtered by, in words; `null`: every version. */
  filter: string | null;
  refreshing: boolean;
  onNewVersion: () => void;
  onPageSettings: () => void;
  onCompare: (pair: ComparePair) => void;
}) {
  const columns = useMemo(
    () => historyColumns(all, onCompare),
    [all, onCompare],
  );
  const meta = LEGAL_TYPE[page.type];
  const { current, draft } = page;
  const required = page.requiresConsent;
  const ownSeo = Boolean(page.seo.title || page.seo.description);
  return (
    <section className="flex flex-col gap-3" aria-label={meta.label}>
      <SectionTitle
        description={
          <>
            {meta.description}{" "}
            {required
              ? current
                ? `Customers accept version ${current.version}.`
                : "Required: no order can be placed without a published version."
              : current
                ? `The shop shows version ${current.version}.`
                : "Nobody is asked to accept it, and it never holds an order up."}
          </>
        }
        actions={
          <>
            <ActionButton
              permission="legal.manage"
              icon={<Settings2 />}
              onClick={onPageSettings}
            >
              Page settings
            </ActionButton>
            <ActionButton
              permission="legal.manage"
              icon={<Plus />}
              onClick={onNewVersion}
            >
              New version
            </ActionButton>
          </>
        }
      >
        <span className="flex flex-wrap items-center gap-2">
          {meta.label}
          {required ? (
            <Badge tone="planned" dot={false}>
              Accepted at checkout
            </Badge>
          ) : null}
        </span>
      </SectionTitle>

      <dl className="glass-inset grid gap-x-6 gap-y-3 rounded-lg px-4 py-3 sm:grid-cols-2 xl:grid-cols-3">
        <Fact label="Published">
          {current ? (
            <>
              Version {current.version}, {formatDate(current.publishedAt)}
              {current.publishedByAdmin
                ? `, by ${current.publishedByAdmin.name}`
                : null}
            </>
          ) : (
            <span className="flex flex-wrap items-center gap-1.5">
              Not published
              {required ? null : (
                <Badge tone="neutral" dot={false}>
                  Not shown in the shop yet
                </Badge>
              )}
            </span>
          )}
        </Fact>
        <Fact label="Draft">
          {draft ? (
            <Link
              href={routes.legalDocument(draft.id)}
              className="font-medium text-link hover:underline"
            >
              Version {draft.version} is a draft
            </Link>
          ) : (
            <span className="text-ink-muted">No draft</span>
          )}
        </Fact>
        <Fact label="Search engines">
          {ownSeo ? (
            "Own title or description"
          ) : (
            <span className="text-ink-muted">The title of the text</span>
          )}
        </Fact>
        <Fact label="Versions">
          {page.versions === 0 ? (
            <span className="text-ink-muted">None yet</span>
          ) : (
            `${plural(page.versions, "version")}, ${page.archivedVersions} archived`
          )}
        </Fact>
        {LANGUAGES.map((locale) => (
          <Fact
            key={locale}
            label={`${LOCALE_LABEL[locale]} link`}
            className={locale === "en" ? "xl:col-span-2" : "xl:col-span-3"}
          >
            <PageLink page={page} locale={locale} />
          </Fact>
        ))}
      </dl>

      <DataTable
        caption={`Versions of the ${meta.short}, newest first`}
        columns={columns}
        data={versions}
        refreshing={refreshing}
        getRowId={(version) => version.id}
        rowHref={(version) => routes.legalDocument(version.id)}
        empty={
          filter && page.versions > 0 ? (
            <EmptyState
              icon={<ScrollText />}
              title={`No ${filter.toLowerCase()} version of the ${meta.short}`}
              className="py-10"
            >
              Its {plural(page.versions, "version")}{" "}
              {page.versions === 1 ? "is" : "are"} in another state. Clear the
              filter to see the whole history.
            </EmptyState>
          ) : (
            <EmptyState
              icon={<ScrollText />}
              title={`No ${meta.short} yet`}
              className="py-10"
            >
              {required
                ? "Nobody can check out until a version is published. Start the first version, write the text and publish it."
                : "Start the first version when the shop needs this page. Until one is published, the shop does not show it."}
            </EmptyState>
          )
        }
      />
    </section>
  );
}

/**
 * The legal pages of the shop: what is published and drafted of each,
 * its address, and its versions.
 */
export function LegalView() {
  const can = useCan();
  const overview = useLegalPages();
  // The whole history: what a new version starts from, and what a version
  // is compared with, whatever the filter shows.
  const list = useLegalDocuments();
  const [filters, setFilters] = useUrlState({
    state: param.oneOf(LEGAL_STATES),
  });
  const shown = useLegalDocuments(filters.state);
  const [type, setType] = useState<LegalType>("terms");
  const [starting, setStarting] = useState(false);
  const [settings, setSettings] = useState(false);
  const [comparing, setComparing] = useState<ComparePair | null>(null);

  const pages = overview.data?.items ?? null;
  const groups = useMemo(
    () => (list.data ? groupByType(list.data.items) : null),
    [list.data],
  );
  const shownGroups = useMemo(
    () => (shown.data ? groupByType(shown.data.items) : null),
    [shown.data],
  );
  const requiredTypes = overview.data?.requiredTypes ?? [];
  const blocking = pages ? unpublishedRequiredTypes(pages, requiredTypes) : [];
  const failed =
    overview.isError && !overview.data
      ? overview
      : list.isError && !list.data
        ? list
        : shown.isError && !shown.data
          ? shown
          : null;
  const notice = failed ? describeError(failed.error) : null;
  const pageOf = (entry: LegalType) =>
    pages?.find((page) => page.type === entry) ?? null;
  const name = (entry: LegalType) => `the ${LEGAL_TYPE[entry]?.short ?? entry}`;

  return (
    <RequirePermission permission="legal.read">
      <PageHeader
        title="Legal texts"
        description="The legal pages of the shop, each with its version history. Customers accept the terms and the privacy policy at checkout: both must be published before anyone can check out. The other pages inform. Publishing a version archives the one before, which stays readable and never changes: a correction is a new version."
      />
      <PageBody className="gap-8">
        {/* Gone once every prepared text is live. */}
        <PreparedLegalTexts />

        <FilterBar
          active={Boolean(filters.state)}
          onClear={() => setFilters({ state: undefined })}
          clearLabel="Show every version"
        >
          <FilterSelect
            label="State"
            value={filters.state}
            options={statusOptions(LEGAL_STATE)}
            onChange={(state) => setFilters({ state })}
          />
        </FilterBar>

        {blocking.length > 0 ? (
          <Alert
            tone="danger"
            title={`Checkout is refused: ${blocking
              .map(name)
              .join(
                " and ",
              )} ${blocking.length === 1 ? "is" : "are"} not published`}
            actions={
              can("legal.manage")
                ? blocking.map((entry) => {
                    const draft = pageOf(entry)?.draft;
                    return draft ? (
                      <Button key={entry} size="sm" asChild>
                        <Link href={routes.legalDocument(draft.id)}>
                          Open the draft of {name(entry)}
                        </Link>
                      </Button>
                    ) : (
                      <Button
                        key={entry}
                        size="sm"
                        onClick={() => {
                          setType(entry);
                          setStarting(true);
                        }}
                      >
                        Start {name(entry)}
                      </Button>
                    );
                  })
                : null
            }
          >
            The shop accepts no order until{" "}
            {requiredTypes.map(name).join(" and ")}{" "}
            {requiredTypes.length === 1 ? "has" : "have"} a published version.
          </Alert>
        ) : null}

        {notice ? (
          <Alert
            tone="danger"
            title="The legal texts could not be loaded"
            actions={
              <Button onClick={() => void failed?.refetch()}>Try again</Button>
            }
          >
            {notice.message}
            {notice.requestId ? (
              <span className="mt-1 block font-mono text-2xs break-all">
                {notice.technical} · Request {notice.requestId}
              </span>
            ) : null}
          </Alert>
        ) : pages && groups && shownGroups ? (
          // Every page, in the order the API answers them.
          pages.map((page) => (
            <TypeSection
              key={page.type}
              page={page}
              versions={shownGroups[page.type] ?? []}
              all={groups[page.type] ?? []}
              filter={filters.state ? LEGAL_STATE[filters.state].label : null}
              refreshing={shown.isPlaceholderData}
              onCompare={setComparing}
              onNewVersion={() => {
                setType(page.type);
                setStarting(true);
              }}
              onPageSettings={() => {
                setType(page.type);
                setSettings(true);
              }}
            />
          ))
        ) : (
          <div className="flex flex-col gap-8" aria-busy="true">
            <span className="sr-only" role="status">
              Loading the legal texts
            </span>
            {LEGAL_TYPES.map((entry) => (
              <div key={entry} className="flex flex-col gap-3">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-28 rounded-lg" />
              </div>
            ))}
          </div>
        )}
      </PageBody>

      <NewVersionDialog
        type={type}
        versions={groups?.[type] ?? []}
        acceptedAtCheckout={requiredTypes.includes(type)}
        open={starting}
        onOpenChange={setStarting}
      />
      <PageSettingsDialog
        page={pageOf(type)}
        open={settings}
        onOpenChange={setSettings}
      />
      <CompareDialog pair={comparing} onClose={() => setComparing(null)} />
    </RequirePermission>
  );
}
