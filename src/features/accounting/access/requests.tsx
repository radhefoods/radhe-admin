"use client";

import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Inbox } from "lucide-react";
import { useId, useState } from "react";
import { LoadMore } from "@/components/data/pagination";
import { StatusBadge } from "@/components/domain/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { LoadingBlock } from "@/components/ui/spinner";
import { Alert, Card, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_ACCESS_RULES,
  type AccountingAccessDecision,
  type AccountingAccessDecisionInput,
  type AccountingAccessRequest,
  type AccountingAccessRequestQuery,
  type AccountingGrantablePermission,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { AccountingAction } from "../shared/access";
import { moment } from "../shared/format";
import {
  ChangeProblems,
  DAY_PATTERN,
  expiryOf,
  permissionText,
} from "./change-problems";

const RULES = ACCOUNTING_ACCESS_RULES;
const PAGE = 25;

// The filter of the list is the status the API filters by, or all of them.
const FILTERS = ["pending", "approved", "declined", "all"] as const;
type Filter = (typeof FILTERS)[number];

const FILTER_LABEL: Record<Filter, string> = {
  pending: "Waiting for an answer",
  approved: "Approved",
  declined: "Declined",
  all: "All requests",
};

// The owner starts with what waits; a tax adviser with everything they asked.
const OWNER_PARAMS = { requests: param.oneOfOr(FILTERS, "pending") };
const OWN_PARAMS = { requests: param.oneOfOr(FILTERS, "all") };

function PermissionChips({
  permissions,
}: {
  permissions: readonly AccountingGrantablePermission[];
}) {
  if (permissions.length === 0) {
    return <span className="text-13 text-ink-subtle">–</span>;
  }
  return (
    <span className="flex flex-wrap gap-1.5">
      {permissions.map((permission) => (
        <Badge key={permission} dot={false}>
          {permissionText(permission).label}
        </Badge>
      ))}
    </span>
  );
}

/**
 * The owner answers a request once (`POST access/requests/{id}/decide`):
 * approve all or a part of what was asked, with an optional end and a
 * note, or decline with a note.
 */
function DecideDialog({
  request,
  decision,
  onClose,
}: {
  request: AccountingAccessRequest;
  decision: AccountingAccessDecision;
  onClose: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const today = berlinDay();
  const approving = decision === "approve";
  const [chosen, setChosen] = useState<Set<AccountingGrantablePermission>>(
    () => new Set(request.permissions),
  );
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");

  const dayProblem =
    !approving || day === ""
      ? null
      : !DAY_PATTERN.test(day)
        ? "Choose a day, or leave it empty."
        : day < today
          ? "Choose today or a later day."
          : null;
  const noteProblem =
    note.trim().length > RULES.decisionNoteMax
      ? `At most ${RULES.decisionNoteMax} characters.`
      : null;
  const ready =
    dayProblem === null &&
    noteProblem === null &&
    (!approving || chosen.size > 0);

  const decide = useMutation({
    mutationFn: () => {
      const input: AccountingAccessDecisionInput = { decision };
      if (approving) {
        // In the order they were asked for.
        input.permissions = request.permissions.filter((permission) =>
          chosen.has(permission),
        );
        const expiresAt = expiryOf(day, null);
        if (expiresAt) input.expiresAt = expiresAt;
      }
      const text = note.trim();
      if (text !== "") input.note = text;
      return api.accounting.access.decide(request.id, input);
    },
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: () => {
      notify.success(
        approving ? "Request approved" : "Request declined",
        approving ? "The tax adviser can use it at once." : undefined,
      );
      onClose();
    },
    onError: (error) => {
      // Somebody answered it meanwhile, or it is gone: show the list as it is now.
      if (
        hasErrorCode(
          error,
          "ACCOUNTING_REQUEST_DECIDED",
          "ACCOUNTING_REQUEST_NOT_FOUND",
        )
      ) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.accounting.all,
        });
      }
    },
  });

  const who = request.adviser.name ?? "the tax adviser";

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="md">
        <DialogHeader
          title={approving ? "Approve the request" : "Decline the request"}
          description={
            approving
              ? `Choose what ${who} may do. You can approve a part of what was asked.`
              : `Nothing is allowed. ${who} reads your note with the answer.`
          }
        />
        <DialogBody>
          {request.reason ? (
            <div className="glass-inset rounded-lg px-3.5 py-3">
              <p className="text-xs font-medium text-ink-subtle">
                Why it is needed
              </p>
              <p className="mt-0.5 text-sm whitespace-pre-line text-ink">
                {request.reason}
              </p>
            </div>
          ) : null}

          {approving ? (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-13 font-medium text-ink">
                  What you allow
                </legend>
                {request.permissions.map((permission) => {
                  const boxId = `${id}-${permission}`;
                  const words = permissionText(permission);
                  return (
                    <div key={permission} className="flex items-start gap-2.5">
                      <Checkbox
                        id={boxId}
                        className="mt-0.5"
                        checked={chosen.has(permission)}
                        onCheckedChange={(checked) =>
                          setChosen((current) => {
                            const next = new Set(current);
                            if (checked === true) next.add(permission);
                            else next.delete(permission);
                            return next;
                          })
                        }
                      />
                      <label
                        htmlFor={boxId}
                        className="min-w-0 text-sm text-ink"
                      >
                        {words.label}
                        {words.allows ? (
                          <span className="block text-13 text-ink-muted">
                            {words.allows}
                          </span>
                        ) : null}
                      </label>
                    </div>
                  );
                })}
                {chosen.size === 0 ? (
                  <p className="text-13 text-danger-fg">
                    Tick at least one, or decline the request.
                  </p>
                ) : null}
              </fieldset>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${id}-day`}
                  className="text-13 font-medium text-ink"
                >
                  Ends on
                  <span className="ml-1.5 font-normal text-ink-subtle">
                    optional
                  </span>
                </label>
                <Input
                  id={`${id}-day`}
                  type="date"
                  min={today}
                  value={day}
                  onChange={(event) => setDay(event.target.value)}
                  aria-invalid={dayProblem ? true : undefined}
                  className="w-44 tabular"
                />
                <p
                  className={
                    dayProblem
                      ? "text-13 text-danger-fg"
                      : "text-13 text-ink-subtle"
                  }
                >
                  {dayProblem ??
                    (day === ""
                      ? "No end: it counts until you take it back."
                      : "It ends with that day, German time.")}
                </p>
              </div>
            </>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${id}-note`}
              className="text-13 font-medium text-ink"
            >
              Note for the tax adviser
              <span className="ml-1.5 font-normal text-ink-subtle">
                optional
              </span>
            </label>
            <Textarea
              id={`${id}-note`}
              rows={3}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              aria-invalid={noteProblem ? true : undefined}
            />
            {noteProblem ? (
              <p className="text-13 text-danger-fg">{noteProblem}</p>
            ) : null}
          </div>

          <ChangeProblems error={decide.error} />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <AccountingAction
            permission="accounting.access"
            variant={approving ? "primary" : "danger"}
            loading={decide.isPending}
            disabled={!ready}
            onClick={() => decide.mutate()}
          >
            {approving ? "Approve" : "Decline"}
          </AccountingAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RequestRow({
  request,
  manages,
  onDecide,
}: {
  request: AccountingAccessRequest;
  /** The owner's list names who asked; a tax adviser sees only their own. */
  manages: boolean;
  onDecide: (decision: AccountingAccessDecision) => void;
}) {
  const who = request.adviser.name ?? "An account that no longer exists";
  return (
    <li className="flex flex-col gap-2.5 px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <p className="text-sm font-medium text-ink">
            {manages ? who : "Your request"}
          </p>
          {manages && request.adviser.email ? (
            <p className="text-13 text-ink-muted">{request.adviser.email}</p>
          ) : null}
          <StatusBadge kind="accountingRequest" value={request.status} />
        </div>
        <p className="text-13 text-ink-subtle tabular">
          Asked {moment(request.createdAt)}
        </p>
      </div>

      <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-xs font-medium text-ink-subtle">Asked for</dt>
          <dd>
            <PermissionChips permissions={request.permissions} />
          </dd>
        </div>
        {request.status === "approved" ? (
          <div className="flex min-w-0 flex-col gap-1">
            <dt className="text-xs font-medium text-ink-subtle">Allowed</dt>
            <dd>
              <PermissionChips permissions={request.grantedPermissions} />
            </dd>
          </div>
        ) : null}
        {request.reason ? (
          <div className="flex min-w-0 flex-col gap-0.5 sm:col-span-2">
            <dt className="text-xs font-medium text-ink-subtle">
              Why it is needed
            </dt>
            <dd className="text-13 whitespace-pre-line text-ink">
              {request.reason}
            </dd>
          </div>
        ) : null}
        {request.decidedAt ? (
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs font-medium text-ink-subtle">Answered</dt>
            <dd className="text-13 text-ink tabular">
              {moment(request.decidedAt)}
            </dd>
          </div>
        ) : null}
        {request.decisionNote ? (
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs font-medium text-ink-subtle">
              Note of the owner
            </dt>
            <dd className="text-13 whitespace-pre-line text-ink">
              {request.decisionNote}
            </dd>
          </div>
        ) : null}
      </dl>

      {request.status === "pending" ? (
        <div className="flex flex-wrap gap-2">
          <AccountingAction
            permission="accounting.access"
            quiet
            size="sm"
            variant="primary"
            onClick={() => onDecide("approve")}
            aria-label={`Approve the request of ${who}`}
          >
            Approve
          </AccountingAction>
          <AccountingAction
            permission="accounting.access"
            quiet
            size="sm"
            onClick={() => onDecide("decline")}
            aria-label={`Decline the request of ${who}`}
          >
            Decline
          </AccountingAction>
        </div>
      ) : null}
    </li>
  );
}

/**
 * The permission requests (`GET access/requests`): all of them for the
 * owner, who answers the ones that wait; the own ones for a tax adviser.
 * Answered requests stay as the history.
 */
export function RequestsTab({ manages }: { manages: boolean }) {
  const id = useId();
  const [state, setState] = useUrlState(manages ? OWNER_PARAMS : OWN_PARAMS);
  const [deciding, setDeciding] = useState<{
    request: AccountingAccessRequest;
    decision: AccountingAccessDecision;
  } | null>(null);

  const query: AccountingAccessRequestQuery =
    state.requests === "all"
      ? { limit: PAGE }
      : { limit: PAGE, status: state.requests };
  const list = useInfiniteQuery({
    queryKey: [...queryKeys.accounting.part("access-requests", query), "pages"],
    queryFn: ({ pageParam, signal }) =>
      api.accounting.access.requests({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const first = list.data?.pages[0];
  const requests = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${id}-filter`} className="sr-only">
          Which requests
        </label>
        <Select
          id={`${id}-filter`}
          value={state.requests}
          onChange={(event) =>
            setState({ requests: event.target.value as Filter })
          }
          className="h-8 w-56 text-13"
        >
          {FILTERS.map((filter) => (
            <option key={filter} value={filter}>
              {FILTER_LABEL[filter]}
            </option>
          ))}
        </Select>
      </div>

      {list.isPending ? (
        <LoadingBlock label="Loading the requests" />
      ) : list.isError && !first ? (
        <Alert
          tone="danger"
          title="The requests could not be loaded"
          actions={
            <Button onClick={() => void list.refetch()}>Try again</Button>
          }
        >
          {describeError(list.error).message}
        </Alert>
      ) : requests.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Inbox />}
            title={
              state.requests === "pending"
                ? "No request waits for an answer"
                : "No requests here"
            }
          >
            {manages
              ? "A tax adviser who needs more than reading and exporting asks here. You approve all, a part, or nothing."
              : "Ask the owner with “Request permission”. The answer shows here."}
          </EmptyState>
        </Card>
      ) : (
        <>
          <Card>
            <ul className="divide-y divide-line">
              {requests.map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  manages={manages}
                  onDecide={(decision) => setDeciding({ request, decision })}
                />
              ))}
            </ul>
          </Card>
          <LoadMore
            shown={requests.length}
            noun="request"
            hasMore={list.hasNextPage}
            loading={list.isFetchingNextPage}
            onLoadMore={() => void list.fetchNextPage()}
            error={list.isFetchNextPageError ? list.error : null}
          />
        </>
      )}

      {deciding ? (
        <DecideDialog
          key={`${deciding.request.id}-${deciding.decision}`}
          request={deciding.request}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
        />
      ) : null}
    </div>
  );
}
