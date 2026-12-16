"use client";

import {
  ChevronDown,
  PencilLine,
  Plus,
  TextSearch,
  Trash2,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { DataTable, type Column } from "@/components/data/data-table";
import { SearchField } from "@/components/data/filter-bar";
import { PageBody, PageHeader, SectionTitle } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/controls";
import { Card, EmptyState, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { hasErrorCode } from "@/lib/api/errors";
import type { SearchSynonym } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";
import {
  useDeleteSearchSynonym,
  useReloadSearchSynonyms,
  useSearchSynonyms,
  useUpdateSearchSynonym,
} from "./queries";
import { SynonymDialog, shopFollows, type SynonymEdit } from "./synonym-dialog";
import { matchingGroups } from "./synonym-schema";

/** The names of one group, each as a chip. */
function NameChips({ terms, label }: { terms: string[]; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1.5">
      {terms.map((term) => (
        <li
          key={term}
          className="inline-flex min-h-6 max-w-full items-center rounded-sm bg-neutral-bg px-2 text-13 font-medium text-neutral-fg"
        >
          <span className="truncate">{term}</span>
        </li>
      ))}
    </ul>
  );
}

/** How a group is called in a sentence: its first names. */
function groupLabel(group: { terms: string[] }): string {
  const [first = "", second] = group.terms;
  return second ? `${first}, ${second}` : first;
}

interface Actions {
  manage: boolean;
  edit: (group: SearchSynonym) => void;
  remove: (group: SearchSynonym) => void;
  switchTo: (group: SearchSynonym, active: boolean) => void;
}

function columnsFor(actions: Actions): Column<SearchSynonym>[] {
  const columns: Column<SearchSynonym>[] = [
    {
      id: "names",
      header: "Names",
      cell: ({ row }) => (
        <NameChips
          terms={row.original.terms}
          label={`Names of the group ${groupLabel(row.original)}`}
        />
      ),
      meta: { skeleton: "w-56", className: "min-w-56" },
    },
    {
      id: "note",
      header: "Note",
      cell: ({ row }) =>
        row.original.note ? (
          <span className="text-ink-muted">{row.original.note}</span>
        ) : (
          <span className="text-ink-subtle">No note</span>
        ),
      meta: { skeleton: "w-40", className: "max-w-72" },
    },
    {
      id: "active",
      header: "Active",
      cell: ({ row }) => (
        <label className="flex items-center gap-2 text-13 text-ink-muted">
          <Switch
            checked={row.original.isActive}
            disabled={!actions.manage}
            aria-label={`The group ${groupLabel(row.original)} is active`}
            onCheckedChange={(checked) =>
              actions.switchTo(row.original, checked)
            }
          />
          <span aria-hidden="true">{row.original.isActive ? "On" : "Off"}</span>
        </label>
      ),
      meta: { skeleton: "w-12" },
    },
  ];
  if (!actions.manage) return columns;
  return [
    ...columns,
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            icon={<PencilLine />}
            aria-label={`Edit the group ${groupLabel(row.original)}`}
            onClick={() => actions.edit(row.original)}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<Trash2 />}
            aria-label={`Delete the group ${groupLabel(row.original)}`}
            onClick={() => actions.remove(row.original)}
          >
            Delete
          </Button>
        </div>
      ),
      meta: { align: "right", skeleton: "w-28" },
    },
  ];
}

/**
 * Search synonyms (38): the groups of names the search of the shop treats
 * as one. The admin keeps own groups; the ones that come with the API are
 * shown to read. The filter narrows both lists in the browser.
 */
