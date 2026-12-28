"use client";

import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { BarChart, LineChart, type Series } from "@/components/data/charts";
import { Button } from "@/components/ui/button";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import {
  Change,
  FigureTile,
  KpiTile,
  formatCount,
  formatPercent,
} from "@/features/analytics/kpi";
import {
  RANGE_PARAMS,
  customProblem,
  periodLabel,
  queryOf,
  rangeText,
} from "@/features/analytics/range";
import { RangePicker } from "@/features/analytics/range-picker";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import type { ChatbotAnalytics, ChatbotSpend } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";
import { useUrlState } from "@/lib/hooks/use-url-state";
import { chatLanguage, formatUsd } from "./chatbot";
import { useChatbotAnalytics } from "./queries";

/** What stands for a figure the API cannot give (`null`): never a zero. */
const NONE = "—";

function Tiles({ data }: { data: ChatbotAnalytics }) {
  const { feedback, usage } = data;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <KpiTile
        label="Conversations"
        kpi={data.conversations}
        compact
        detail={
          data.messagesPerConversation === null
            ? undefined
            : `${data.messagesPerConversation.toLocaleString("en")} messages per conversation`
        }
      />
      <KpiTile label="Messages" kpi={data.messages} compact />
      <FigureTile
        label="Handover rate"
        value={
          data.handoverRate === null ? NONE : formatPercent(data.handoverRate)
        }
        detail={
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span>{plural(data.handovers.value, "handover")}</span>
            <Change kpi={data.handovers} invert />
            <span>before: {formatCount(data.handovers.previous)}</span>
          </span>
        }
      />
      <FigureTile
        label="Helpful answers"
        value={
          feedback.helpfulRate === null
            ? "No ratings yet"
            : formatPercent(feedback.helpfulRate)
        }
        detail={`${formatCount(feedback.helpful)} helpful, ${formatCount(feedback.unhelpful)} not helpful`}
      />
      <KpiTile
        label="Cost"
        kpi={usage.costUsd}
        format={formatUsd}
        invert
        compact
      />
      <FigureTile
        label="Cost per conversation"
        value={
          usage.costPerConversationUsd === null
            ? NONE
            : formatUsd(usage.costPerConversationUsd)
        }
        detail="Test questions from the panel are in the cost"
      />
    </div>
  );
}

