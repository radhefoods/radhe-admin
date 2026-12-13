"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_OPTION_LISTS,
  ACCOUNTING_OPTION_RULES,
  type AccountingOption,
  type AccountingOptionList,
  type AccountingOptionUpdate,
  type Id,
} from "@/lib/api/types";
import { AccountingAction } from "../shared/access";
import { Loaded } from "../shared/parts";
import { EntryDialog, type EntryValues } from "./entry-dialog";

const RULES = ACCOUNTING_OPTION_RULES;

const LIST_TITLE: Record<AccountingOptionList, string> = {
  marketing_channel: "Marketing channels",
  payment_method: "Payment methods",
};

const LIST_HINT: Record<AccountingOptionList, string> = {
  marketing_channel:
    "Where a campaign runs. A campaign and the marketing figures choose from this list.",
  payment_method:
    "How a money movement was paid. The form of a movement chooses from this list.",
};

/**
 * One list the owner keeps (`GET options/{list}`): its entries in their
 * order, switched-off ones included, with add, rename, switch and remove.
 */
function OptionList({
  list,
  quiet,
}: {
  list: AccountingOptionList;
  /** "Request permission" is offered once on the screen, on the first list. */
  quiet: boolean;
}) {
  const title = LIST_TITLE[list];
  const options = useQuery({
    queryKey: queryKeys.accounting.part("options", list),
    queryFn: ({ signal }) => api.accounting.options.list(list, signal),
  });
  // `"new"`: the form of a new entry.
  const [editing, setEditing] = useState<AccountingOption | "new" | null>(null);
  const [removing, setRemoving] = useState<AccountingOption | null>(null);

  const create = useMutation({
    mutationFn: (name: string) => api.accounting.options.create(list, { name }),
    meta: { invalidates: invalidation.accounting, silent: true },
  });
  const update = useMutation({
    mutationFn: (target: { id: Id; input: AccountingOptionUpdate }) =>
      api.accounting.options.update(list, target.id, target.input),
    meta: { invalidates: invalidation.accounting, silent: true },
  });
  const toggle = useMutation({
    mutationFn: (target: { id: Id; active: boolean }) =>
      api.accounting.options.update(list, target.id, {
        active: target.active,
      }),
    meta: { invalidates: invalidation.accounting },
    onSuccess: ({ option }) =>
      notify.success(
        option.active
          ? `${option.name} switched on`
          : `${option.name} switched off`,
        option.active
          ? undefined
          : "It is no longer a choice for a new record; what uses it keeps it.",
      ),
  });
  const remove = useMutation({
    mutationFn: (id: Id) => api.accounting.options.remove(list, id),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: () => notify.success("Entry removed"),
  });

  const save = async (values: EntryValues) => {
    if (editing === "new" || editing === null) {
      await create.mutateAsync(values.name);
      notify.success(`${values.name} added`);
      return;
    }
    const input: AccountingOptionUpdate = {};
    if (values.name !== editing.name) input.name = values.name;
    if (values.sortOrder !== null && values.sortOrder !== editing.sortOrder) {
      input.sortOrder = values.sortOrder;
    }
    if (Object.keys(input).length === 0) {
      notify.info("Nothing changed");
      return;
    }
    await update.mutateAsync({ id: editing.id, input });
    notify.success(`${values.name} saved`);
  };

  return (
    <Card>
      <CardHeader
        title={title}
        description={LIST_HINT[list]}
        actions={
          <AccountingAction
            permission="accounting.settings"
            quiet={quiet}
            size="sm"
            icon={<Plus aria-hidden="true" />}
            onClick={() => setEditing("new")}
            aria-label={`Add an entry to ${title}`}
          >
            Add
          </AccountingAction>
        }
      />
      <CardBody>
        <Loaded query={options} label={`Loading ${title.toLowerCase()}`}>
          {(data) =>
            data.items.length === 0 ? (
              <p className="text-13 text-ink-muted">
                The list is empty. Add its first entry.
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {data.items.map((option) => (
                  <li
                    key={option.id}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-sm font-medium text-ink">
                        {option.name}
                      </span>
                      {option.active ? (
                        <Badge tone="success">Active</Badge>
                      ) : (
                        <Badge tone="neutral">Switched off</Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <AccountingAction
                        permission="accounting.settings"
                        quiet
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing(option)}
                        aria-label={`Rename ${option.name}`}
                      >
                        Rename
                      </AccountingAction>
                      <AccountingAction
                        permission="accounting.settings"
                        quiet
                        size="sm"
                        variant="ghost"
                        loading={
                          toggle.isPending && toggle.variables?.id === option.id
                        }
                        onClick={() =>
                          toggle.mutate({
                            id: option.id,
                            active: !option.active,
                          })
                        }
                        aria-label={`${option.active ? "Switch off" : "Switch on"} ${option.name}`}
                      >
                        {option.active ? "Switch off" : "Switch on"}
                      </AccountingAction>
                      <AccountingAction
                        permission="accounting.settings"
                        quiet
                        size="sm"
                        variant="ghost"
                        onClick={() => setRemoving(option)}
                        aria-label={`Remove ${option.name}`}
                      >
                        Remove
                      </AccountingAction>
                    </div>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </CardBody>

      {editing ? (
        <EntryDialog
          key={editing === "new" ? "new" : editing.id}
          title={editing === "new" ? `New entry: ${title}` : editing.name}
          description={
            editing === "new"
              ? "It goes to the end of the list."
              : `An entry of the list ${title}.`
          }
          initial={
            editing === "new"
              ? undefined
              : { name: editing.name, sortOrder: editing.sortOrder }
          }
          rules={RULES}
          withPlace={editing !== "new"}
          permission="accounting.settings"
          submitLabel={editing === "new" ? "Add entry" : "Save changes"}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      ) : null}

      <ConfirmDialog
        key={removing ? `${list}-${removing.id}` : `${list}-none`}
        open={removing !== null}
        onOpenChange={(next) => {
          if (!next) setRemoving(null);
        }}
        title={removing ? `Remove ${removing.name}?` : "Remove the entry?"}
        description="Only an entry nothing refers to can be removed. One in use is switched off instead."
        confirmLabel="Remove entry"
        tone="danger"
        onConfirm={() =>
          removing ? remove.mutateAsync(removing.id) : undefined
        }
        errorHelp={(error) =>
          removing &&
          removing.active &&
          hasErrorCode(error, "ACCOUNTING_OPTION_IN_USE") ? (
            <AccountingAction
              permission="accounting.settings"
              quiet
              size="sm"
              onClick={() => {
                toggle.mutate({ id: removing.id, active: false });
                setRemoving(null);
              }}
            >
              Switch it off instead
            </AccountingAction>
          ) : null
        }
      />
    </Card>
  );
}

/** The lists the owner keeps besides the categories: every list the API names. */
export function ListsTab() {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      {ACCOUNTING_OPTION_LISTS.map((list, index) => (
        <OptionList key={list} list={list} quiet={index > 0} />
      ))}
    </div>
  );
}
