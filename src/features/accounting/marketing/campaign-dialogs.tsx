"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { DayField, MoneyField } from "@/components/form/fields";
import {
  FormError,
  SelectField,
  TextField,
  TextareaField,
  useSubmit,
  useZodForm,
  type SubmitState,
} from "@/components/form/form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Alert, Fact } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { AccountingAction } from "@/features/accounting/shared/access";
import { Drill } from "@/features/accounting/shared/entries";
import {
  cents,
  count,
  day,
  moment,
  span as spanText,
  text,
} from "@/features/accounting/shared/format";
import { ChangeError, Loaded } from "@/features/accounting/shared/parts";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_CAMPAIGN_STATUSES,
  type AccountingCampaign,
  type AccountingCampaignInput,
  type AccountingCampaignPatch,
  type AccountingOption,
  type Id,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { statusMeta } from "@/lib/status";
import {
  CAMPAIGN_RULES,
  campaignDefaults,
  campaignErrorField,
  campaignSchema,
  documentsNaming,
  takenBy,
  toCampaignInput,
  toCampaignPatch,
  type CampaignFormValues,
} from "./campaign-schema";
import { PerformanceStatement } from "./performance";

// A campaign of Marketing (38, section 12): opened, created, changed and
// deleted. Spending is never typed in here: it is every approved document
// (or line) that names the campaign. The orders that count are those paid
// with one of its discount codes and those assigned by hand.

/** What every write of a campaign makes stale: the books feed every screen. */
const WRITE = { invalidates: invalidation.accounting, silent: true } as const;

/** The marketing channels of the settings, switched-off ones included. */
export function useMarketingChannels() {
  return useQuery({
    queryKey: queryKeys.accounting.part("options", "marketing_channel"),
    queryFn: ({ signal }) =>
      api.accounting.options.list("marketing_channel", signal),
  });
}

/** The days a campaign runs, as the API names them. */
export function runsText(
  campaign: Pick<AccountingCampaign, "startDate" | "endDate">,
): string {
  return campaign.endDate
    ? spanText({ from: campaign.startDate, to: campaign.endDate })
    : `from ${day(campaign.startDate)}, no end`;
}

/** Why a campaign cannot be deleted, or `null`: documents name it. */
export function deleteBlocked(
  campaign: Pick<AccountingCampaign, "documents">,
): string | null {
  if (campaign.documents <= 0) return null;
  return `${count(campaign.documents)} ${campaign.documents === 1 ? "document names" : "documents name"} this campaign, so it cannot be deleted. Set it to Completed instead.`;
}

// --- One campaign opened -------------------------------------------------------

function Entries({ entries }: { entries: readonly string[] }) {
  if (entries.length === 0) {
    return <span className="text-ink-subtle">None</span>;
  }
  return (
    <span className="block max-h-28 overflow-y-auto tabular">
      {entries.join(", ")}
    </span>
  );
}

function CampaignFacts({ campaign }: { campaign: AccountingCampaign }) {
  const booked = { side: "expense", campaignId: campaign.id } as const;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge kind="accountingCampaign" value={campaign.status} />
        <span className="text-13 text-ink-muted">
          {campaign.channel.name} · {runsText(campaign)}
        </span>
      </div>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <Fact label="Objective" className="sm:col-span-2">
          {text(campaign.objective)}
        </Fact>
        <Fact label="Budget">
          {campaign.budget === null ? "No budget" : cents(campaign.budget)}
        </Fact>
        <Fact label="Remaining budget">{cents(campaign.remainingBudget)}</Fact>
        <Fact label="Spent in all">
          <Drill
            amount={campaign.spentTotal}
            title={`Everything booked on ${campaign.name}`}
            span={null}
            filter={booked}
          />
        </Fact>
        <Fact label="Documents that name it">{count(campaign.documents)}</Fact>
        <Fact label="Discount codes" className="sm:col-span-2">
          <Entries entries={campaign.discountCodes} />
        </Fact>
        <Fact label="Orders assigned by hand" className="sm:col-span-2">
          <Entries entries={campaign.orderNumbers} />
        </Fact>
        <Fact label="Notes" className="sm:col-span-2">
          <span className="whitespace-pre-wrap">{text(campaign.notes)}</span>
        </Fact>
        <Fact label="Created">{moment(campaign.createdAt)}</Fact>
        <Fact label="Last changed">{moment(campaign.updatedAt)}</Fact>
      </dl>
      <section
        aria-label="Figures over everything"
        className="flex flex-col gap-2"
      >
        <h3 className="text-sm font-semibold text-ink">
          Figures over everything
        </h3>
        <p className="text-13 text-ink-muted">
          Whatever the dates of the screen: all spending booked on the campaign
          and every order that counts for it.
        </p>
        <PerformanceStatement
          performance={campaign.performance}
          spend={
            <Drill
              amount={campaign.performance.spend}
              title={`Spending on ${campaign.name}`}
              span={null}
              filter={booked}
            />
          }
        />
      </section>
    </>
  );
}

