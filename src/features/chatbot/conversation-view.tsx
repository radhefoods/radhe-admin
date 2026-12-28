"use client";

import { MessagesSquare, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { CustomerName } from "@/components/domain/customer";
import { RequirePermission } from "@/components/domain/permission";
import { DateTime } from "@/components/domain/values";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Fact,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import type {
  ChatAssistantMessage,
  ChatConversationDetail,
  ChatMessageProduct,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { formatDateTime } from "@/lib/format/dates";
import { personEmail } from "@/lib/format/names";
import { pageFailed } from "@/lib/query/page-state";
import { routes } from "@/lib/routes";
import { chatLanguage, fallbackText, formatMs, formatUsd } from "./chatbot";
import { ConversationMarks } from "./conversations-tab";
import { useChatConversation, useDeleteChatConversation } from "./queries";
import { Bubble, SmallPrint, toolNames } from "./transcript";

const back = { href: routes.chatConversations, label: "Conversations" };

/** A product an answer showed: its name, as a link to the product for a role that reads the catalogue. */
function ProductLink({ product }: { product: ChatMessageProduct }) {
  const reads = useCan()("catalog.read");
  return (
    <li className="rounded-lg border border-line bg-surface px-3 py-1.5 text-13 shadow-card">
      {reads ? (
        <Link
          href={routes.product(product.productId)}
          className="font-medium text-link hover:underline"
        >
          {product.displayName}
        </Link>
      ) : (
        <span className="font-medium text-ink">{product.displayName}</span>
      )}
    </li>
  );
}

/** How the customer rated an answer; `null` is "not rated", never "not helpful". */
function ratingText(helpful: boolean | null): string {
  return helpful === true
    ? "Helpful"
    : helpful === false
      ? "Not helpful"
      : "Not rated";
}

function AssistantMessage({ message }: { message: ChatAssistantMessage }) {
  const reason = fallbackText(message.reason);
  return (
    <Bubble
      role="assistant"
      who="Assistant"
      when={<DateTime value={message.at} short />}
      below={
        <>
          {message.kind !== "answer" || message.handover ? (
            <span className="flex flex-wrap items-center gap-1.5">
              {message.kind !== "answer" ? (
                <Badge tone="attention">
                  {message.kind === "fallback" ? "Fallback" : message.kind}
                  {reason ? `: ${reason}` : ""}
                </Badge>
              ) : null}
              {message.handover ? (
                <Badge tone="attention">Pointed to customer support</Badge>
              ) : null}
            </span>
          ) : null}
          {message.products.length > 0 ? (
            <ul
              aria-label="Products of the answer"
              className="flex flex-wrap gap-2"
            >
              {message.products.map((product) => (
                <ProductLink key={product.variantId} product={product} />
              ))}
            </ul>
          ) : null}
          <SmallPrint
            label="What the answer took"
            rows={[
              { label: "Tools", value: toolNames(message.tools) },
              {
                label: "Tokens read",
                value: message.inputTokens.toLocaleString("en"),
              },
              {
                label: "Tokens written",
                value: message.outputTokens.toLocaleString("en"),
              },
              { label: "Cost", value: formatUsd(message.costUsd) },
              { label: "Time", value: formatMs(message.latencyMs) },
              {
                label: "Kind",
                value: message.kind === "answer" ? "Answer" : message.kind,
              },
              ...(reason ? [{ label: "Reason", value: reason }] : []),
              { label: "Rating", value: ratingText(message.helpful) },
            ]}
          />
        </>
      }
    >
      {message.text}
    </Bubble>
  );
}

function Transcript({
  conversation,
}: {
  conversation: ChatConversationDetail;
}) {
  return (
    <Card>
      <CardHeader
        title="Transcript"
        description="What the customer wrote and what the assistant answered, in the order it was said."
      />
      <CardBody>
        {conversation.messages.length === 0 ? (
          <p className="text-13 text-ink-muted">
            This conversation holds no message.
          </p>
        ) : (
          <ol
            aria-label="Messages of the conversation"
            lang={conversation.locale}
            className="flex flex-col gap-4"
          >
            {conversation.messages.map((message) =>
              message.role === "assistant" ? (
                <AssistantMessage key={message.id} message={message} />
              ) : (
                <Bubble
                  key={message.id}
                  role="customer"
                  who={conversation.customer ? "Customer" : "Visitor"}
                  when={<DateTime value={message.at} short />}
                >
                  {message.text}
                </Bubble>
              ),
            )}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}

function Facts({ conversation }: { conversation: ChatConversationDetail }) {
  const email = personEmail(conversation.customer);
  return (
    <Card>
      <CardHeader title="About this conversation" />
      <CardBody>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-1">
          <Fact label="Customer">
            {conversation.customer ? (
              <span className="flex min-w-0 flex-col">
                <CustomerName customer={conversation.customer} />
                {email ? (
                  <span className="truncate text-13 text-ink-subtle">
                    {email}
                  </span>
                ) : null}
              </span>
            ) : (
              "Visitor"
            )}
          </Fact>
          <Fact label="Language">{chatLanguage(conversation.locale)}</Fact>
          <Fact label="Started">
            <DateTime value={conversation.startedAt} />
          </Fact>
          <Fact label="Last message">
            <DateTime value={conversation.lastMessageAt} />
          </Fact>
          <Fact label="Messages of the customer">
            <span className="tabular">
              {conversation.messageCount.toLocaleString("en")}
            </span>
          </Fact>
          <Fact label="Calls of the model">
            <span className="tabular">
              {conversation.usage.requests.toLocaleString("en")}
            </span>
          </Fact>
          <Fact label="Tokens read">
            <span className="tabular">
              {conversation.usage.inputTokens.toLocaleString("en")}
            </span>
          </Fact>
          <Fact label="Tokens written">
            <span className="tabular">
              {conversation.usage.outputTokens.toLocaleString("en")}
            </span>
          </Fact>
          <Fact label="Cost">
            <span className="tabular">{formatUsd(conversation.costUsd)}</span>
          </Fact>
        </dl>
      </CardBody>
    </Card>
  );
}

/**
 * One conversation (`GET /chatbot/conversations/{id}`): the transcript
 * with what each answer took, and the facts beside it. The one action is
 * "Delete" (`chatbot.manage`), behind a confirmation; nothing else of a
 * conversation can be changed.
 */
export function ConversationView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const query = useChatConversation(id);
  const remove = useDeleteChatConversation();
  const manage = useCan()("chatbot.manage");
  const [asking, setAsking] = useState(false);
  const data = query.data;

  if (pageFailed(query)) {
    const notice = describeError(query.error);
    return (
      <RequirePermission permission="chatbot.read">
        <PageHeader title="Conversation" back={back} />
        <div className={gutter}>
          {hasErrorCode(query.error, "CHAT_CONVERSATION_NOT_FOUND") ? (
            <EmptyState
              icon={<MessagesSquare />}
              title="This conversation does not exist any more"
            >
              It was deleted, or its time was up. The list has every
              conversation that is kept.
            </EmptyState>
          ) : (
            <Alert
              tone="danger"
              title="The conversation could not be loaded"
              actions={
                <Button onClick={() => void query.refetch()}>Try again</Button>
              }
            >
              {notice.message}
              {notice.requestId ? (
                <span className="mt-1 block font-mono text-2xs break-all">
                  {notice.technical} · Request {notice.requestId}
                </span>
              ) : null}
            </Alert>
          )}
        </div>
      </RequirePermission>
    );
  }

  return (
    <RequirePermission permission="chatbot.read">
      <PageHeader
        title={
          data
            ? `Conversation of ${formatDateTime(data.startedAt)}`
            : "Conversation"
        }
        badges={data ? <ConversationMarks conversation={data} /> : null}
        back={back}
        actions={
          <>
            <Button
              icon={<RefreshCw />}
              loading={query.isRefetching}
              onClick={() => void query.refetch()}
            >
              Refresh
            </Button>
            {manage && data ? (
              <Button
                variant="danger-outline"
                icon={<Trash2 />}
                onClick={() => setAsking(true)}
              >
                Delete
              </Button>
            ) : null}
          </>
        }
      />
      <PageBody className="gap-4">
        {!data ? (
          <div
            className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]"
            aria-busy="true"
          >
            <span className="sr-only" role="status">
              Loading the conversation
            </span>
            <Skeleton className="h-96 rounded-xl" />
            <Skeleton className="h-72 rounded-xl" />
          </div>
        ) : (
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <Transcript conversation={data} />
            <Facts conversation={data} />
          </div>
        )}
      </PageBody>

      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Delete this conversation?"
        description="The conversation and every message of it are deleted for good. The figures stay: they name nobody."
        confirmLabel="Delete the conversation"
        tone="danger"
        onConfirm={async () => {
          await remove.mutateAsync(id);
          notify.success("Conversation deleted");
          router.push(routes.chatConversations);
        }}
      />
    </RequirePermission>
  );
}
