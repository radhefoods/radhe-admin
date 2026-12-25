"use client";

import { Mail, MailPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ActionButton } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import { Button } from "@/components/ui/button";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/error-text";
import { isSessionError } from "@/lib/api/errors";
import type { Customer } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { isDeletedAccount, personName } from "@/lib/format/names";
import { routes, withQuery } from "@/lib/routes";
import { subjectOf } from "./labels";
import { CUSTOMER_EMAILS, useCreateEmail, useCustomerEmails } from "./queries";

/**
 * The card "Emails" of a customer profile (44): the newest emails an
 * admin wrote to this customer, in To, CC or BCC, and "Write email", which
 * starts a draft to the customer and opens it. A closed account has no
 * address to write to; what was sent before stays.
 */
export function CustomerEmails({ customer }: { customer: Customer }) {
  const router = useRouter();
  const can = useCan();
  const read = can("notifications.read");
  const emails = useCustomerEmails(customer.id, read);
  const create = useCreateEmail();
  const closed = isDeletedAccount(customer);
  const name = personName(customer);

  if (!read && !can("notifications.manage")) return null;

  async function write(): Promise<void> {
    try {
      const email = await create.mutateAsync({
        to: [{ customerId: customer.id }],
      });
      router.push(routes.email(email.id));
    } catch (error) {
      if (!isSessionError(error)) {
        notify.error(error, "The draft could not be started");
      }
    }
  }

  const rows = emails.data?.items;
  return (
    <Card>
      <CardHeader
        title="Emails"
        description="Written to this customer by the team. The automatic emails of the shop are under Messages."
        actions={
          closed ? null : (
            <ActionButton
              permission="notifications.manage"
              size="sm"
              icon={<MailPlus />}
              loading={create.isPending}
              onClick={() => void write()}
            >
              Write email
            </ActionButton>
          )
        }
      />
      {read ? (
        <CardBody className="flex flex-col gap-3">
          {emails.isError ? (
            <Alert
              tone="danger"
              title="The emails could not be loaded"
              actions={
                <Button onClick={() => void emails.refetch()}>Try again</Button>
              }
            >
              {errorMessage(emails.error)}
            </Alert>
          ) : !rows ? (
            <div role="status" aria-label="Loading the emails">
              <Skeleton className="h-16 rounded-md" />
            </div>
          ) : rows.length === 0 ? (
            <p className="flex items-center gap-2 text-13 text-ink-muted">
              <Mail aria-hidden="true" className="size-4 text-ink-subtle" />
              No email was written to {closed ? "this customer" : name} yet.
            </p>
          ) : (
            <ul
              aria-label={`Emails to ${name}`}
              className="glass-inset divide-y divide-line overflow-hidden rounded-lg"
            >
              {rows.map((email) => (
                <li
                  key={email.id}
                  className="flex min-w-0 items-center justify-between gap-3 px-3 py-2"
                >
                  <span className="flex min-w-0 flex-col">
                    <Link
                      href={routes.email(email.id)}
                      className="truncate text-13 font-semibold text-link hover:underline"
                    >
                      {subjectOf(email)}
                    </Link>
                    <span className="text-xs text-ink-subtle">
                      <DateTime value={email.sentAt} short />
                      {email.sentBy ? ` · ${email.sentBy.name}` : ""}
                    </span>
                  </span>
                  {email.delivery ? (
                    <StatusBadge
                      kind="emailMessage"
                      value={email.delivery.status}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {emails.data?.nextCursor && customer.email ? (
            <Link
              href={withQuery(routes.emails, {
                tab: "sent",
                q: customer.email,
              })}
              className="text-13 font-medium text-link hover:underline"
            >
              The newest {CUSTOMER_EMAILS} are shown. All emails to this address
            </Link>
          ) : null}
        </CardBody>
      ) : null}
    </Card>
  );
}
