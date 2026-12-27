"use client";

import { Play } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { Alert, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { FigureTile } from "@/features/analytics/kpi";
import { errorMessage } from "@/lib/api/error-text";
import type {
  StockAlertRun,
  StockAlertRunSkipped,
  StockAlertSummary,
} from "@/lib/api/types";
import { formatTime } from "@/lib/format/dates";
import { plural } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes, withQuery } from "@/lib/routes";
import { DemandTab } from "./demand-tab";
import { useRunStockAlerts, useStockAlertSummary } from "./queries";
import { RequestsTab } from "./requests-tab";
import { RUN_FIGURES, RUN_SKIPPED, runSkipped, runText } from "./rules";
import { RulesTab } from "./rules-tab";

const TABS = ["demand", "requests", "rules"] as const;
type Tab = (typeof TABS)[number];

const LABELS: Record<Tab, string> = {
  demand: "Demand",
  requests: "Requests",
  rules: "Rules",
};

const count = (value: number) => value.toLocaleString("en");

/** The failed back-in-stock emails, in the log of messages. */
const failedEmails = withQuery(routes.notifications, {
  type: "back_in_stock",
  status: "failed",
});

/** Every back-in-stock email: what is kept of the requests that were answered. */
const toldEmails = withQuery(routes.notifications, { type: "back_in_stock" });

/**
 * Customers waiting, customers told, emails failed (`GET
 * /stock-alerts/summary`). A request is deleted when its email was sent,
 * so how many customers were told is `emails.sent`, never a count of
 * requests.
 */
function SummaryTiles({ summary }: { summary: StockAlertSummary | undefined }) {
  if (!summary) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((tile) => (
          <Skeleton key={tile} className="h-[5.25rem] rounded-xl" />
        ))}
      </div>
    );
  }
  const { alerts, emails } = summary;
  const onTheirWay = emails.queued + emails.sending;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <FigureTile
        label="Customers waiting"
        value={count(summary.waiting)}
        detail={
          alerts.unconfirmed > 0
            ? `${plural(alerts.unconfirmed, "visitor")} still to confirm`
            : "Across every pack size"
        }
      />
      <FigureTile
        label="Customers told"
        value={count(emails.sent)}
        detail={
          <>
            {onTheirWay > 0
              ? `${count(onTheirWay)} more on their way. `
              : "Emails sent; their requests are deleted. "}
            <Link
              href={toldEmails}
              className="font-medium text-link hover:underline"
            >
              Show the emails
            </Link>
          </>
        }
      />
      <FigureTile
        label="Emails failed"
        value={count(emails.failed)}
        tone={emails.failed > 0 ? "danger" : undefined}
        detail={
          emails.failed > 0 ? (
            <Link
              href={failedEmails}
              className="font-medium text-link hover:underline"
            >
              Show them, to send again
            </Link>
          ) : (
            "None waits for a retry"
          )
        }
      />
    </div>
  );
}

/**
 * The run that was started by hand: its numbers, or, when it looked at
 * no pack size, why (`run.skipped`). A run that looked at nothing still
 * deletes what is too old.
 */
