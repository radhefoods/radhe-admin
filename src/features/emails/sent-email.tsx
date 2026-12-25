"use client";

import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { DataTable, type Column } from "@/components/data/data-table";
import { ActionButton } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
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
import { useRetryNotification } from "@/features/notifications/queries";
import { errorMessage } from "@/lib/api/error-text";
import { isSessionError } from "@/lib/api/errors";
import type {
  ComposedEmail,
  EmailComposerSettings,
  EmailMessage,
  EmailRecipient,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { AttachmentList } from "./attachments";
import { EmailPreviewFrame } from "./email-preview";
import {
  CATEGORY_LABEL,
  MESSAGE_STATUS_MEANING,
  NO_DELIVERY_REPORTS,
  RETRYABLE,
  subjectOf,
} from "./labels";
import { useEmailPreview } from "./queries";

/** The recipients of one line, each with a link to the profile where there is one. */
function RecipientList({ recipients }: { recipients: EmailRecipient[] }) {
  const profiles = useCan()("customers.read");
  if (recipients.length === 0)
    return <span className="text-ink-subtle">—</span>;
  return (
    <ul className="flex flex-col gap-0.5">
      {recipients.map((recipient) => {
        const name = recipient.customer?.name?.trim();
        return (
          <li key={recipient.email} className="[overflow-wrap:anywhere]">
            {recipient.customer && profiles ? (
              <Link
                href={routes.customer(recipient.customer.id)}
                className="font-medium text-link hover:underline"
              >
                {name || recipient.email}
              </Link>
            ) : name ? (
              <span className="font-medium">{name}</span>
            ) : null}
            {name || !(recipient.customer && profiles) ? (
              <span className={name ? "text-ink-muted" : undefined}>
                {name ? " · " : ""}
                {recipient.email}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** "Send again" for a message that failed (`POST /notifications/{id}/retry`). */
function RetryButton({ message }: { message: EmailMessage }) {
  const retry = useRetryNotification(message.id);
  if (!RETRYABLE.includes(message.status)) return null;
  return (
    <ActionButton
      permission="notifications.manage"
      size="sm"
      icon={<RotateCcw />}
      loading={retry.isPending}
      onClick={() =>
        retry.mutate(undefined, {
          onSuccess: () =>
            notify.success(
              "The message is queued again",
              `To ${message.to}. It goes out within a minute.`,
            ),
          onError: (error) => {
            if (!isSessionError(error)) {
              notify.error(error, "The message could not be sent again");
            }
          },
        })
      }
    >
      Send again
    </ActionButton>
  );
}

const messageColumns: Column<EmailMessage>[] = [
  {
    id: "to",
    header: "To",
    cell: ({ row }) => {
      const message = row.original;
      const copies = [
        message.cc.length > 0 ? `CC: ${message.cc.join(", ")}` : "",
        message.bcc.length > 0 ? `BCC: ${message.bcc.join(", ")}` : "",
      ].filter(Boolean);
      return (
        <span className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
          <Link
            href={routes.notification(message.id)}
            className="font-medium text-link hover:underline"
            aria-label={`Open the message to ${message.to} in the notifications log`}
          >
            {message.to}
          </Link>
          {copies.map((line) => (
            <span key={line} className="text-xs text-ink-subtle">
              {line}
            </span>
          ))}
        </span>
      );
    },
    meta: { skeleton: "w-44", className: "max-w-72 whitespace-normal" },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => (
      <span title={MESSAGE_STATUS_MEANING[row.original.status]}>
        <StatusBadge kind="emailMessage" value={row.original.status} />
      </span>
    ),
    meta: { skeleton: "w-20" },
  },
  {
    id: "attempts",
    header: "Attempts",
    cell: ({ row }) => row.original.attempts,
    meta: { align: "right", from: "md", skeleton: "w-6" },
  },
  {
    id: "sentAt",
    header: "Sent",
    cell: ({ row }) => <DateTime value={row.original.sentAt} short />,
    meta: { from: "md", skeleton: "w-24" },
  },
  {
    id: "report",
    header: "Report of the provider",
    cell: ({ row }) => {
      const { delivery, error } = row.original;
      if (!delivery && !error) {
        return <span className="text-ink-subtle">—</span>;
      }
      return (
        <span className="flex min-w-0 flex-col gap-0.5 text-13 [overflow-wrap:anywhere]">
          {delivery ? (
            <span className="text-ink-muted">
              <DateTime value={delivery.at} short />
              {delivery.detail ? (
                <span className="font-mono text-xs text-ink">
                  {" "}
                  {delivery.detail}
                </span>
              ) : null}
            </span>
          ) : null}
          {error ? <span className="text-danger-fg">{error}</span> : null}
        </span>
      );
    },
    meta: { skeleton: "w-48", className: "max-w-80 whitespace-normal" },
  },
  {
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row }) => <RetryButton message={row.original} />,
    meta: { align: "right", skeleton: "w-20" },
  },
];

function Text({ email }: { email: ComposedEmail }) {
  const preview = useEmailPreview(email.id);
  return (
    <Card>
      <CardHeader
        title="Text"
        description="The email as it left: with the look of the shop, the signature and the foot."
      />
      <CardBody>
        {preview.data ? (
          <EmailPreviewFrame
            preview={preview.data}
            locale={email.locale}
            title="The email as it was sent"
          />
        ) : preview.isError ? (
          <Alert
            tone="danger"
            title="The text could not be loaded"
            actions={
              <Button onClick={() => void preview.refetch()}>Try again</Button>
            }
          >
            {errorMessage(preview.error)}
          </Alert>
        ) : (
          <div role="status" aria-label="Loading the text">
            <Skeleton className="h-96 rounded-md" />
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/**
 * An email that was sent (44): fixed, with what became of every message.
 * The text is the preview of the API; a failed message can be sent again.
 */
export function SentEmail({
  email,
  settings,
}: {
  email: ComposedEmail;
  settings: EmailComposerSettings | undefined;
}) {
  const { delivery } = email;
  return (
    <>
      <PageHeader
        title={subjectOf(email)}
        back={{ href: routes.emails, label: "Emails" }}
        badges={
          delivery ? (
            <StatusBadge kind="emailMessage" value={delivery.status} />
          ) : null
        }
        description={
          <>
            Sent <DateTime value={email.sentAt} />
            {email.sentBy ? ` by ${email.sentBy.name}` : ""}. A sent email
            cannot be changed, sent again as a whole or deleted.
          </>
        }
      />
      <PageBody className="gap-4">
        {settings?.deliveryReports === false ? (
          <Alert tone="info">{NO_DELIVERY_REPORTS}</Alert>
        ) : null}

        <Card>
          <CardHeader title="Details" />
          <CardBody>
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
              <Fact label="From">
                {email.from ? (
                  <span className="[overflow-wrap:anywhere]">
                    <span className="font-medium">{email.from.name}</span>
                    <span className="text-ink-muted">
                      {" "}
                      · {email.from.address}
                    </span>
                    {email.from.replyTo ? (
                      <span className="block text-13 text-ink-muted">
                        Answers go to {email.from.replyTo}
                      </span>
                    ) : null}
                  </span>
                ) : (
                  "—"
                )}
              </Fact>
              <Fact label="Category">{CATEGORY_LABEL[email.category]}</Fact>
              <Fact label="Language">{LOCALE_LABEL[email.locale]}</Fact>
              <Fact label={`To (${email.to.length})`}>
                <RecipientList recipients={email.to} />
              </Fact>
              {email.cc.length > 0 ? (
                <Fact label="CC">
                  <RecipientList recipients={email.cc} />
                </Fact>
              ) : null}
              {email.bcc.length > 0 ? (
                <Fact label="BCC">
                  <RecipientList recipients={email.bcc} />
                </Fact>
              ) : null}
              <Fact label="How it was sent">
                {email.individual
                  ? "Separately to each recipient"
                  : "One email to all recipients"}
              </Fact>
            </dl>
          </CardBody>
        </Card>

        <Text email={email} />

        {email.attachments.length > 0 ? (
          <Card>
            <CardHeader
              title="Files"
              description={`${plural(email.attachments.length, "file")} went with the email.`}
            />
            <CardBody>
              <AttachmentList
                emailId={email.id}
                attachments={email.attachments}
              />
            </CardBody>
          </Card>
        ) : null}

        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-ink">
            Messages
            <span className="ml-2 text-13 font-normal text-ink-muted">
              {email.individual
                ? "One per recipient."
                : "One email went to all recipients: it has one status for all of them."}
            </span>
          </h2>
          <DataTable
            caption={`The messages of the email “${subjectOf(email)}”`}
            columns={messageColumns}
            data={email.messages}
            getRowId={(message) => message.id}
            empty={
              <EmptyState title="No message left">
                The email has no message in the notifications log.
              </EmptyState>
            }
          />
        </section>
      </PageBody>
    </>
  );
}