function CampaignContent({
  id,
  onEdit,
  onDelete,
}: {
  id: Id;
  onEdit: (campaign: AccountingCampaign) => void;
  onDelete: (campaign: AccountingCampaign) => void;
}) {
  const query = useQuery({
    queryKey: queryKeys.accounting.record("marketing-campaign", id),
    queryFn: ({ signal }) => api.accounting.marketing.campaign(id, signal),
  });
  const campaign = query.data;
  return (
    <>
      <DialogHeader
        title={campaign ? campaign.name : "Campaign"}
        description="A campaign of Marketing: what it is, what was spent on it and what it brought in."
      />
      <DialogBody>
        <Loaded
          query={query}
          label="Loading the campaign"
          title="The campaign could not be loaded"
        >
          {(data) => <CampaignFacts campaign={data} />}
        </Loaded>
      </DialogBody>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="ghost" size="lg">
            Close
          </Button>
        </DialogClose>
        {campaign ? (
          <>
            <AccountingAction
              quiet
              permission="accounting.records"
              variant="danger-outline"
              size="lg"
              blocked={deleteBlocked(campaign)}
              onClick={() => onDelete(campaign)}
            >
              Delete
            </AccountingAction>
            <AccountingAction
              quiet
              permission="accounting.records"
              size="lg"
              onClick={() => onEdit(campaign)}
            >
              Edit
            </AccountingAction>
          </>
        ) : null}
      </DialogFooter>
    </>
  );
}

/**
 * One campaign opened (`GET marketing/campaigns/{id}`): what the record
 * holds, and its figures over everything.
 */
