"use client";

import { MailX } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { RequirePermission } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState, Skeleton } from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import { useCan } from "@/lib/auth/auth-provider";
import { pageFailed } from "@/lib/query/page-state";
import { routes } from "@/lib/routes";
import { Composer } from "./composer";
import { useEmail, useEmailSettings } from "./queries";
import { SentEmail } from "./sent-email";

const back = { href: routes.emails, label: "Emails" };

/**
 * One email of the composer (44): a draft opens in the composer, a sent
 * one as the history with its messages. The moment a draft is sent, the
 * page turns from the one into the other.
 */
export function EmailView() {
  const { id } = useParams<{ id: string }>();
  const manage = useCan()("notifications.manage");
  const email = useEmail(id);
  const settings = useEmailSettings();

  if (pageFailed(email)) {
    return (
      <RequirePermission permission="notifications.read">
        <PageHeader title="Email" back={back} />
        <PageBody>
          {hasErrorCode(email.error, "EMAIL_NOT_FOUND", "VALIDATION_FAILED") ? (
            <div className="glass-inset rounded-lg">
              <EmptyState
                icon={<MailX />}
                title="This email does not exist"
                action={
                  <Button asChild>
                    <Link href={routes.emails}>Back to the emails</Link>
                  </Button>
                }
              >
                A draft that was discarded is gone for good. The link may also
                be old or mistyped.
              </EmptyState>
            </div>
          ) : (
            <Alert
              tone="danger"
              title="The email could not be loaded"
              actions={
                <Button onClick={() => void email.refetch()}>Try again</Button>
              }
            >
              {errorMessage(email.error)}
            </Alert>
          )}
        </PageBody>
      </RequirePermission>
    );
  }

  const data = email.data;
  if (!data) {
    return (
      <RequirePermission permission="notifications.read">
        <PageHeader title={<Skeleton className="h-9 w-64" />} back={back} />
        <PageBody className="gap-4">
          <div
            role="status"
            aria-label="Loading the email"
            className="flex flex-col gap-4"
          >
            <Skeleton className="h-72 rounded-lg" />
            <Skeleton className="h-56 rounded-lg" />
          </div>
        </PageBody>
      </RequirePermission>
    );
  }

  return (
    <RequirePermission permission="notifications.read">
      {data.status === "draft" ? (
        <Composer
          key={data.id}
          email={data}
          settings={settings.data}
          manage={manage}
        />
      ) : (
        <SentEmail email={data} settings={settings.data} />
      )}
    </RequirePermission>
  );
}
