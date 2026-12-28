"use client";

import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useState, type ReactNode } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
} from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import { SectionTitle } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Fact,
  Skeleton,
} from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import {
  NEWSLETTER_CONSENT_STATUSES,
  NEWSLETTER_RULES,
  type Id,
  type NewsletterConsent,
  type NewsletterConsentStatus,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { formatDate } from "@/lib/format/dates";
import { LOCALE_LABEL } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { NEWSLETTER_CONSENT_STATUS, statusOptions } from "@/lib/status";
import {
  CONSENT_PAGE_SIZE,
  useNewsletterConsent,
  useNewsletterConsents,
} from "./queries";
import {
  PROOF_LABEL,
  PROOF_MEANING,
  SOURCE_LABEL,
  withdrawnHow,
} from "./rules";

// The consent records of the newsletter (41, since 2026-12-26): the proof of
// every yes to news. Read only: no button here changes a record, and the
// API has no call that could. Since 2026-12-27 a record says whether its
// yes names reminders of a cart (`coversCartReminders`), and what it said
// before it was renewed to newer words (`earlier`).

const NOT_RECORDED = <span className="text-ink-subtle">Not recorded</span>;

const placeOf = (consent: Pick<NewsletterConsent, "place">) =>
  SOURCE_LABEL[consent.place] ?? consent.place;
const proofOf = (consent: Pick<NewsletterConsent, "proof">) =>
  PROOF_LABEL[consent.proof] ?? consent.proof;

/** "Yes" only for a yes the API says covers reminders of a cart. */
function CartReminders({ consent }: { consent: NewsletterConsent }) {
  return consent.coversCartReminders ? (
    <span className="font-medium text-ink">Yes</span>
  ) : (
    <span className="text-ink-muted">No</span>
  );
}

/** "Withdrawn on … · how", or a quiet line while the yes is in force. */
function Withdrawn({ consent }: { consent: NewsletterConsent }) {
  if (!consent.withdrawnAt) {
    return <span className="text-ink-subtle">Not withdrawn</span>;
  }
  const how = withdrawnHow(consent);
  return (
    <span className="flex flex-col">
      <DateTime value={consent.withdrawnAt} short />
      {how ? <span className="text-13 text-ink-subtle">{how}</span> : null}
    </span>
  );
}

/** The day a withdrawn record deletes itself; nothing while it is in force. */
function DeletedAfter({ consent }: { consent: NewsletterConsent }) {
  return consent.deleteAfter ? (
    <span className="tabular">{formatDate(consent.deleteAfter)}</span>
  ) : (
    <span className="text-ink-subtle">Kept while in force</span>
  );
}

// --- The whole record ---------------------------------------------------------

function Group({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5">
      <h3 className="text-xs font-semibold text-ink-subtle">{title}</h3>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">{children}</dl>
      {note ? <p className="text-13 text-ink-muted">{note}</p> : null}
    </section>
  );
}

function Address({ value }: { value: string | null }) {
  return value ? (
    <span className="break-all tabular">{value}</span>
  ) : (
    NOT_RECORDED
  );
}

function Browser({ value }: { value: string | null }) {
  return value ? <span className="break-words">{value}</span> : NOT_RECORDED;
}

function Record({ consent }: { consent: NewsletterConsent }) {
  const can = useCan();
  const how = withdrawnHow(consent);
  return (
    <>
      <Group title="The record">
        <Fact label="Email address">
          <span className="break-all">{consent.email}</span>
        </Fact>
        <Fact label="Customer account">
          {consent.customerId ? (
            can("customers.read") ? (
              <Link
                href={routes.customer(consent.customerId)}
                className="font-medium text-link hover:underline"
              >
                Open the customer
              </Link>
            ) : (
              "Yes"
            )
          ) : (
            <span className="text-ink-subtle">No account</span>
          )}
        </Fact>
        <Fact label="Language">
          {LOCALE_LABEL[consent.locale] ?? consent.locale}
        </Fact>
        <Fact label="Recorded">
          <DateTime value={consent.createdAt} />
        </Fact>
      </Group>

      <Group title="The yes">
        <Fact label="Where">{placeOf(consent)}</Fact>
        <Fact label="Given on">
          <DateTime value={consent.givenAt} />
        </Fact>
        <Fact label="Proof" className="sm:col-span-2">
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">{proofOf(consent)}</span>
            {PROOF_MEANING[consent.proof] ? (
              <span className="text-13 text-ink-muted">
                {PROOF_MEANING[consent.proof]}
              </span>
            ) : null}
          </span>
        </Fact>
        <Fact label="Signed in to the account of the address">
          {consent.signedIn ? "Yes" : "No"}
        </Fact>
        <Fact label="Cart reminders" className="sm:col-span-2">
          <span className="flex flex-col gap-0.5">
            <CartReminders consent={consent} />
            <span className="text-13 text-ink-muted">
              Only a yes that is in force and was given to words that name
              reminders of a cart gets a cart reminder.
            </span>
          </span>
        </Fact>
        <Fact label="IP address">
          <Address value={consent.ip} />
        </Fact>
        <Fact label="Browser" className="sm:col-span-2">
          <Browser value={consent.userAgent} />
        </Fact>
      </Group>

      <section
        aria-label="The words beside the box"
        className="flex flex-col gap-2.5"
      >
        <h3 className="text-xs font-semibold text-ink-subtle">
          The words beside the box
        </h3>
        {consent.wording ? (
          <figure className="glass-inset flex flex-col gap-1.5 rounded-lg px-3.5 py-3">
            <blockquote
              lang={consent.locale}
              className="text-sm break-words text-ink"
            >
              {consent.wording.text}
            </blockquote>
            <figcaption className="text-13 text-ink-subtle">
              Version {consent.wording.version}, as the person saw it.
            </figcaption>
          </figure>
        ) : (
          <p className="text-13 text-ink-muted">
            Not recorded: a yes of before 26 Dec 2026 kept no words.
          </p>
        )}
      </section>

      {consent.earlier.length > 0 ? (
        <section aria-label="Earlier words" className="flex flex-col gap-2.5">
          <h3 className="text-xs font-semibold text-ink-subtle">
            Earlier words
          </h3>
          <p className="text-13 text-ink-muted">
            What this yes said before the person agreed to newer words, the
            oldest first.
          </p>
          <ol className="flex flex-col gap-2">
            {consent.earlier.map((entry, index) => (
              <li key={`${index}-${entry.givenAt}`}>
                <figure className="glass-inset flex flex-col gap-1.5 rounded-lg px-3.5 py-3">
                  {entry.wording ? (
                    <blockquote
                      lang={consent.locale}
                      className="text-sm break-words text-ink"
                    >
                      {entry.wording.text}
                    </blockquote>
                  ) : (
                    <p className="text-sm text-ink-muted">
                      Not recorded: a yes of before 26 Dec 2026 kept no words.
                    </p>
                  )}
                  <figcaption className="flex flex-wrap gap-x-3 gap-y-0.5 text-13 text-ink-subtle">
                    {entry.wording ? (
                      <span>Version {entry.wording.version}</span>
                    ) : null}
                    <span>{placeOf(entry)}</span>
                    <span>{proofOf(entry)}</span>
                    <span>
                      Given on <DateTime value={entry.givenAt} />
                    </span>
                  </figcaption>
                </figure>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {consent.proof === "double_opt_in" || consent.confirmedAt ? (
        <Group title="Confirmed by email link">
          <Fact label="Confirmed on">
            {consent.confirmedAt ? (
              <DateTime value={consent.confirmedAt} />
            ) : (
              NOT_RECORDED
            )}
          </Fact>
          <Fact label="IP address">
            <Address value={consent.confirmedIp} />
          </Fact>
          <Fact label="Browser" className="sm:col-span-2">
            <Browser value={consent.confirmedUserAgent} />
          </Fact>
        </Group>
      ) : null}

      {consent.status === "withdrawn" || consent.withdrawnAt ? (
        <Group
          title="Withdrawn"
          note="The record is kept for three years after the end of the year of the withdrawal and then deletes itself."
        >
          <Fact label="Withdrawn on">
            <DateTime value={consent.withdrawnAt} />
          </Fact>
          <Fact label="How">{how ?? NOT_RECORDED}</Fact>
          <Fact label="Deleted after">
            {consent.deleteAfter ? (
              <span className="tabular">{formatDate(consent.deleteAfter)}</span>
            ) : (
              NOT_RECORDED
            )}
          </Fact>
        </Group>
      ) : null}
    </>
  );
}

/**
 * One consent record (`GET /newsletter/consents/{id}`) with everything of
 * it, the words of the box included. There is nothing to press but
 * "Close": the record is the proof.
 */
export function ConsentRecordDialog({
  id,
  row,
  onClose,
}: {
  /** The record to show; `undefined`: closed. */
  id: Id | undefined;
  /** The row of the list, shown until the record itself has loaded. */
  row?: NewsletterConsent;
  onClose: () => void;
}) {
  const query = useNewsletterConsent(id, row);
  const consent = query.data;
  return (
    <Dialog
      open={Boolean(id)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="lg">
        <DialogHeader
          title={
            <span className="flex flex-wrap items-center gap-2.5">
              Consent record
              {consent ? (
                <StatusBadge kind="newsletterConsent" value={consent.status} />
              ) : null}
            </span>
          }
          description="The proof of one yes to news, as it was recorded. It cannot be changed here or anywhere else."
        />
        <DialogBody className="gap-5">
          {query.isError && !consent ? (
            <Alert
              tone="danger"
              title="The record could not be loaded"
              actions={
                <Button onClick={() => void query.refetch()}>Try again</Button>
              }
            >
              {errorMessage(query.error)}
            </Alert>
          ) : consent ? (
            <Record consent={consent} />
          ) : (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-24 rounded-lg" />
              <Skeleton className="h-20 rounded-lg" />
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button size="lg">Close</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- The list -------------------------------------------------------------------

/** Opens a record; handed to the rows, so that the columns never change. */
const OpenRecord = createContext<(consent: NewsletterConsent) => void>(
  () => undefined,
);

function OpenButton({
  consent,
  children,
  className,
}: {
  consent: NewsletterConsent;
  children?: ReactNode;
  className?: string;
}) {
  const open = useContext(OpenRecord);
  return (
    <button
      type="button"
      onClick={() => open(consent)}
      aria-label={`Open the consent record of ${consent.email}`}
      className={className}
    >
      {children ?? consent.email}
    </button>
  );
}

const columns: Column<NewsletterConsent>[] = [
  {
    id: "email",
    header: "Email address",
    cell: ({ row }) => (
      <OpenButton
        consent={row.original}
        className="block max-w-full truncate text-left font-semibold text-link hover:underline"
      />
    ),
    meta: { skeleton: "w-44", className: "max-w-56 min-[1440px]:max-w-80" },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => (
      <StatusBadge kind="newsletterConsent" value={row.original.status} />
    ),
  },
  {
    id: "place",
    header: "Where",
    cell: ({ row }) => placeOf(row.original),
    meta: { from: "lg", skeleton: "w-16" },
  },
  {
    id: "proof",
    header: "Proof",
    cell: ({ row }) => proofOf(row.original),
    meta: { from: "md", skeleton: "w-32" },
  },
  {
    id: "cartReminders",
    header: "Cart reminders",
    cell: ({ row }) => <CartReminders consent={row.original} />,
    meta: { from: "lg", skeleton: "w-10" },
  },
  {
    id: "givenAt",
    header: "Given on",
    cell: ({ row }) => <DateTime value={row.original.givenAt} short />,
    meta: { from: "sm", skeleton: "w-24" },
  },
  {
    id: "withdrawn",
    header: "Withdrawn on and how",
    cell: ({ row }) => <Withdrawn consent={row.original} />,
    meta: { from: "md", skeleton: "w-28" },
  },
  {
    id: "deleteAfter",
    header: "Deleted after",
    cell: ({ row }) => <DeletedAfter consent={row.original} />,
    meta: { from: "xl", skeleton: "w-24" },
  },
];

function RecordCard({ consent }: { consent: NewsletterConsent }) {
  return (
    <div className="glass-card flex flex-col gap-2 rounded-xl p-3.5">
      <span className="flex items-start justify-between gap-3">
        <OpenButton
          consent={consent}
          className="min-w-0 truncate text-left text-base font-semibold text-link hover:underline"
        />
        <StatusBadge kind="newsletterConsent" value={consent.status} />
      </span>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        <Fact label="Where">{placeOf(consent)}</Fact>
        <Fact label="Proof">{proofOf(consent)}</Fact>
        <Fact label="Cart reminders">
          <CartReminders consent={consent} />
        </Fact>
        <Fact label="Given on">
          <DateTime value={consent.givenAt} short />
        </Fact>
        <Fact label="Withdrawn on and how">
          <Withdrawn consent={consent} />
        </Fact>
        <Fact label="Deleted after">
          <DeletedAfter consent={consent} />
        </Fact>
      </dl>
    </div>
  );
}

/**
 * The tab "Consent records" of the newsletter page (`GET
 * /newsletter/consents`): one row per yes, newest first, in pages. Filter
 * by status, search by the beginning of the address. A row opens the whole
 * record. Read only.
 */
export function ConsentRecords() {
  const [state, setState] = useUrlState({
    consentStatus: param.oneOf(NEWSLETTER_CONSENT_STATUSES),
    consentQ: param.text(NEWSLETTER_RULES.consentSearchMax),
    consentPage: param.page(),
    // The record whose details are open.
    consent: param.id(),
  });
  const q = state.consentQ.trim() || undefined;
  const records = useNewsletterConsents({
    status: state.consentStatus,
    q,
    page: state.consentPage,
    limit: CONSENT_PAGE_SIZE,
  });
  const rows = records.data?.items;
  const filtered = Boolean(state.consentStatus || q);
  const clear = () =>
    setState({ consentStatus: undefined, consentQ: "", consentPage: 1 });

  return (
    <OpenRecord.Provider value={(consent) => setState({ consent: consent.id })}>
      <section className="flex flex-col gap-3">
        <SectionTitle description="The proof of every yes to news: who agreed, where, to which words, and how the address was shown to be theirs. A record is written once and only its end is added. Nothing here can be changed.">
          Consent records
        </SectionTitle>

        <FilterBar
          active={filtered}
          onClear={clear}
          clearLabel="Clear the filters"
        >
          <SearchField
            label="Search the consent records"
            placeholder="Beginning of the address"
            value={state.consentQ}
            hint="The beginning of the email address."
            onChange={(text) => setState({ consentQ: text, consentPage: 1 })}
          />
          <FilterSelect<NewsletterConsentStatus>
            label="Status"
            value={state.consentStatus}
            options={statusOptions(NEWSLETTER_CONSENT_STATUS)}
            onChange={(status) =>
              setState({ consentStatus: status, consentPage: 1 })
            }
          />
        </FilterBar>

        <DataTable
          caption="Consent records of the newsletter, newest first"
          columns={columns}
          data={rows}
          getRowId={(consent) => consent.id}
          refreshing={records.isPlaceholderData}
          error={records.error}
          onRetry={() => void records.refetch()}
          card={(consent) => <RecordCard consent={consent} />}
          empty={
            <EmptyState
              icon={<ShieldCheck />}
              title={
                filtered ? "No record matches" : "No consent is recorded yet."
              }
              action={
                filtered ? (
                  <Button onClick={clear}>Clear the filters</Button>
                ) : null
              }
            >
              {filtered
                ? "Change the filters or clear them."
                : "A record is written when somebody says yes to news: in the footer, at checkout, at sign-up or in the profile."}
            </EmptyState>
          }
          footer={
            records.data ? (
              <Pagination
                page={records.data.page}
                limit={records.data.limit}
                total={records.data.total}
                totalPages={records.data.totalPages}
                onPage={(page) => setState({ consentPage: page })}
                noun="consent record"
              />
            ) : null
          }
        />

        <ConsentRecordDialog
          id={state.consent}
          row={rows?.find((row) => row.id === state.consent)}
          onClose={() => setState({ consent: undefined })}
        />
      </section>
    </OpenRecord.Provider>
  );
}

/**
 * The same records for one customer (`customerId`), as a card on the page
 * of the customer: needs `notifications.read`. The records of a closed
 * account stay: they are the proof that news were sent with consent.
 */
export function CustomerConsentRecords({ customerId }: { customerId: Id }) {
  const can = useCan();
  const read = can("notifications.read");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Id | undefined>(undefined);
  const records = useNewsletterConsents(
    { customerId, page, limit: CONSENT_PAGE_SIZE },
    read,
  );
  if (!read) return null;
  const rows = records.data?.items;

  return (
    <Card>
      <CardHeader
        title="Newsletter consent records"
        description="The proof of every yes this customer gave to news. Read only."
      />
      {records.isError && !rows ? (
        <CardBody>
          <Alert
            tone="danger"
            title="The consent records could not be loaded"
            actions={
              <Button onClick={() => void records.refetch()}>Try again</Button>
            }
          >
            {errorMessage(records.error)}
          </Alert>
        </CardBody>
      ) : !rows ? (
        <CardBody>
          <Skeleton className="h-16 rounded-lg" />
        </CardBody>
      ) : rows.length === 0 ? (
        <CardBody>
          <p className="text-sm text-ink-muted">
            No consent is recorded for this customer.
          </p>
        </CardBody>
      ) : (
        <OpenRecord.Provider value={(consent) => setOpen(consent.id)}>
          <ul className="divide-y divide-line">
            {rows.map((consent) => (
              <li
                key={consent.id}
                className="flex flex-col gap-2 px-4 py-3 sm:px-5"
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <StatusBadge
                    kind="newsletterConsent"
                    value={consent.status}
                  />
                  <OpenButton
                    consent={consent}
                    className="text-13 font-medium text-link hover:underline"
                  >
                    Open the record
                  </OpenButton>
                </span>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                  <Fact label="Where">{placeOf(consent)}</Fact>
                  <Fact label="Proof">{proofOf(consent)}</Fact>
                  <Fact label="Cart reminders">
                    <CartReminders consent={consent} />
                  </Fact>
                  <Fact label="Given on">
                    <DateTime value={consent.givenAt} short />
                  </Fact>
                  <Fact label="Withdrawn on and how">
                    <Withdrawn consent={consent} />
                  </Fact>
                  {consent.deleteAfter ? (
                    <Fact label="Deleted after">
                      <DeletedAfter consent={consent} />
                    </Fact>
                  ) : null}
                </dl>
              </li>
            ))}
          </ul>
          {records.data && records.data.totalPages > 1 ? (
            <CardBody>
              <Pagination
                page={records.data.page}
                limit={records.data.limit}
                total={records.data.total}
                totalPages={records.data.totalPages}
                onPage={setPage}
                noun="consent record"
              />
            </CardBody>
          ) : null}
        </OpenRecord.Provider>
      )}
      <ConsentRecordDialog
        id={open}
        row={rows?.find((row) => row.id === open)}
        onClose={() => setOpen(undefined)}
      />
    </Card>
  );
}
