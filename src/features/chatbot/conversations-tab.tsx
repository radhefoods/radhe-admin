"use client";

import { MessagesSquare, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  chipClass,
  chipRemoveClass,
  chipTriggerClass,
  type FilterOption,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { CustomerCell, CustomerName } from "@/components/domain/customer";
import { DateTime } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import {
  CHAT_CUSTOMER_FILTERS,
  LOCALES,
  type ChatConversation,
  type ChatCustomerFilter,
  type Locale,
} from "@/lib/api/types";
import { formatDateTime } from "@/lib/format/dates";
import { plural } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { chatLanguage, formatUsd } from "./chatbot";
import { useChatbot, useChatConversations } from "./queries";

const CUSTOMER_OPTIONS: FilterOption<ChatCustomerFilter>[] = [
  { value: "account", label: "Customers" },
  { value: "guest", label: "Visitors" },
];

const LANGUAGE_OPTIONS: FilterOption<Locale>[] = LOCALES.map((locale) => ({
  value: locale,
  label: chatLanguage(locale),
}));

/** A filter that is on or off, as a chip. */
function FilterToggle({
  label,
  pressed,
  onChange,
}: {
  label: string;
  pressed: boolean;
  onChange: (pressed: boolean) => void;
}) {
  return (
    <div className={chipClass(pressed)}>
      <button
        type="button"
        aria-pressed={pressed}
        onClick={() => onChange(!pressed)}
        className={chipTriggerClass(false)}
      >
        {label}
      </button>
    </div>
  );
}

/** The marks of a conversation: pointed to customer support, an answer rated as not helpful. */
export function ConversationMarks({
  conversation,
}: {
  conversation: Pick<ChatConversation, "handover" | "unhelpful">;
}) {
  if (!conversation.handover && !conversation.unhelpful) return null;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {conversation.handover ? (
        <Badge tone="attention">Handed over</Badge>
      ) : null}
      {conversation.unhelpful ? <Badge tone="danger">Not helpful</Badge> : null}
    </span>
  );
}

/** Who asked: the account of the customer, or "Visitor". */
function WhoCell({ conversation }: { conversation: ChatConversation }) {
  return conversation.customer ? (
    <CustomerCell customer={conversation.customer} />
  ) : (
    <span className="text-ink-muted">Visitor</span>
  );
}

function StartedLink({ conversation }: { conversation: ChatConversation }) {
  return (
    <Link
      href={routes.chatConversation(conversation.id)}
      aria-label={`Open the conversation of ${formatDateTime(conversation.startedAt)}`}
      className="font-semibold text-link hover:underline"
    >
      <DateTime value={conversation.startedAt} short />
    </Link>
  );
}

const columns: Column<ChatConversation>[] = [
  {
    id: "started",
    header: "Started",
    cell: ({ row }) => <StartedLink conversation={row.original} />,
    meta: { skeleton: "w-24" },
  },
  {
    id: "lastMessage",
    header: "Last message",
    cell: ({ row }) => <DateTime value={row.original.lastMessageAt} short />,
    meta: { from: "lg", skeleton: "w-24" },
  },
  {
    id: "customer",
    header: "Customer",
    cell: ({ row }) => <WhoCell conversation={row.original} />,
    meta: { skeleton: "w-36", className: "max-w-56" },
  },
  {
    id: "language",
    header: "Language",
    cell: ({ row }) => chatLanguage(row.original.locale),
    meta: { from: "md", skeleton: "w-14" },
  },
  {
    id: "messages",
    header: "Messages",
    cell: ({ row }) => (
      <span className="tabular">
        {row.original.messageCount.toLocaleString("en")}
      </span>
    ),
    meta: { align: "right", skeleton: "w-8" },
  },
  {
    id: "firstMessage",
    header: "First question",
    cell: ({ row }) =>
      row.original.firstMessage ? (
        <span className="line-clamp-2 text-13 text-ink-muted">
          {row.original.firstMessage}
        </span>
      ) : (
        <span className="text-ink-subtle">—</span>
      ),
    meta: { skeleton: "w-48", className: "max-w-72 whitespace-normal" },
  },
  {
    id: "marks",
    header: "Marks",
    cell: ({ row }) => <ConversationMarks conversation={row.original} />,
    meta: { skeleton: "w-20" },
  },
  {
    id: "cost",
    header: "Cost",
    cell: ({ row }) => (
      <span className="tabular">{formatUsd(row.original.costUsd)}</span>
    ),
    meta: { align: "right", skeleton: "w-14" },
  },
];

function ConversationCard({
  conversation,
}: {
  conversation: ChatConversation;
}) {
  return (
    <div className="glass-card flex flex-col gap-2 rounded-xl p-3.5">
      <span className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <StartedLink conversation={conversation} />
          <span className="truncate text-13 text-ink-subtle">
            {conversation.customer ? (
              <CustomerName customer={conversation.customer} />
            ) : (
              "Visitor"
            )}
          </span>
        </span>
        <ConversationMarks conversation={conversation} />
      </span>
      {conversation.firstMessage ? (
        <p className="line-clamp-3 text-13 text-ink-muted">
          {conversation.firstMessage}
        </p>
      ) : null}
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13 text-ink-muted">
        <span>{chatLanguage(conversation.locale)}</span>
        <span>{plural(conversation.messageCount, "message")}</span>
        <span className="tabular">{formatUsd(conversation.costUsd)}</span>
        <span>
          Last message <DateTime value={conversation.lastMessageAt} short />
        </span>
      </span>
    </div>
  );
}