export function SynonymsView() {
  const manage = useCan()("catalog.manage");
  const synonyms = useSearchSynonyms();
  const update = useUpdateSearchSynonym();
  const remove = useDeleteSearchSynonym();
  const reload = useReloadSearchSynonyms();

  const [edit, setEdit] = useState<SynonymEdit | null>(null);
  const [deleting, setDeleting] = useState<SearchSynonym | null>(null);
  const [filter, setFilter] = useState("");
  const [builtInOpen, setBuiltInOpen] = useState(false);

  const items = synonyms.data?.items;
  const builtIn = synonyms.data?.builtIn;
  const filtering = filter.trim() !== "";
  const shownItems = useMemo(
    () => (items ? matchingGroups(items, filter) : undefined),
    [items, filter],
  );
  const shownBuiltIn = useMemo(
    () => matchingGroups(builtIn ?? [], filter),
    [builtIn, filter],
  );

  const { mutate: switchGroup } = update;

  /** The API said the group is gone: say so and show what is left. */
  const gone = useCallback(
    (error: unknown): boolean => {
      if (!hasErrorCode(error, "SEARCH_SYNONYM_NOT_FOUND")) return false;
      notify.error(error);
      void reload();
      return true;
    },
    [reload],
  );

  const columns = useMemo(
    () =>
      columnsFor({
        manage,
        edit: (group) => setEdit({ mode: "edit", group }),
        remove: (group) => setDeleting(group),
        switchTo: (group, active) =>
          switchGroup(
            { id: group.id, isActive: active },
            {
              onSuccess: (saved) =>
                notify.success(
                  saved.isActive ? "Group switched on" : "Group switched off",
                  saved.isActive
                    ? shopFollows(saved)
                    : "The shop stops finding by it within about ten seconds.",
                ),
              onError: (error) => {
                if (!gone(error)) notify.error(error);
              },
            },
          ),
      }),
    [manage, switchGroup, gone],
  );

  // The built-in list opens by its button, and by itself while a name is
  // typed into the filter: that is how an admin looks a name up.
  const builtInShown = builtInOpen || filtering;
  const builtInTotal = builtIn?.length ?? 0;

  return (
    <RequirePermission permission="catalog.read">
      <PageHeader
        title="Search synonyms"
        description={
          <>
            A search for one name of a group also finds products that carry
            another name of it. Spelling mistakes and spellings that sound the
            same (jeera, jira, zeera) are understood without a group.
            <span className="mt-1 block text-13 text-ink-subtle">
              For a single product, use its field &apos;Search keywords&apos;
              instead.
            </span>
          </>
        }
        actions={
          <ActionButton
            permission="catalog.manage"
            variant="primary"
            icon={<Plus />}
            onClick={() => setEdit({ mode: "new" })}
          >
            Add group
          </ActionButton>
        }
      />
      <PageBody className="gap-6">
        <SearchField
          value={filter}
          onChange={setFilter}
          label="Filter both lists by a name"
          placeholder="Filter by a name"
        />

        <section aria-label="Your groups" className="flex flex-col gap-3">
          <SectionTitle
            description={
              shownItems && filtering
                ? `${shownItems.length} of ${plural(items?.length ?? 0, "group")} with this name.`
                : "The newest first. A group that is switched off stays here and the search does not use it."
            }
          >
            Your groups
          </SectionTitle>
          <DataTable
            caption="Your groups"
            columns={columns}
            data={shownItems}
            getRowId={(group) => group.id}
            refreshing={synonyms.isFetching && items !== undefined}
            error={synonyms.error}
            onRetry={() => void synonyms.refetch()}
            empty={
              filtering && (items?.length ?? 0) > 0 ? (
                <EmptyState
                  icon={<TextSearch />}
                  title="No group with this name"
                >
                  None of your groups has a name with this text.
                </EmptyState>
              ) : (
                <EmptyState icon={<TextSearch />} title="No groups yet">
                  The built-in groups below are always active.
                </EmptyState>
              )
            }
          />
        </section>

        <section aria-label="Built-in groups" className="flex flex-col gap-3">
          <SectionTitle
            description="They come with the shop's search and are always active. They cannot be changed here."
            actions={
              builtIn === undefined ? null : filtering ? (
                <span className="text-13 text-ink-muted tabular">
                  {shownBuiltIn.length} of {builtInTotal} with this name
                </span>
              ) : (
                <Button
                  size="sm"
                  aria-expanded={builtInOpen}
                  aria-controls="built-in-groups"
                  icon={
                    <ChevronDown
                      className={cn(
                        "transition-transform duration-150",
                        builtInOpen && "rotate-180",
                      )}
                    />
                  }
                  onClick={() => setBuiltInOpen((open) => !open)}
                >
                  {builtInOpen
                    ? "Hide the built-in groups"
                    : `Show ${plural(builtInTotal, "built-in group")}`}
                </Button>
              )
            }
          >
            Built-in groups
          </SectionTitle>
          {builtIn === undefined ? (
            synonyms.error ? null : (
              <Skeleton className="h-10 rounded-lg" />
            )
          ) : builtInShown ? (
            <Card id="built-in-groups">
              {shownBuiltIn.length === 0 ? (
                <p className="px-4 py-3 text-13 text-ink-subtle">
                  No built-in group has a name with this text.
                </p>
              ) : (
                <ul aria-label="Built-in groups">
                  {shownBuiltIn.map((group, index) => (
                    <li
                      key={group.terms.join("|")}
                      className={cn(
                        "px-4 py-2.5",
                        index > 0 && "border-t border-line",
                      )}
                    >
                      <NameChips
                        terms={group.terms}
                        label={`Names of the built-in group ${groupLabel(group)}`}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}
        </section>
      </PageBody>

      <SynonymDialog
        edit={edit}
        builtIn={builtIn ?? []}
        onClose={() => setEdit(null)}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title="Delete this group?"
        description={
          deleting
            ? `The group with ${deleting.terms.join(", ")} is removed for good.${deleting.isActive ? " The shop stops finding by it within about ten seconds." : ""}`
            : undefined
        }
        confirmLabel="Delete the group"
        cancelLabel="Keep it"
        tone="danger"
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
            notify.success("Group deleted");
          } catch (error) {
            // Gone already: the dialog closes and the list is loaded again.
            if (!gone(error)) throw error;
          }
        }}
      />
    </RequirePermission>
  );
}
