"use client";

import { Mail, MailPlus, Paperclip } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { Alert, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/error-text";
import { isSessionError } from "@/lib/api/errors";
import {
  EMAIL_CATEGORIES,
  EMAIL_RULES,
  type ComposedEmailSummary,
  type EmailStatus,
} from "@/lib/api/types";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { EmailSettings } from "./email-settings";
import {
  CATEGORY_LABEL,
  CATEGORY_OPTIONS,
  NO_DELIVERY_REPORTS,
  recipientsLine,
  subjectOf,
} from "./labels";
import {
  useCreateEmail,
  useEmailCount,
  useEmailSettings,
  useEmails,
} from "./queries";

/** The two lists of emails, and the senders and the signature beside them. */
const LISTS = ["drafts", "sent"] as const;
type ListTab = (typeof LISTS)[number];
const TABS = [...LISTS, "settings"] as const;
type Tab = (typeof TABS)[number];

const STATUS: Record<ListTab, EmailStatus> = { drafts: "draft", sent: "sent" };

const urlState = {
  tab: param.oneOfOr(TABS, "drafts"),
  category: param.oneOf(EMAIL_CATEGORIES),
  q: param.text(EMAIL_RULES.search),
};

function SubjectLink({ email }: { email: ComposedEmailSummary }) {
  const empty = email.subject.trim() === "";
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Link
        href={routes.email(email.id)}
        className={
          empty
            ? "min-w-0 truncate font-semibold text-link italic hover:underline"
            : "min-w-0 truncate font-semibold text-link hover:underline"
        }
      >
        {subjectOf(email)}
      </Link>
      {email.attachments.length > 0 ? (
        <span
          className="flex shrink-0 items-center gap-0.5 text-xs text-ink-subtle tabular"
          title={`${email.attachments.length} attached`}
        >
          <Paperclip aria-hidden="true" className="size-3.5" />
          <span className="sr-only">Files attached: </span>
          {email.attachments.length}
        </span>
      ) : null}
    </span>
  );
}

function Recipients({ email }: { email: ComposedEmailSummary }) {
  const copies = email.cc.length + email.bcc.length;
  return (
    <span className="block max-w-full truncate">
      {recipientsLine(email.to)}
      {copies > 0 ? (
        <span className="text-ink-subtle"> · {copies} in copy</span>
      ) : null}
    </span>
  );
}

function Sender({ email }: { email: ComposedEmailSummary }) {
  return email.from ? (
    <span className="block max-w-full truncate" title={email.from.address}>
      {email.from.name}
    </span>
  ) : (
    <Badge tone="attention">Not available</Badge>
  );
}

const subject: Column<ComposedEmailSummary> = {
  id: "subject",
  header: "Subject",
  cell: ({ row }) => <SubjectLink email={row.original} />,
  meta: { skeleton: "w-48", className: "max-w-72" },
};
const to: Column<ComposedEmailSummary> = {
  id: "to",
  header: "To",
  cell: ({ row }) => <Recipients email={row.original} />,
  meta: { skeleton: "w-36", className: "max-w-56" },
};
const from: Column<ComposedEmailSummary> = {
  id: "from",
  header: "From",
  cell: ({ row }) => <Sender email={row.original} />,
  meta: { from: "lg", skeleton: "w-28", className: "max-w-44" },
};
const category: Column<ComposedEmailSummary> = {
  id: "category",
  header: "Category",
  cell: ({ row }) => CATEGORY_LABEL[row.original.category],
  meta: { from: "md", skeleton: "w-24" },
};