function LastRun({
  run,
  at,
  skipped,
}: {
  run: StockAlertRun;
  at: Date;
  /** Why the run looked at nothing, if it did. */
  skipped: StockAlertRunSkipped | null;
}) {
  if (skipped) {
    return (
      <section
        role="status"
        aria-label="The last check"
        className="glass-card flex flex-col gap-1.5 rounded-xl px-4 py-3 sm:px-5"
      >
        <p className="text-13 font-medium text-ink">
          Nothing was checked at {formatTime(at)}
        </p>
        <p className="text-sm text-ink-muted">{RUN_SKIPPED[skipped]}</p>
        {run.expired > 0 ? (
          <p className="text-13 text-ink-muted">
            {plural(run.expired, "request")} that waited longer than the rules
            allow {run.expired === 1 ? "was" : "were"} deleted.
          </p>
        ) : null}
        {(run.purged ?? 0) > 0 ? (
          <p className="text-13 text-ink-muted">
            {plural(run.purged ?? 0, "old finished request")}{" "}
            {run.purged === 1 ? "was" : "were"} deleted.
          </p>
        ) : null}
      </section>
    );
  }
  return (
    <section
      role="status"
      aria-label="The last check"
      className="glass-card flex flex-col gap-3 rounded-xl px-4 py-3 sm:px-5"
    >
      <p className="text-13 font-medium text-ink">
        Checked at {formatTime(at)}
      </p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
        {RUN_FIGURES.map((figure) => (
          <div key={figure.key} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs font-medium text-ink-subtle">
              {figure.label}
            </dt>
            <dd
              className="font-display text-xl leading-none text-ink tabular"
              title={figure.meaning}
            >
              {/* An answer without `purged` (an older API) deleted none. */}
              {count(run[figure.key] ?? 0)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-13 text-ink-muted">
        The shop also checks by itself: a few seconds after stock comes in, and
        the whole catalogue every five minutes.
      </p>
    </section>
  );
}

/**
 * Back-in-stock emails (35): who waits for which pack size, the requests
 * one by one, and the rules. One page, three tabs in the address. Reading
 * needs `notifications.read`, every action `notifications.manage`. The
 * feature is off until an admin switches it on; the page works either way.
 */
export function BackInStockView() {
  const [state, setState] = useUrlState({
    tab: param.oneOfOr(TABS, "demand"),
  });
  const summary = useStockAlertSummary();
  const run = useRunStockAlerts();
  const [lastRun, setLastRun] = useState<{
    run: StockAlertRun;
    at: Date;
  } | null>(null);

  return (
    <RequirePermission permission="notifications.read">
      <PageHeader
        title="Back in stock"
        description="A customer who finds a pack size sold out asks to be told when it can be ordered again, and gets one email when it can. Here is who waits for what, which is also what customers want that the shop does not have."
        actions={
          <ActionButton
            permission="notifications.manage"
            icon={<Play />}
            loading={run.isPending}
            onClick={() =>
              run.mutate(undefined, {
                onSuccess: (result) => {
                  setLastRun({ run: result, at: new Date() });
                  // The run looked at no pack size and says why (35).
                  if (result.skipped) {
                    notify.info(
                      "Nothing was checked",
                      RUN_SKIPPED[result.skipped],
                    );
                    return;
                  }
                  notify.success(
                    result.queued > 0
                      ? `${plural(result.queued, "email")} queued`
                      : "Checked: nobody to tell right now",
                    runText(result),
                  );
                },
              })
            }
          >
            Check now
          </ActionButton>
        }
      />
      <PageBody className="gap-4">
        {summary.isError && !summary.data ? (
          <Alert
            tone="danger"
            title="The counts could not be loaded"
            actions={
              <Button onClick={() => void summary.refetch()}>Try again</Button>
            }
          >
            {errorMessage(summary.error)}
          </Alert>
        ) : (
          <>
            {summary.data?.enabled === false ? (
              <Alert
                tone="warning"
                title="Switched off: customers cannot ask"
                actions={
                  state.tab === "rules" ? null : (
                    <Button onClick={() => setState({ tab: "rules" })}>
                      Open the rules
                    </Button>
                  )
                }
              >
                Nothing is sent either. Requests that wait are kept and go on
                when it is switched on again. You can set the rules first and
                switch it on when they are right.
              </Alert>
            ) : null}
            {/* The emails wait for a person: said without pressing anything. */}
            {summary.data?.enabled === true &&
            summary.data.automatic === false ? (
              <Alert
                tone="warning"
                title="Automatic sending is off"
                actions={
                  state.tab === "rules" ? null : (
                    <Button onClick={() => setState({ tab: "rules" })}>
                      Open the rules
                    </Button>
                  )
                }
              >
                Customers are told only when you press “Notify now”.
              </Alert>
            ) : null}
            <SummaryTiles summary={summary.data} />
          </>
        )}

        {lastRun ? (
          <LastRun
            run={lastRun.run}
            at={lastRun.at}
            skipped={runSkipped(lastRun.run, summary.data)}
          />
        ) : null}

        <Tabs
          value={state.tab}
          onValueChange={(value) => setState({ tab: value as Tab })}
        >
          <TabsList aria-label="Back in stock" className="mb-4">
            {TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {LABELS[tab]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="demand">
            <DemandTab />
          </TabsContent>
          <TabsContent value="requests">
            <RequestsTab />
          </TabsContent>
          <TabsContent value="rules">
            <RulesTab />
          </TabsContent>
        </Tabs>
      </PageBody>
    </RequirePermission>
  );
}
