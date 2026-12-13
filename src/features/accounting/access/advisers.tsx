"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Checkbox } from "@/components/ui/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollX } from "@/components/ui/scroll-x";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Fact,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_ACCESS_RULES,
  type AccountingAccessOverview,
  type AccountingAdviser,
  type AccountingGrant,
  type AccountingGrantInput,
  type AccountingGrantablePermission,
  type Id,
} from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-provider";
import { berlinDay } from "@/lib/format/dates";
import { routes } from "@/lib/routes";
import { AccountingAction } from "../shared/access";
import { moment, text } from "../shared/format";
import { Loaded } from "../shared/parts";
import {
  ChangeProblems,
  DAY_PATTERN,
  expiryOf,
  permissionText,
} from "./change-problems";

const RULES = ACCOUNTING_ACCESS_RULES;

/** `GET access`: the tax advisers and what each may change. Owner only. */
export function useAccessOverview(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.accounting.part("access-overview"),
    queryFn: ({ signal }) => api.accounting.access.overview(signal),
    enabled,
  });
}

/** Who allowed a grant: the API gives the id of that admin, no name. */
function AllowedBy({ id }: { id: Id }) {
  const { admin } = useAuth();
  return <>{admin?.id === id ? "by you" : "by another owner"}</>;
}

interface GrantDraft {
  on: boolean;
  /** The day the grant ends, `YYYY-MM-DD`; empty: until taken back. */
  day: string;
  note: string;
}

const NO_DRAFT: GrantDraft = { on: false, day: "", note: "" };

/**
 * What one tax adviser may change: a checkbox per permission the owner can
 * grant, each with an optional end and a note. Saving sends the whole list
 * (`PUT access/advisers/{adminId}/grants`): what is not ticked is taken
 * back at once.
 */