const COLUMNS: Record<ListTab, Column<ComposedEmailSummary>[]> = {
  drafts: [
    subject,
    to,
    from,
    category,
    {
      id: "admin",
      header: "Written by",
      cell: ({ row }) =>
        (row.original.updatedBy ?? row.original.createdBy)?.name ?? "—",
      meta: { from: "xl", skeleton: "w-24" },
    },
    {
      id: "changed",
      header: "Last saved",
      cell: ({ row }) => <DateTime value={row.original.updatedAt} short />,
      meta: { skeleton: "w-24" },
    },
  ],
  sent: [
    subject,
    to,
    from,
    category,
    {
      id: "admin",
      header: "Sent by",
      cell: ({ row }) => row.original.sentBy?.name ?? "—",
      meta: { from: "xl", skeleton: "w-24" },
    },
    {
      id: "sent",
      header: "Sent",
      cell: ({ row }) => <DateTime value={row.original.sentAt} short />,
      meta: { skeleton: "w-24" },
    },
    {
      id: "status",
      header: "Status",
      cell: ({ row }) =>
        row.original.delivery ? (
          <StatusBadge
            kind="emailMessage"
            value={row.original.delivery.status}
          />
        ) : null,
      meta: { skeleton: "w-20" },
    },
  ],
};

function EmailCard({
  email,
  tab,
}: {
  email: ComposedEmailSummary;
  tab: ListTab;
}) {
  return (
    <div className="glass-card flex flex-col gap-2 rounded-xl p-3.5">
      <span className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <SubjectLink email={email} />
          <span className="truncate text-13 text-ink-subtle">
            To: {recipientsLine(email.to)}
          </span>
        </span>
        {email.delivery ? (
          <StatusBadge kind="emailMessage" value={email.delivery.status} />
        ) : null}
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13 text-ink-muted">
        <DateTime
          value={tab === "sent" ? email.sentAt : email.updatedAt}
          short
        />
        <span>{CATEGORY_LABEL[email.category]}</span>
        {email.from ? (
          <span className="truncate">{email.from.name}</span>
        ) : null}
      </span>
    </div>
  );
}

/**
 * The emails written in the panel (44): the drafts that are being written
 * and the history of what was sent, with what became of it. A row opens
 * the email: a draft in the composer, a sent one with its messages. The
 * third tab, "Email Settings", holds the senders and the signature.
 */
export function EmailsView() {
  return (
    <RequirePermission permission="notifications.read">
      <EmailsList />
    </RequirePermission>
  );
}

function EmailsList() {
  const router = useRouter();
  const [state, setState] = useUrlState(urlState);
  const tab = state.tab;
  const create = useCreateEmail();
  /** The email settings were changed and are not saved yet. */
  const [unsaved, setUnsaved] = useState(false);
  /** What waits for the answer to "Leave without saving?". */
  const [held, setHeld] = useState<{ go: () => void } | null>(null);

  /** Leaving the tab of the settings loses what was typed there: ask first. */
  function leave(go: () => void): void {
    if (tab === "settings" && unsaved) setHeld({ go });
    else go();
  }

  async function start(): Promise<void> {
    try {
      const email = await create.mutateAsync({});
      router.push(routes.email(email.id));
    } catch (error) {
      if (!isSessionError(error)) {
        notify.error(error, "The draft could not be started");
      }
    }
  }

  const newEmail = (
    <ActionButton
      permission="notifications.manage"
      variant="primary"
      icon={<MailPlus />}
      loading={create.isPending}
      onClick={() => leave(() => void start())}
    >
      New email
    </ActionButton>
  );

  return (
    <>
      <PageHeader
        title="Emails"
        description="Write an email to customers or to any address. The shop adds its look, the signature and the foot with the company details. An email is a draft until it is sent; after that it stays here with what became of every message."
        actions={newEmail}
      />
      <PageBody className="gap-3">
        <Tabs
          value={tab}
          onValueChange={(value) =>
            leave(() => setState({ tab: value as Tab }))
          }
        >
          <TabsList aria-label="Emails and their settings">
            <TabsTrigger value="drafts">Drafts</TabsTrigger>
            <TabsTrigger value="sent">Sent</TabsTrigger>
            <TabsTrigger value="settings">Email Settings</TabsTrigger>
          </TabsList>
          {LISTS.map((value) => (
            <TabsContent
              key={value}
              value={value}
              className="mt-3 flex flex-col gap-3"
            >
              {value === tab ? (
                <EmailRows tab={value} newEmail={newEmail} />
              ) : null}
            </TabsContent>
          ))}
          <TabsContent value="settings" className="mt-4">
            {tab === "settings" ? (
              <EmailSettings onDirtyChange={setUnsaved} />
            ) : null}
          </TabsContent>
        </Tabs>
        <ConfirmDialog
          open={held !== null}
          onOpenChange={(open) => {
            if (!open) setHeld(null);
          }}
          title="Leave without saving?"
          description="The changes of the email settings are not saved yet. They are lost when you leave the tab."
          confirmLabel="Leave without saving"
          cancelLabel="Stay"
          tone="danger"
          onConfirm={() => held?.go()}
        />
      </PageBody>
    </>
  );
}

