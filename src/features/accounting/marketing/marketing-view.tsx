"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Megaphone, Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { PageBody, PageHeader, SectionTitle } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { ScrollX } from "@/components/ui/scroll-x";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
} from "@/components/ui/surface";
import { DocumentList } from "@/features/accounting/documents/document-list";
import { UploadDocumentsButton } from "@/features/accounting/documents/upload-dialog";
import {
  AccountingAction,
  AccountingPage,
} from "@/features/accounting/shared/access";
import { Drill } from "@/features/accounting/shared/entries";
import {
  cents,
  count,
  day,
  percent,
  ratio,
} from "@/features/accounting/shared/format";
import { Loaded, Tile, Tiles } from "@/features/accounting/shared/parts";
import {
  CUSTOM_RANGE_HINT,
  Coverage,
  SpanFilter,
  useSpan,
} from "@/features/accounting/shared/span";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_CAMPAIGN_STATUSES,
  type AccountingCampaign,
  type AccountingCampaignQuery,
  type AccountingCampaignStatus,
  type AccountingMarketingOverview,
  type AccountingOption,
  type AccountingSpanQuery,
  type Cents,
  type Id,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { param, useUrlState, type Param } from "@/lib/hooks/use-url-state";
import { statusMeta } from "@/lib/status";
import {
  CampaignDialog,
  CampaignFormDialog,
  DeleteCampaignDialog,
  deleteBlocked,
  runsText,
  useMarketingChannels,
  type CampaignFormTarget,
} from "./campaign-dialogs";
import {
  PerformanceCells,
  PerformanceHeads,
  attributionText,
} from "./performance";

// Marketing (38, section 12; the guide, section 8): what was spent on
// marketing over the dates of the filter, what the campaigns brought in,
// the campaigns themselves and the invoices behind the spending. Every
// figure is the API's answer; the panel adds nothing up and works out no
// ratio.

// The filters of the campaigns and the campaign that is open, in the
// address. Their names keep clear of the date filter (`range`, `from`,
// `to`, `period`) and of the list of documents below (`status`, `channel`,
// `campaignId`), which share the address of this screen.
const ID = /^[0-9A-Za-z_-]{1,64}$/;

/** An id as the API gives it; anything else in the address is left out. */
const idParam: Param<Id | undefined> = {
  parse: (raw) => (raw !== null && ID.test(raw) ? raw : undefined),
  serialize: (value) => value ?? null,
};

const CAMPAIGN_PARAMS = {
  campaignStatus: param.oneOf(ACCOUNTING_CAMPAIGN_STATUSES),
  campaignChannel: idParam,
  campaign: idParam,
};

/** Marketing as the books count it: every entry booked under a marketing category. */
const MARKETING_SPENDING = {
  side: "expense",
  kind: "marketing_expense",
} as const;

const statusLabel = (status: AccountingCampaignStatus) =>
  statusMeta("accountingCampaign", status).label;

const HEAD_ROW =
  "border-b border-line text-left text-xs font-medium text-ink-subtle";
const HEAD = "py-2 pr-3 whitespace-nowrap";
const NAME = "py-2 pr-3 text-left align-top font-normal";
const CELL = "py-2 pr-3 align-top";
const NUMBER = "py-2 pr-3 text-right align-top whitespace-nowrap tabular";

export function MarketingView() {
  return (
    <AccountingPage>
      <Marketing />
    </AccountingPage>
  );
}