function GrantsDialog({
  adviser,
  grantable,
  onClose,
}: {
  adviser: AccountingAdviser;
  grantable: readonly AccountingGrantablePermission[];
  onClose: () => void;
}) {
  const id = useId();
  const today = berlinDay();
  // A grant the list of the API no longer names still shows, so that it can be taken back.
  const permissions: AccountingGrantablePermission[] = [
    ...grantable,
    ...adviser.grants
      .map((grant) => grant.permission)
      .filter((permission) => !grantable.includes(permission)),
  ];
  const kept = new Map<string, AccountingGrant>(
    adviser.grants.map((grant) => [grant.permission, grant]),
  );
  const [drafts, setDrafts] = useState<Record<string, GrantDraft>>(() => {
    const start: Record<string, GrantDraft> = {};
    for (const grant of adviser.grants) {
      start[grant.permission] = {
        on: true,
        day: grant.expiresAt ? berlinDay(grant.expiresAt) : "",
        note: grant.note ?? "",
      };
    }
    return start;
  });

  const change = (permission: string, changes: Partial<GrantDraft>) =>
    setDrafts((current) => ({
      ...current,
      [permission]: { ...(current[permission] ?? NO_DRAFT), ...changes },
    }));

  const problemOf = (permission: string): string | null => {
    const draft = drafts[permission] ?? NO_DRAFT;
    if (!draft.on) return null;
    if (draft.note.trim().length > RULES.grantNoteMax) {
      return `The note has at most ${RULES.grantNoteMax} characters.`;
    }
    if (draft.day === "") return null;
    if (!DAY_PATTERN.test(draft.day)) return "Choose a day, or leave it empty.";
    const before = kept.get(permission)?.expiresAt;
    const unchanged = before ? berlinDay(before) === draft.day : false;
    if (!unchanged && draft.day < today) return "Choose today or a later day.";
    return null;
  };

  const chosen = permissions.filter(
    (permission) => (drafts[permission] ?? NO_DRAFT).on,
  );
  const invalid =
    permissions.some((permission) => problemOf(permission) !== null) ||
    chosen.length > RULES.grantsMax;

  const save = useMutation({
    mutationFn: () => {
      const grants: AccountingGrantInput[] = [];
      for (const permission of chosen) {
        const draft = drafts[permission] ?? NO_DRAFT;
        const entry: AccountingGrantInput = { permission };
        const expiresAt = expiryOf(draft.day, kept.get(permission)?.expiresAt);
        if (expiresAt) entry.expiresAt = expiresAt;
        const note = draft.note.trim();
        if (note !== "") entry.note = note;
        grants.push(entry);
      }
      return api.accounting.access.setGrants(adviser.id, { grants });
    },
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: () => {
      notify.success(
        `Permissions of ${adviser.name} saved`,
        "They count at once.",
      );
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="lg">
        <DialogHeader
          title={`Permissions of ${adviser.name}`}
          description="Tick what this tax adviser may change. What is not ticked is taken back at once."
        />
        <DialogBody>
          {permissions.length === 0 ? (
            <Alert tone="info">
              The API lists no permission that can be granted.
            </Alert>
          ) : (
            <ul className="glass-inset divide-y divide-line overflow-hidden rounded-lg">
              {permissions.map((permission) => {
                const draft = drafts[permission] ?? NO_DRAFT;
                const words = permissionText(permission);
                const boxId = `${id}-${permission}`;
                const problem = problemOf(permission);
                return (
                  <li
                    key={permission}
                    className="flex flex-col gap-2.5 px-3.5 py-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <Checkbox
                        id={boxId}
                        className="mt-0.5"
                        checked={draft.on}
                        onCheckedChange={(checked) =>
                          change(permission, { on: checked === true })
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
                    {draft.on ? (
                      <div className="grid gap-3 pl-6.5 sm:grid-cols-[11rem_1fr]">
                        <div className="flex flex-col gap-1">
                          <label
                            htmlFor={`${boxId}-day`}
                            className="text-xs font-medium text-ink-subtle"
                          >
                            Ends on (optional)
                          </label>
                          <Input
                            id={`${boxId}-day`}
                            type="date"
                            min={today}
                            value={draft.day}
                            onChange={(event) =>
                              change(permission, { day: event.target.value })
                            }
                            aria-invalid={problem ? true : undefined}
                            className="h-8 text-13 tabular"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label
                            htmlFor={`${boxId}-note`}
                            className="text-xs font-medium text-ink-subtle"
                          >
                            Note (optional)
                          </label>
                          <Input
                            id={`${boxId}-note`}
                            value={draft.note}
                            onChange={(event) =>
                              change(permission, { note: event.target.value })
                            }
                            aria-invalid={problem ? true : undefined}
                            className="h-8 text-13"
                          />
                        </div>
                        {problem ? (
                          <p className="text-13 text-danger-fg sm:col-span-2">
                            {problem}
                          </p>
                        ) : (
                          <p className="text-xs text-ink-subtle sm:col-span-2">
                            {draft.day === ""
                              ? "No end: it counts until you take it back."
                              : "It ends with that day, German time."}
                          </p>
                        )}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {chosen.length > RULES.grantsMax ? (
            <p className="text-13 text-danger-fg">
              At most {RULES.grantsMax} permissions in one save.
            </p>
          ) : null}
          <ChangeProblems error={save.error} />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <AccountingAction
            permission="accounting.access"
            variant="primary"
            loading={save.isPending}
            disabled={invalid}
            onClick={() => save.mutate()}
          >
            Save permissions
          </AccountingAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GrantRows({
  adviser,
  onRevoke,
}: {
  adviser: AccountingAdviser;
  onRevoke: (grant: AccountingGrant) => void;
}) {
  const caption = `What ${adviser.name} may change`;
  return (
    <ScrollX label={caption}>
      <table className="w-full min-w-[44rem] text-13">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
            <th scope="col" className="py-2 pr-3">
              Permission
            </th>
            <th scope="col" className="py-2 pr-3">
              Allowed
            </th>
            <th scope="col" className="py-2 pr-3">
              Until
            </th>
            <th scope="col" className="py-2 pr-3">
              Note
            </th>
            <th scope="col" className="py-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {adviser.grants.map((grant) => {
            const words = permissionText(grant.permission);
            return (
              <tr key={grant.permission} className="align-top">
                <td className="py-2 pr-3 text-ink">
                  {words.label}
                  {words.allows ? (
                    <span className="block text-xs text-ink-subtle">
                      {words.allows}
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pr-3 whitespace-nowrap tabular">
                  {moment(grant.grantedAt)}
                  <span className="block text-xs text-ink-subtle">
                    <AllowedBy id={grant.grantedBy} />
                  </span>
                </td>
                <td className="py-2 pr-3 whitespace-nowrap tabular">
                  {grant.expiresAt
                    ? moment(grant.expiresAt)
                    : "Until taken back"}
                </td>
                <td className="py-2 pr-3 text-ink-muted">{text(grant.note)}</td>
                <td className="py-2 text-right">
                  <AccountingAction
                    permission="accounting.access"
                    quiet
                    size="sm"
                    variant="ghost"
                    onClick={() => onRevoke(grant)}
                    aria-label={`Take back: ${words.label}, ${adviser.name}`}
                  >
                    Take back
                  </AccountingAction>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollX>
  );
}

function AdviserCard({
  adviser,
  always,
  onEdit,
  onRevoke,
}: {
  adviser: AccountingAdviser;
  always: AccountingAccessOverview["always"];
  onEdit: () => void;
  onRevoke: (grant: AccountingGrant) => void;
}) {
  return (
    <Card>
      <CardHeader
        title={adviser.name}
        description={adviser.email}
        actions={
          <>
            <StatusBadge kind="admin" value={adviser.status} />
            <AccountingAction
              permission="accounting.access"
              size="sm"
              onClick={onEdit}
              aria-label={`Change the permissions of ${adviser.name}`}
            >
              Change permissions
            </AccountingAction>
          </>
        }
      />
      <CardBody className="flex flex-col gap-4">
        <dl className="grid gap-4 sm:grid-cols-3">
          <Fact label="Last sign-in">{moment(adviser.lastLoginAt)}</Fact>
          <Fact label="Authenticator">
            {adviser.mfaEnabled ? (
              <Badge tone="success">Set up</Badge>
            ) : (
              <Badge tone="attention">Not set up</Badge>
            )}
          </Fact>
          <Fact label="Always allowed">
            {always.length > 0
              ? always
                  .map((permission) => permissionText(permission).label)
                  .join(", ")
              : "–"}
          </Fact>
        </dl>
        {adviser.grants.length === 0 ? (
          <p className="text-13 text-ink-muted">
            Nothing more is allowed: this tax adviser changes nothing in the
            books.
          </p>
        ) : (
          <GrantRows adviser={adviser} onRevoke={onRevoke} />
        )}
      </CardBody>
    </Card>
  );
}

/**
 * The tax advisers the API lists, and what the owner allowed each
 * (`GET access`). Rendered only for someone with `accounting.access`.
 */
export function AdvisersTab() {
  const overview = useAccessOverview(true);
  const [editing, setEditing] = useState<AccountingAdviser | null>(null);
  const [revoking, setRevoking] = useState<{
    adviser: AccountingAdviser;
    grant: AccountingGrant;
  } | null>(null);

  const revoke = useMutation({
    mutationFn: (target: {
      adminId: Id;
      permission: AccountingGrantablePermission;
    }) => api.accounting.access.revokeGrant(target.adminId, target.permission),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: () => notify.success("Permission taken back"),
  });

  return (
    <>
      <Loaded query={overview} label="Loading the tax advisers">
        {(data) => (
          <div className="flex flex-col gap-6">
            <p className="max-w-3xl text-13 text-ink-muted">
              A tax adviser is added under{" "}
              <Link
                href={routes.team}
                className="font-medium text-link hover:underline"
              >
                Settings, Team
              </Link>{" "}
              as an admin user with the role {data.role.name}. Such an account
              opens Tax & Accounting and nothing else of the panel.
            </p>
            {data.advisers.length === 0 ? (
              <Card>
                <EmptyState icon={<Users />} title="No tax adviser yet">
                  Once an admin user has the role {data.role.name}, they appear
                  here and you decide what they may change.
                </EmptyState>
              </Card>
            ) : (
              data.advisers.map((adviser) => (
                <AdviserCard
                  key={adviser.id}
                  adviser={adviser}
                  always={data.always}
                  onEdit={() => setEditing(adviser)}
                  onRevoke={(grant) => setRevoking({ adviser, grant })}
                />
              ))
            )}
          </div>
        )}
      </Loaded>

      {editing ? (
        <GrantsDialog
          key={editing.id}
          adviser={editing}
          grantable={overview.data?.grantable ?? []}
          onClose={() => setEditing(null)}
        />
      ) : null}

      <ConfirmDialog
        key={
          revoking
            ? `${revoking.adviser.id}-${revoking.grant.permission}`
            : "none"
        }
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
        title="Take this permission back?"
        description="It ends at once. The tax adviser can ask for it again."
        facts={
          revoking
            ? [
                { label: "Tax adviser", value: revoking.adviser.name },
                {
                  label: "Permission",
                  value: permissionText(revoking.grant.permission).label,
                },
              ]
            : []
        }
        confirmLabel="Take back"
        tone="danger"
        onConfirm={() =>
          revoking
            ? revoke.mutateAsync({
                adminId: revoking.adviser.id,
                permission: revoking.grant.permission,
              })
            : undefined
        }
      />
    </>
  );
}