/**
 * The tab "Conversations": what customers asked and what the assistant
 * answered, newest first, by cursor. The filters are those of the API and
 * are kept in the address; `customerId` comes from a customer's page.
 */
export function ConversationsTab() {
  const [state, setState] = useUrlState({
    customer: param.oneOf(CHAT_CUSTOMER_FILTERS),
    customerId: param.id(),
    handover: param.flag(),
    unhelpful: param.flag(),
    locale: param.oneOf(LOCALES),
  });
  const list = useChatConversations({
    // One account is asked for by its id: "customers or visitors" says nothing more.
    customer: state.customerId ? undefined : state.customer,
    customerId: state.customerId,
    handover: state.handover === true ? true : undefined,
    unhelpful: state.unhelpful === true ? true : undefined,
    locale: state.locale,
  });
  const retentionDays = useChatbot().data?.settings.retentionDays;

  const rows = list.data?.pages.flatMap((page) => page.items);
  const filtered = Boolean(
    state.customer ||
    state.customerId ||
    state.handover ||
    state.unhelpful ||
    state.locale,
  );
  const clear = () =>
    setState({
      customer: undefined,
      customerId: undefined,
      handover: undefined,
      unhelpful: undefined,
      locale: undefined,
    });
  const one = state.customerId
    ? rows?.find((row) => row.customer?.id === state.customerId)?.customer
    : undefined;

  return (
    <div className="flex flex-col gap-3">
      <FilterBar
        active={filtered}
        onClear={clear}
        clearLabel="Clear the filters"
      >
        {state.customerId ? (
          <div className={chipClass(true)}>
            <span className="flex h-full min-w-0 items-center gap-1.5 pr-1 pl-2.5">
              <span className="font-medium opacity-80">Customer</span>
              <span className="truncate">
                {one?.name ?? one?.email ?? "one account"}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setState({ customerId: undefined })}
              aria-label="Show the conversations of everyone"
              className={chipRemoveClass}
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ) : (
          <FilterSelect
            label="Who"
            value={state.customer}
            options={CUSTOMER_OPTIONS}
            onChange={(customer) => setState({ customer })}
          />
        )}
        <FilterToggle
          label="Handed over"
          pressed={state.handover === true}
          onChange={(on) => setState({ handover: on ? true : undefined })}
        />
        <FilterToggle
          label="Not helpful"
          pressed={state.unhelpful === true}
          onChange={(on) => setState({ unhelpful: on ? true : undefined })}
        />
        <FilterSelect
          label="Language"
          value={state.locale}
          options={LANGUAGE_OPTIONS}
          onChange={(locale) => setState({ locale })}
        />
        <Button
          icon={<RefreshCw />}
          loading={list.isRefetching && !list.isFetchingNextPage}
          onClick={() => void list.refetch()}
          className="ml-auto"
        >
          Refresh
        </Button>
      </FilterBar>

      <DataTable
        caption="Conversations with the assistant, the newest first"
        columns={columns}
        data={rows}
        getRowId={(conversation) => conversation.id}
        rowHref={(conversation) => routes.chatConversation(conversation.id)}
        refreshing={list.isPlaceholderData}
        error={list.error}
        onRetry={() => void list.refetch()}
        card={(conversation) => (
          <ConversationCard conversation={conversation} />
        )}
        empty={
          <EmptyState
            icon={<MessagesSquare />}
            title={filtered ? "No conversation matches" : "No conversation yet"}
            action={
              filtered ? (
                <Button onClick={clear}>Clear the filters</Button>
              ) : null
            }
          >
            {filtered
              ? "Change the filters or clear them."
              : "A conversation appears here with the first question a customer asks the assistant in the shop. Test questions from the panel are not stored."}
          </EmptyState>
        }
        footer={
          <>
            {list.isFetchNextPageError ? (
              <Alert
                tone="danger"
                title="More conversations could not be loaded"
                actions={
                  <Button onClick={() => void list.fetchNextPage()}>
                    Try again
                  </Button>
                }
              >
                {errorMessage(list.error)}
              </Alert>
            ) : null}
            <LoadMore
              shown={rows?.length ?? 0}
              noun="conversation"
              hasMore={Boolean(list.hasNextPage)}
              loading={list.isFetchingNextPage}
              onLoadMore={() => void list.fetchNextPage()}
            />
          </>
        }
      />

      {retentionDays !== undefined ? (
        <p className="text-13 text-ink-muted">
          Conversations are deleted {plural(retentionDays, "day")} after their
          last message.
        </p>
      ) : null}
    </div>
  );
}