function Marketing() {
  const span = useSpan({ periods: true });
  const [state, setState] = useUrlState(CAMPAIGN_PARAMS);
  const [form, setForm] = useState<CampaignFormTarget | null>(null);
  const [deleting, setDeleting] = useState<AccountingCampaign | null>(null);

  // The overview is never asked without a range or a period: without one
  // its spending and the figures of its campaigns would cover different days.
  const overview = useQuery({
    queryKey: queryKeys.accounting.part("marketing-overview", span.query),
    queryFn: ({ signal }) =>
      api.accounting.marketing.overview(span.query ?? {}, signal),
    enabled: span.query !== null,
    placeholderData: keepPreviousData,
  });

  // The campaigns as records, asked without dates: budget and spending
  // over everything, also while a custom range is not complete.
  const filters: AccountingCampaignQuery = {
    ...(state.campaignStatus ? { status: state.campaignStatus } : {}),
    ...(state.campaignChannel ? { channelId: state.campaignChannel } : {}),
  };
  const campaigns = useQuery({
    queryKey: queryKeys.accounting.part("marketing-campaigns", filters),
    queryFn: ({ signal }) =>
      api.accounting.marketing.campaigns(filters, signal),
    placeholderData: keepPreviousData,
  });
  const channels = useMarketingChannels();

  // To name the campaign that already has a discount code or an order.
  const names = useMemo(() => {
    const known = new Map<Id, string>();
    for (const row of overview.data?.byCampaign ?? []) {
      known.set(row.id, row.name);
    }
    for (const row of campaigns.data?.items ?? []) known.set(row.id, row.name);
    return known;
  }, [overview.data, campaigns.data]);

  const openCampaign = (id: Id) => setState({ campaign: id });

  return (
    <>
      <PageHeader
        title="Marketing"
        description="What was spent on marketing, what the campaigns brought in, and the invoices behind it. Spending is booked by choosing the campaign on a document."
        actions={<UploadDocumentsButton section="marketing" />}
      />
      <PageBody>
        <SpanFilter span={span} />
        {span.query === null ? (
          <Alert tone="info">{CUSTOM_RANGE_HINT}</Alert>
        ) : (
          <Loaded query={overview} label="Loading the marketing figures">
            {(data) => (
              <Overview
                data={data}
                span={span.query}
                stale={overview.isPlaceholderData}
                onOpen={openCampaign}
              />
            )}
          </Loaded>
        )}

        <Campaigns
          query={campaigns}
          stale={campaigns.isPlaceholderData}
          channels={channels.data?.items ?? []}
          status={state.campaignStatus}
          channel={state.campaignChannel}
          onFilter={setState}
          onOpen={openCampaign}
          onNew={() => setForm({})}
          onEdit={(campaign) => setForm({ campaign })}
          onDelete={setDeleting}
        />

        <DocumentList section="marketing" title="Marketing invoices" />
      </PageBody>

      <CampaignDialog
        id={state.campaign}
        onClose={() => setState({ campaign: undefined })}
        onEdit={(campaign) => setForm({ campaign })}
        onDelete={setDeleting}
      />
      <CampaignFormDialog
        target={form}
        names={names}
        onClose={() => setForm(null)}
      />
      <DeleteCampaignDialog
        campaign={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => setState({ campaign: undefined })}
      />
    </>
  );
}

// --- The overview ----------------------------------------------------------------