export function CampaignDialog({
  id,
  onClose,
  onEdit,
  onDelete,
}: {
  /** `undefined` closes the dialog. */
  id: Id | undefined;
  onClose: () => void;
  onEdit: (campaign: AccountingCampaign) => void;
  onDelete: (campaign: AccountingCampaign) => void;
}) {
  return (
    <Dialog
      open={id !== undefined}
      onOpenChange={(open) => (open ? undefined : onClose())}
    >
      <DialogContent size="lg">
        {id !== undefined ? (
          <CampaignContent
            key={id}
            id={id}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// --- Create and edit -----------------------------------------------------------

/** What the form is opened for: a new campaign, or one to change. */
export interface CampaignFormTarget {
  campaign?: AccountingCampaign;
}

/** What the API refused on saving, said so that the admin knows what to change. */
function SaveError({
  state,
  names,
}: {
  state: SubmitState | null;
  names: ReadonlyMap<Id, string>;
}) {
  if (!state) return null;
  const refusal = takenBy(state.error);
  if (refusal) {
    const other = refusal.campaignId
      ? names.get(refusal.campaignId)
      : undefined;
    const owner = other ? `the campaign ${other}` : "another campaign";
    return (
      <Alert
        tone="danger"
        title="A discount code or an order belongs to another campaign"
      >
        {refusal.taken.length > 0
          ? `${refusal.taken.join(", ")}: already with ${owner}. `
          : `A discount code or an order of this form is already with ${owner}. `}
        An order counts for one campaign. Take it out here, or out of the other
        campaign first.
      </Alert>
    );
  }
  if (hasErrorCode(state.error, "VALIDATION_FAILED")) {
    return <FormError state={state} />;
  }
  return <ChangeError error={state.error} />;
}

function CampaignForm({
  campaign,
  channels,
  names,
  onClose,
}: {
  campaign: AccountingCampaign | undefined;
  channels: readonly AccountingOption[];
  names: ReadonlyMap<Id, string>;
  onClose: () => void;
}) {
  const create = useMutation({
    mutationFn: (input: AccountingCampaignInput) =>
      api.accounting.marketing.createCampaign(input),
    meta: WRITE,
  });
  const update = useMutation({
    mutationFn: (change: { id: Id; patch: AccountingCampaignPatch }) =>
      api.accounting.marketing.updateCampaign(change.id, change.patch),
    meta: WRITE,
  });
  const form = useZodForm(campaignSchema, {
    defaultValues: campaignDefaults(campaign),
  });

  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: CampaignFormValues) => {
      try {
        if (campaign) {
          const patch = toCampaignPatch(values, campaign);
          if (Object.keys(patch).length === 0) {
            notify.info(
              "Nothing to save",
              "The campaign already has these values.",
            );
            onClose();
            return;
          }
          const saved = await update.mutateAsync({ id: campaign.id, patch });
          notify.success(`${saved.name} saved`);
        } else {
          const created = await create.mutateAsync(toCampaignInput(values));
          notify.success(
            `${created.name} created`,
            "Choose it on a document to book spending on it.",
          );
        }
        onClose();
      } catch (error) {
        const field = campaignErrorField(error);
        if (!field) throw error;
        form.setError(
          field,
          {
            type: "server",
            message:
              field === "endDate"
                ? "The end must not come before the start."
                : "This channel does not exist any more. Choose another.",
          },
          { shouldFocus: true },
        );
      }
    },
  );

  // A new campaign takes a channel that is switched on. A campaign keeps
  // the channel it has, also one that was switched off or removed since.
  const active = channels.filter((channel) => channel.active);
  const current = campaign?.channel;
  const choices =
    current && !active.some((channel) => channel.id === current.id)
      ? [{ id: current.id, name: current.name }, ...active]
      : active;

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogBody>
        {choices.length === 0 ? (
          <Alert tone="info" title="There is no marketing channel yet">
            A campaign belongs to a channel. Add one under{" "}
            <Link href={routes.accountingSettings}>Accounting Settings</Link>,
            then come back.
          </Alert>
        ) : null}
        <TextField
          form={form}
          name="name"
          label="Name"
          required
          autoComplete="off"
          maxLength={CAMPAIGN_RULES.nameMax}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField form={form} name="channelId" label="Channel" required>
            <option value="">Choose a channel</option>
            {choices.map((channel) => (
              <option key={channel.id} value={channel.id}>
                {channel.name}
              </option>
            ))}
          </SelectField>
          <SelectField form={form} name="status" label="Status" required>
            {ACCOUNTING_CAMPAIGN_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusMeta("accountingCampaign", status).label}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <DayField form={form} name="startDate" label="Starts" required />
          <DayField
            form={form}
            name="endDate"
            label="Ends"
            optional
            hint="Empty: without end."
          />
        </div>
        <MoneyField
          form={form}
          name="budget"
          label="Budget"
          optional
          hint="Planned spending without VAT. Empty: no budget."
          fieldClassName="sm:max-w-56"
        />
        <TextField
          form={form}
          name="objective"
          label="Objective"
          optional
          maxLength={CAMPAIGN_RULES.objectiveMax}
          hint="What the campaign is for."
        />
        <TextareaField
          form={form}
          name="discountCodes"
          label="Discount codes"
          optional
          rows={2}
          autoCapitalize="characters"
          spellCheck={false}
          className="font-mono uppercase"
          hint={`One per line or separated by commas, at most ${CAMPAIGN_RULES.codesMax}. An order paid with one of them counts for this campaign. A code belongs to one campaign.`}
        />
        <TextareaField
          form={form}
          name="orderNumbers"
          label="Orders assigned by hand"
          optional
          rows={2}
          spellCheck={false}
          className="tabular"
          hint="Order numbers, one per line or separated by commas. By hand comes before a discount code. An order belongs to one campaign."
        />
        <TextareaField
          form={form}
          name="notes"
          label="Notes"
          optional
          rows={3}
          maxLength={CAMPAIGN_RULES.notesMax}
        />
        <p className="text-13 text-ink-muted">
          Spending is not typed in here. It is every approved document that
          names the campaign: choose the campaign when you upload a document, or
          in its classification.
        </p>
        <SaveError state={state} names={names} />
      </DialogBody>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="ghost" size="lg" disabled={pending}>
            Not now
          </Button>
        </DialogClose>
        <AccountingAction
          permission="accounting.records"
          type="submit"
          variant="primary"
          size="lg"
          loading={pending}
        >
          {campaign ? "Save" : "Create the campaign"}
        </AccountingAction>
      </DialogFooter>
    </form>
  );
}

function FormContent({
  target,
  names,
  onClose,
}: {
  target: CampaignFormTarget;
  names: ReadonlyMap<Id, string>;
  onClose: () => void;
}) {
  const channels = useMarketingChannels();
  const campaign = target.campaign;
  return (
    <>
      <DialogHeader
        title={campaign ? `Edit ${campaign.name}` : "New campaign"}
        description={
          campaign
            ? "Only what you change is saved."
            : "A channel, the days it runs, a budget, and the orders that count for it."
        }
      />
      <Loaded
        query={channels}
        label="Loading the channels"
        title="The channels could not be loaded"
        className="mx-5 my-4 sm:mx-6"
      >
        {(list) => (
          <CampaignForm
            campaign={campaign}
            channels={list.items}
            names={names}
            onClose={onClose}
          />
        )}
      </Loaded>
    </>
  );
}

/**
 * Create a campaign (`POST marketing/campaigns`) or change one (`PATCH
 * marketing/campaigns/{id}`); both need `accounting.records`.
 */
export function CampaignFormDialog({
  target,
  names,
  onClose,
}: {
  /** `null` closes the dialog. */
  target: CampaignFormTarget | null;
  /** The campaigns by id, to name the one that already has a code or an order. */
  names: ReadonlyMap<Id, string>;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
    >
      <DialogContent size="lg">
        {target ? (
          <FormContent
            key={target.campaign?.id ?? "new"}
            target={target}
            names={names}
            onClose={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// --- Delete ----------------------------------------------------------------------

/**
 * Delete a campaign (`DELETE marketing/campaigns/{id}`, `accounting.records`).
 * A campaign that documents name stays (`409 ACCOUNTING_CAMPAIGN_IN_USE`):
 * that is said as what it is, with what to do instead.
 */
export function DeleteCampaignDialog({
  campaign,
  onClose,
  onDeleted,
}: {
  /** `null` closes the dialog. */
  campaign: AccountingCampaign | null;
  onClose: () => void;
  onDeleted: (campaign: AccountingCampaign) => void;
}) {
  const remove = useMutation({
    mutationFn: (id: Id) => api.accounting.marketing.removeCampaign(id),
    meta: WRITE,
  });
  /** The API refused because documents name the campaign. */
  const [refused, setRefused] = useState<{
    name: string;
    documents: number | null;
  } | null>(null);

  return (
    <>
      <ConfirmDialog
        open={campaign !== null}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={campaign ? `Delete ${campaign.name}?` : "Delete the campaign?"}
        description="The campaign is gone for good, and its discount codes and orders count for no campaign any more. Orders, documents and the books stay as they are."
        confirmLabel="Delete the campaign"
        tone="danger"
        onConfirm={async () => {
          if (!campaign) return;
          try {
            await remove.mutateAsync(campaign.id);
          } catch (error) {
            if (!hasErrorCode(error, "ACCOUNTING_CAMPAIGN_IN_USE")) throw error;
            // Not an error to read in the confirmation: said on its own.
            setRefused({
              name: campaign.name,
              documents: documentsNaming(error),
            });
            return;
          }
          notify.success(`${campaign.name} deleted`);
          onDeleted(campaign);
        }}
      />
      <Dialog
        open={refused !== null}
        onOpenChange={(open) => (open ? undefined : setRefused(null))}
      >
        <DialogContent size="sm">
          {refused ? (
            <>
              <DialogHeader
                title={`${refused.name} cannot be deleted`}
                description={
                  refused.documents === null
                    ? "Documents name this campaign."
                    : `${count(refused.documents)} ${refused.documents === 1 ? "document names" : "documents name"} this campaign.`
                }
              />
              <DialogBody>
                <p className="text-sm text-ink-muted">
                  A campaign with documents stays, so that their spending keeps
                  its place. Set it to Completed instead (Edit, then Status), or
                  take the campaign off the documents first.
                </p>
              </DialogBody>
              <DialogFooter>
                <DialogClose asChild>
                  <Button size="lg">Close</Button>
                </DialogClose>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