function Charts({ data }: { data: ChatbotAnalytics }) {
  const { granularity } = data.range;
  const labels = data.series.map((point) =>
    periodLabel(point.date, granularity),
  );
  const activity: Series[] = [
    {
      key: "conversations",
      label: "Conversations",
      values: data.series.map((point) => point.conversations),
      variant: "primary",
    },
    {
      key: "messages",
      label: "Messages",
      values: data.series.map((point) => point.messages),
      variant: "secondary",
    },
  ];
  const cost: Series[] = [
    {
      key: "cost",
      label: "Cost",
      values: data.series.map((point) => point.costUsd),
      variant: "secondary",
    },
  ];
  return (
    <Card aria-label="Conversations and messages over time">
      <CardHeader
        title="Over time"
        description={`Conversations and messages per ${granularity}, and under them what the model cost.`}
      />
      <CardBody className="flex flex-col gap-4">
        {data.series.length === 0 ? (
          <p className="text-13 text-ink-muted">Nothing in this period.</p>
        ) : (
          <>
            <LineChart
              caption={`Conversations and messages per ${granularity}`}
              labels={labels}
              series={activity}
              format={formatCount}
            />
            <div className="flex flex-col gap-1.5">
              <h3 className="text-13 font-semibold text-ink-muted">
                Cost in US dollars
              </h3>
              <BarChart
                caption={`Cost of the model per ${granularity}, in US dollars`}
                labels={labels}
                series={cost}
                format={formatUsd}
                height={120}
              />
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}

/** A small table of names and numbers. */
function SmallTable({
  title,
  description,
  caption,
  rows,
  empty,
}: {
  title: string;
  description?: ReactNode;
  caption: string;
  rows: { key: string; label: ReactNode; value: string }[];
  /** Said instead of the table when the API lists nothing. */
  empty?: string;
}) {
  return (
    <Card aria-label={title}>
      <CardHeader title={title} description={description} />
      {rows.length === 0 ? (
        <CardBody>
          <p className="text-13 text-ink-muted">
            {empty ?? "Nothing in this period."}
          </p>
        </CardBody>
      ) : (
        <table className="w-full text-sm">
          <caption className="sr-only">{caption}</caption>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.key}
                className="border-b border-line last:border-b-0"
              >
                <th
                  scope="row"
                  className="px-4 py-2 text-left font-medium text-ink sm:px-5"
                >
                  {row.label}
                </th>
                <td className="px-4 py-2 text-right whitespace-nowrap tabular sm:px-5">
                  {row.value}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function Tables({ data }: { data: ChatbotAnalytics }) {
  const { usage } = data;
  return (
    <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
      <SmallTable
        title="Customers and visitors"
        description="A customer is signed in; a visitor is not."
        caption="Conversations of signed-in customers and of visitors"
        rows={[
          {
            key: "customers",
            label: "Customers",
            value: formatCount(data.customerConversations),
          },
          {
            key: "visitors",
            label: "Visitors",
            value: formatCount(data.guestConversations),
          },
        ]}
      />
      <SmallTable
        title="Answers and fallbacks"
        description="A fallback is an answer given without the model."
        caption="Answers of the model, fallbacks and failures of the model"
        rows={[
          {
            key: "answers",
            label: "Answers",
            value: formatCount(data.answers),
          },
          {
            key: "fallbacks",
            label: "Fallbacks",
            value: formatCount(data.fallbacks),
          },
          {
            key: "failures",
            label: "Failures of the model",
            value: formatCount(data.failures),
          },
        ]}
      />
      <SmallTable
        title="Languages"
        caption="Conversations by language"
        rows={data.languages.map((language) => ({
          key: language.name,
          label: chatLanguage(language.name),
          value: formatCount(language.count),
        }))}
      />
      <SmallTable
        title="Tools"
        description="What the assistant looked up, by how often."
        caption="The tools of the assistant by how often they were used"
        empty="No tool was used in this period."
        rows={data.tools.map((tool) => ({
          key: tool.name,
          label: <code className="text-13">{tool.name}</code>,
          value: formatCount(tool.count),
        }))}
      />
      <SmallTable
        title="Usage"
        description="What the model read and wrote."
        caption="Tokens, calls of the model and test questions"
        rows={[
          {
            key: "input",
            label: "Tokens read",
            value: formatCount(usage.inputTokens),
          },
          {
            key: "output",
            label: "Tokens written",
            value: formatCount(usage.outputTokens),
          },
          {
            key: "requests",
            label: "Calls of the model",
            value: formatCount(usage.requests),
          },
          {
            key: "tests",
            label: "Test questions",
            value: formatCount(usage.tests),
          },
        ]}
      />
    </div>
  );
}

/** How much of a budget is spent, as a bar with both amounts in words. */
function BudgetBar({
  label,
  spent,
  budget,
}: {
  label: string;
  spent: number;
  budget: number;
}) {
  // How long the bar is drawn; the amounts beside it are the API's.
  const share = budget > 0 ? Math.min(1, Math.max(0, spent / budget)) : 0;
  const full = budget > 0 && spent >= budget;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-13">
        <span className="font-medium text-ink">{label}</span>
        <span className="text-ink-muted tabular">
          {formatUsd(spent)} of {formatUsd(budget)}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={`${label}: ${formatUsd(spent)} of ${formatUsd(budget)}`}
        aria-valuemin={0}
        aria-valuemax={budget}
        aria-valuenow={Math.min(spent, budget)}
        aria-valuetext={`${formatUsd(spent)} of ${formatUsd(budget)}`}
        className="h-2 overflow-hidden rounded-full bg-sunken"
      >
        <div
          className={cn(
            "h-full rounded-full",
            full ? "bg-danger-dot" : "bg-accent",
          )}
          style={{ width: `${share * 100}%` }}
        />
      </div>
    </div>
  );
}

export function BudgetCard({ spend }: { spend: ChatbotSpend }) {
  return (
    <Card aria-label="Budget">
      <CardHeader
        title="Budget"
        description="As it stands now, whatever the period above. The amounts are the shop's own count; the bill of AWS is what is owed."
      />
      <CardBody className="flex flex-col gap-4">
        {spend.exhausted ? (
          <Alert tone="warning" title="Budget used up">
            Customers are pointed to customer support until the next day or
            month.
          </Alert>
        ) : null}
        <BudgetBar
          label="Today"
          spent={spend.todayUsd}
          budget={spend.dailyBudgetUsd}
        />
        <BudgetBar
          label="This month"
          spent={spend.monthUsd}
          budget={spend.monthlyBudgetUsd}
        />
      </CardBody>
    </Card>
  );
}

/**
 * The tab "Figures" (`GET /chatbot/analytics`): the period of the
 * dashboard, kept in the address. Every figure is the API's; a figure it
 * cannot give is shown as a dash, never as zero.
 */
export function FiguresTab() {
  const [state, setState] = useUrlState(RANGE_PARAMS);
  const problem = customProblem(state);
  const analytics = useChatbotAnalytics(queryOf(state), problem === null);
  const data = analytics.data;
  const refused =
    analytics.error && hasErrorCode(analytics.error, "ANALYTICS_RANGE_INVALID");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-13 text-ink-muted">
          {data && !problem
            ? rangeText(data.range)
            : "Conversations of the shop in a period. Numbers only: no text and no person."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <RangePicker
            state={state}
            days={data?.range.days ?? null}
            onChange={(changes) =>
              setState(
                // A preset leaves the typed days behind.
                changes.range && changes.range !== "custom"
                  ? { ...changes, from: "", to: "" }
                  : changes,
              )
            }
          />
          <Button
            icon={<RefreshCw />}
            loading={analytics.isRefetching}
            onClick={() => void analytics.refetch()}
          >
            Refresh
          </Button>
        </div>
      </div>

      {problem ? (
        <Alert tone="info" title="Choose the period">
          {problem}
        </Alert>
      ) : refused ? (
        <Alert tone="danger" title="The API refused this period">
          {describeError(analytics.error).message}
        </Alert>
      ) : !data ? (
        analytics.error ? (
          <Alert
            tone="danger"
            title="The figures could not be loaded"
            actions={
              <Button onClick={() => void analytics.refetch()}>
                Try again
              </Button>
            }
          >
            {describeError(analytics.error).message}
          </Alert>
        ) : (
          <div className="flex flex-col gap-3" aria-busy="true">
            <span className="sr-only" role="status">
              Loading the figures
            </span>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((tile) => (
                <Skeleton key={tile} className="h-24 rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-64 rounded-xl" />
          </div>
        )
      ) : (
        <div
          className={cn(
            "flex flex-col gap-4",
            analytics.isPlaceholderData && "opacity-60 transition-opacity",
          )}
          aria-busy={analytics.isPlaceholderData}
        >
          <Tiles data={data} />
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <Charts data={data} />
            <BudgetCard spend={data.spend} />
          </div>
          <Tables data={data} />
        </div>
      )}
    </div>
  );
}