function Overview({
  data,
  span,
  stale,
  onOpen,
}: {
  data: AccountingMarketingOverview;
  /** The dates the overview was asked for: the entries of a figure open under the same. */
  span: AccountingSpanQuery | null;
  /** The answer of the dates before is still shown while the new one loads. */
  stale: boolean;
  onOpen: (id: Id) => void;
}) {
  const all = data.performance;
  // How many campaigns are in each status, as the API counts them.
  const byStatus = ACCOUNTING_CAMPAIGN_STATUSES.map(
    (status) =>
      `${count(data.campaigns[status])} ${statusLabel(status).toLowerCase()}`,
  ).join(", ");
  return (
    <div
      aria-busy={stale}
      className={cn(
        "flex flex-col gap-6",
        stale && "opacity-60 transition-opacity",
      )}
    >
      <Coverage view={data} />
      {data.attribution.utm.available ? null : (
        <p className="text-13 text-ink-muted">
          Orders are counted for a campaign by its discount codes and by the
          order numbers entered by hand. Attribution by UTM links is not
          available.
        </p>
      )}

      <Tiles>
        <Tile
          label="Marketing spending"
          value={
            <Drill
              amount={data.expenditure}
              title="Marketing spending"
              span={span}
              filter={MARKETING_SPENDING}
            />
          }
          detail={
            <>
              <span>before: {cents(data.previousExpenditure)}</span>
              <span>Without recoverable VAT</span>
            </>
          }
        />
        <Tile
          label="On no campaign"
          value={cents(data.withoutCampaign)}
          detail="Of the spending, what names no campaign"
        />
        <Tile
          label="Planned budget"
          value={cents(data.plannedBudget)}
          detail="Of the campaigns that have a budget"
        />
        <Tile
          label="Remaining budget"
          value={cents(data.remainingBudget)}
          detail="Of those budgets, what is not spent"
        />
      </Tiles>

      <section
        aria-label="What the campaigns brought in"
        className="flex flex-col gap-3"
      >
        <SectionTitle description="Every campaign together: the orders paid with one of their discount codes or assigned by hand, and what was spent on the campaigns.">
          What the campaigns brought in
        </SectionTitle>
        <Tiles>
          <Tile
            label="Spending on campaigns"
            value={cents(all.spend)}
            detail="Without recoverable VAT"
          />
          <Tile
            label="Orders"
            value={count(all.orders)}
            detail={attributionText(data.attribution)}
          />
          <Tile
            label="New customers"
            value={count(all.newCustomers)}
            detail="Their first paid order"
          />
          <Tile
            label="Net revenue"
            value={cents(all.revenue)}
            detail="Of these orders, as they ended"
          />
        </Tiles>
        <Tiles className="xl:grid-cols-5">
          <Tile
            compact
            label="Contribution"
            value={cents(all.contribution)}
            detail="Revenue less costs and spending"
          />
          <Tile
            compact
            label="ROAS"
            value={ratio(all.roas)}
            detail="Revenue by spending"
          />
          <Tile
            compact
            label="Cost per order"
            value={cents(all.costPerOrder)}
            detail="Spending by orders"
          />
          <Tile
            compact
            label="Acquisition cost"
            value={cents(all.customerAcquisitionCost)}
            detail="Spending by new customers"
          />
          <Tile
            compact
            label="ROI"
            value={percent(all.roi)}
            detail="Contribution by spending"
          />
        </Tiles>
      </section>

      <Card>
        <CardHeader
          title="By channel"
          description="The campaigns of each channel together."
        />
        <CardBody>
          {data.byChannel.length === 0 ? (
            <p className="text-13 text-ink-muted">
              There is no campaign yet, so no channel has figures.
            </p>
          ) : (
            <ScrollX label="Marketing by channel">
              <table className="w-full min-w-[78rem] text-13">
                <caption className="sr-only">
                  What the campaigns of each channel spent and brought in
                </caption>
                <thead>
                  <tr className={HEAD_ROW}>
                    <th scope="col" className={HEAD}>
                      Channel
                    </th>
                    <th scope="col" className={cn(HEAD, "text-right")}>
                      Campaigns
                    </th>
                    <PerformanceHeads />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.byChannel.map((row) => (
                    <tr key={row.channelId}>
                      <th scope="row" className={cn(NAME, "text-ink")}>
                        {row.name}
                      </th>
                      <td className={NUMBER}>{count(row.campaigns)}</td>
                      <PerformanceCells performance={row} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollX>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="By campaign"
          description={`${count(data.campaigns.total)} in all: ${byStatus}. Spending and orders over the dates above.`}
        />
        <CardBody>
          {data.byCampaign.length === 0 ? (
            <p className="text-13 text-ink-muted">
              There is no campaign yet. Create one under Campaigns below.
            </p>
          ) : (
            <ScrollX label="Marketing by campaign">
              <table className="w-full min-w-[92rem] text-13">
                <caption className="sr-only">
                  What each campaign spent and brought in
                </caption>
                <thead>
                  <tr className={HEAD_ROW}>
                    <th scope="col" className={HEAD}>
                      Campaign
                    </th>
                    <th scope="col" className={HEAD}>
                      Status
                    </th>
                    <th scope="col" className={cn(HEAD, "text-right")}>
                      Budget
                    </th>
                    <PerformanceHeads />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.byCampaign.map((row) => (
                    <tr key={row.id}>
                      <th scope="row" className={NAME}>
                        <button
                          type="button"
                          onClick={() => onOpen(row.id)}
                          className="rounded-xs text-left font-medium text-link hover:underline"
                        >
                          {row.name}
                        </button>
                        <span className="block text-xs text-ink-subtle">
                          {row.channel}
                        </span>
                      </th>
                      <td className={CELL}>
                        <StatusBadge
                          kind="accountingCampaign"
                          value={row.status}
                        />
                      </td>
                      <td className={NUMBER}>
                        {row.budget === null ? (
                          <span className="text-ink-subtle">No budget</span>
                        ) : (
                          <>
                            {cents(row.budget)}
                            <span className="block text-xs text-ink-subtle">
                              remaining: {cents(row.remainingBudget)}
                            </span>
                          </>
                        )}
                      </td>
                      <PerformanceCells
                        performance={row}
                        spend={
                          <Drill
                            amount={row.spend}
                            title={`Spending on ${row.name}`}
                            span={span}
                            filter={{ side: "expense", campaignId: row.id }}
                          />
                        }
                      />
                    </tr>
                  ))}
                  <tr className="bg-sunken font-semibold text-ink">
                    <th scope="row" className={cn(NAME, "font-semibold")}>
                      Every campaign together
                    </th>
                    <td className={CELL} />
                    <td className={NUMBER}>
                      {cents(data.plannedBudget)}
                      <span className="block text-xs font-normal text-ink-subtle">
                        remaining: {cents(data.remainingBudget)}
                      </span>
                    </td>
                    <PerformanceCells performance={all} />
                  </tr>
                </tbody>
              </table>
            </ScrollX>
          )}
        </CardBody>
      </Card>

      {data.byMonth.length > 0 || data.byDay.length > 0 ? (
        <Card>
          <CardHeader
            title="Spending over time"
            description="Everything booked as marketing, with or without a campaign; only days with spending."
          />
          <CardBody className="grid gap-6 md:grid-cols-2">
            <AmountTable
              caption="Marketing spending by month"
              head="Month"
              rows={data.byMonth.map((row) => ({
                key: row.month,
                label: row.month,
                amount: row.amount,
              }))}
            />
            <AmountTable
              caption="Marketing spending by day"
              head="Day"
              rows={data.byDay.map((row) => ({
                key: row.date,
                label: day(row.date),
                amount: row.amount,
              }))}
            />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

/** A label and an amount per row, as the API lists them; a long list scrolls inside its frame. */
function AmountTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string;
  rows: { key: string; label: string; amount: Cents }[];
}) {
  if (rows.length === 0) return null;
  return (
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className="max-h-72 overflow-y-auto rounded-md"
    >
      <table className="w-full text-13">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className={HEAD_ROW}>
            <th scope="col" className={HEAD}>
              {head}
            </th>
            <th scope="col" className={cn(HEAD, "text-right")}>
              Spending
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row" className={cn(NAME, "tabular")}>
                {row.label}
              </th>
              <td className={NUMBER}>{cents(row.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// --- The campaigns -----------------------------------------------------------------

function Campaigns({
  query,
  stale,
  channels,
  status,
  channel,
  onFilter,
  onOpen,
  onNew,
  onEdit,
  onDelete,
}: {
  query: {
    data: { items: AccountingCampaign[] } | undefined;
    error: unknown;
    isPending: boolean;
    refetch: () => unknown;
  };
  stale: boolean;
  /** The marketing channels of the settings, for the filter. */
  channels: readonly AccountingOption[];
  status: AccountingCampaignStatus | undefined;
  channel: Id | undefined;
  onFilter: (changes: {
    campaignStatus?: AccountingCampaignStatus | undefined;
    campaignChannel?: Id | undefined;
  }) => void;
  onOpen: (id: Id) => void;
  onNew: () => void;
  onEdit: (campaign: AccountingCampaign) => void;
  onDelete: (campaign: AccountingCampaign) => void;
}) {
  const id = useId();
  const filtered = status !== undefined || channel !== undefined;
  // A channel named in the address that the list does not hold (any more).
  const unknownChannel =
    channel !== undefined && !channels.some((entry) => entry.id === channel);

  return (
    <section aria-label="Campaigns" className="flex flex-col gap-3">
      <SectionTitle
        description="A campaign has a channel, the days it runs and a budget. Budget and spending here cover everything, whatever the dates above."
        actions={
          <>
            <label htmlFor={`${id}-status`} className="sr-only">
              Status of the campaigns
            </label>
            <Select
              id={`${id}-status`}
              value={status ?? ""}
              onChange={(event) =>
                onFilter({
                  campaignStatus: ACCOUNTING_CAMPAIGN_STATUSES.find(
                    (entry) => entry === event.target.value,
                  ),
                })
              }
              className="h-8 w-36 text-13"
            >
              <option value="">Every status</option>
              {ACCOUNTING_CAMPAIGN_STATUSES.map((entry) => (
                <option key={entry} value={entry}>
                  {statusLabel(entry)}
                </option>
              ))}
            </Select>
            <label htmlFor={`${id}-channel`} className="sr-only">
              Channel of the campaigns
            </label>
            <Select
              id={`${id}-channel`}
              value={channel ?? ""}
              onChange={(event) =>
                onFilter({
                  campaignChannel:
                    event.target.value === "" ? undefined : event.target.value,
                })
              }
              className="h-8 w-44 text-13"
            >
              <option value="">Every channel</option>
              {channels.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.active ? entry.name : `${entry.name} (switched off)`}
                </option>
              ))}
              {unknownChannel ? (
                <option value={channel}>One channel</option>
              ) : null}
            </Select>
            <AccountingAction
              permission="accounting.records"
              size="sm"
              icon={<Plus aria-hidden="true" />}
              onClick={onNew}
            >
              New campaign
            </AccountingAction>
          </>
        }
      >
        Campaigns
      </SectionTitle>

      <Card>
        <Loaded
          query={query}
          label="Loading the campaigns"
          title="The campaigns could not be loaded"
          className="m-4"
        >
          {(list) =>
            list.items.length === 0 ? (
              <EmptyState
                icon={<Megaphone />}
                title={
                  filtered
                    ? "No campaign fits these filters"
                    : "No campaigns yet"
                }
                action={
                  filtered ? (
                    <Button
                      onClick={() =>
                        onFilter({
                          campaignStatus: undefined,
                          campaignChannel: undefined,
                        })
                      }
                    >
                      Clear filters
                    </Button>
                  ) : undefined
                }
              >
                {filtered
                  ? "Change the status or the channel, or clear them."
                  : "Create a campaign, then choose it on the documents of its spending. Its orders count by a discount code or by hand."}
              </EmptyState>
            ) : (
              <CardBody
                aria-busy={stale}
                className={cn(stale && "opacity-60 transition-opacity")}
              >
                <ScrollX label="Campaigns">
                  <table className="w-full min-w-[60rem] text-13">
                    <caption className="sr-only">
                      The campaigns, newest start first
                    </caption>
                    <thead>
                      <tr className={HEAD_ROW}>
                        <th scope="col" className={HEAD}>
                          Campaign
                        </th>
                        <th scope="col" className={HEAD}>
                          Channel
                        </th>
                        <th scope="col" className={HEAD}>
                          Status
                        </th>
                        <th scope="col" className={HEAD}>
                          Runs
                        </th>
                        <th scope="col" className={cn(HEAD, "text-right")}>
                          Budget
                        </th>
                        <th scope="col" className={cn(HEAD, "text-right")}>
                          Spent in all
                        </th>
                        <th scope="col" className={cn(HEAD, "text-right")}>
                          Remaining
                        </th>
                        <th scope="col" className={cn(HEAD, "text-right")}>
                          Documents
                        </th>
                        <th scope="col" className="py-2">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {list.items.map((campaign) => (
                        <tr key={campaign.id}>
                          <th scope="row" className={NAME}>
                            <button
                              type="button"
                              onClick={() => onOpen(campaign.id)}
                              className="rounded-xs text-left font-medium text-link hover:underline"
                            >
                              {campaign.name}
                            </button>
                            {campaign.objective ? (
                              <span className="block max-w-64 truncate text-xs text-ink-subtle">
                                {campaign.objective}
                              </span>
                            ) : null}
                          </th>
                          <td className={CELL}>{campaign.channel.name}</td>
                          <td className={CELL}>
                            <StatusBadge
                              kind="accountingCampaign"
                              value={campaign.status}
                            />
                          </td>
                          <td className={cn(CELL, "whitespace-nowrap tabular")}>
                            {runsText(campaign)}
                          </td>
                          <td className={NUMBER}>
                            {campaign.budget === null ? (
                              <span className="text-ink-subtle">No budget</span>
                            ) : (
                              cents(campaign.budget)
                            )}
                          </td>
                          <td className={NUMBER}>
                            <Drill
                              amount={campaign.spentTotal}
                              title={`Everything booked on ${campaign.name}`}
                              span={null}
                              filter={{
                                side: "expense",
                                campaignId: campaign.id,
                              }}
                            />
                          </td>
                          <td className={NUMBER}>
                            {cents(campaign.remainingBudget)}
                          </td>
                          <td className={NUMBER}>
                            {count(campaign.documents)}
                          </td>
                          <td className="py-1.5 align-top">
                            <span className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                onClick={() => onOpen(campaign.id)}
                                aria-label={`Open ${campaign.name}`}
                              >
                                Open
                              </Button>
                              <AccountingAction
                                quiet
                                permission="accounting.records"
                                size="sm"
                                variant="ghost"
                                onClick={() => onEdit(campaign)}
                                aria-label={`Edit ${campaign.name}`}
                              >
                                Edit
                              </AccountingAction>
                              <AccountingAction
                                quiet
                                permission="accounting.records"
                                size="sm"
                                variant="ghost"
                                blocked={deleteBlocked(campaign)}
                                onClick={() => onDelete(campaign)}
                                aria-label={`Delete ${campaign.name}`}
                              >
                                Delete
                              </AccountingAction>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollX>
              </CardBody>
            )
          }
        </Loaded>
      </Card>
    </section>
  );
}