/** One of the two lists: its filters, its rows and "load more". */
function EmailRows({ tab, newEmail }: { tab: ListTab; newEmail: ReactNode }) {
  const [state, setState] = useUrlState(urlState);
  const filters = {
    status: STATUS[tab],
    category: state.category,
    q: state.q.trim() || undefined,
  };
  const emails = useEmails(
    filters,
    tab === "sent" ? "sentAt:desc" : "updatedAt:desc",
  );
  const total = useEmailCount(filters);
  const settings = useEmailSettings();

  const rows = emails.data?.pages.flatMap((page) => page.items);
  const filtered = Boolean(state.category || state.q);
  const clear = () => setState({ category: undefined, q: "" });
  const noun = tab === "sent" ? "sent email" : "draft";

  return (
    <>
      {tab === "sent" && settings.data?.deliveryReports === false ? (
        <Alert tone="info">{NO_DELIVERY_REPORTS}</Alert>
      ) : null}
      <FilterBar
        active={filtered}
        onClear={clear}
        clearLabel="Clear the filters"
      >
        <SearchField
          label="Search the emails"
          placeholder="Subject or email address"
          value={state.q}
          onChange={(q) => setState({ q })}
        />
        <FilterSelect
          label="Category"
          value={state.category}
          options={CATEGORY_OPTIONS}
          onChange={(next) => setState({ category: next })}
        />
      </FilterBar>
      <DataTable
        caption={
          tab === "sent"
            ? "Sent emails, newest first"
            : "Drafts, last saved first"
        }
        columns={COLUMNS[tab]}
        data={rows}
        getRowId={(email) => email.id}
        refreshing={emails.isPlaceholderData}
        error={emails.error}
        onRetry={() => void emails.refetch()}
        rowHref={(email) => routes.email(email.id)}
        card={(email) => <EmailCard email={email} tab={tab} />}
        empty={
          <EmptyState
            icon={<Mail />}
            title={
              filtered
                ? `No ${noun} matches`
                : tab === "sent"
                  ? "No email was sent yet"
                  : "No draft"
            }
            action={
              filtered ? (
                <Button onClick={clear}>Clear the filters</Button>
              ) : tab === "drafts" ? (
                newEmail
              ) : null
            }
          >
            {filtered
              ? "Change the search or the category, or clear them."
              : tab === "sent"
                ? "An email appears here as soon as it is sent, with the status of every message."
                : "An email that is being written waits here until it is sent or discarded."}
          </EmptyState>
        }
        footer={
          <>
            {emails.isFetchNextPageError ? (
              <Alert
                tone="danger"
                title="More emails could not be loaded"
                actions={
                  <Button onClick={() => void emails.fetchNextPage()}>
                    Try again
                  </Button>
                }
              >
                {errorMessage(emails.error)}
              </Alert>
            ) : null}
            <LoadMore
              shown={rows?.length ?? 0}
              total={total.data?.total}
              noun={noun}
              hasMore={emails.hasNextPage}
              loading={emails.isFetchingNextPage}
              onLoadMore={() => void emails.fetchNextPage()}
            />
          </>
        }
      />
    </>
  );
}
