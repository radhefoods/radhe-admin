"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Plus,
  Tags,
} from "lucide-react";
import { Fragment, useState } from "react";
import { SectionTitle } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScrollX } from "@/components/ui/scroll-x";
import { Card, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_CATEGORY_RULES,
  type AccountingCategory,
  type AccountingSubcategory,
  type AccountingSubcategoryUpdate,
  type Id,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { AccountingAction } from "../shared/access";
import { rate, readable, text } from "../shared/format";
import { Loaded } from "../shared/parts";
import { CategoryDialog, type CategoryEdit } from "./category-dialog";
import { EntryDialog, type EntryValues } from "./entry-dialog";

const RULES = ACCOUNTING_CATEGORY_RULES;

const SYSTEM_BLOCK =
  "The books file under this category by themselves, so it cannot be deleted. It can be renamed and switched off.";

interface SubTarget {
  category: AccountingCategory;
  /** `null`: a new subcategory of the category. */
  subcategory: AccountingSubcategory | null;
}

function ActiveBadge({ active }: { active: boolean }) {
  return active ? (
    <Badge tone="success">Active</Badge>
  ) : (
    <Badge tone="neutral">Switched off</Badge>
  );
}

function Subcategories({
  category,
  busy,
  onAdd,
  onEdit,
  onToggle,
  onDelete,
}: {
  category: AccountingCategory;
  /** The id of the subcategory a switch is on its way for. */
  busy: Id | null;
  onAdd: () => void;
  onEdit: (subcategory: AccountingSubcategory) => void;
  onToggle: (subcategory: AccountingSubcategory) => void;
  onDelete: (subcategory: AccountingSubcategory) => void;
}) {
  return (
    <div className="glass-inset flex flex-col gap-2 rounded-lg px-3.5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-ink-subtle">
          Subcategories of {category.name}
        </p>
        <AccountingAction
          permission="accounting.categories_create"
          quiet
          size="sm"
          icon={<Plus aria-hidden="true" />}
          onClick={onAdd}
          aria-label={`Add a subcategory to ${category.name}`}
        >
          Add subcategory
        </AccountingAction>
      </div>
      {category.subcategories.length === 0 ? (
        <p className="text-13 text-ink-muted">
          None yet. A subcategory splits the records of a category further.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {category.subcategories.map((subcategory) => (
            <li
              key={subcategory.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-13 font-medium text-ink">
                  {subcategory.name}
                </span>
                <span className="text-13 text-ink-muted tabular">
                  {subcategory.accountCode
                    ? `Account ${subcategory.accountCode}`
                    : "Account of the category"}
                </span>
                <ActiveBadge active={subcategory.active} />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <AccountingAction
                  permission="accounting.categories_edit"
                  quiet
                  size="sm"
                  variant="ghost"
                  onClick={() => onEdit(subcategory)}
                  aria-label={`Edit the subcategory ${subcategory.name}`}
                >
                  Edit
                </AccountingAction>
                <AccountingAction
                  permission="accounting.categories_deactivate"
                  quiet
                  size="sm"
                  variant="ghost"
                  loading={busy === subcategory.id}
                  onClick={() => onToggle(subcategory)}
                  aria-label={`${subcategory.active ? "Switch off" : "Switch on"} the subcategory ${subcategory.name}`}
                >
                  {subcategory.active ? "Switch off" : "Switch on"}
                </AccountingAction>
                <AccountingAction
                  permission="accounting.categories_delete"
                  quiet
                  size="sm"
                  variant="ghost"
                  onClick={() => onDelete(subcategory)}
                  aria-label={`Delete the subcategory ${subcategory.name}`}
                >
                  Delete
                </AccountingAction>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The cost categories in the owner's order (`GET categories`), each with
 * its subcategories. Every button follows the permission of its route.
 */
export function CategoriesTab() {
  const categories = useQuery({
    queryKey: queryKeys.accounting.part("categories", {}),
    queryFn: ({ signal }) => api.accounting.categories.list({}, signal),
  });
  const [edit, setEdit] = useState<CategoryEdit | null>(null);
  const [deleting, setDeleting] = useState<AccountingCategory | null>(null);
  const [open, setOpen] = useState<ReadonlySet<Id>>(() => new Set<Id>());
  const [sub, setSub] = useState<SubTarget | null>(null);
  const [subDeleting, setSubDeleting] = useState<{
    category: AccountingCategory;
    subcategory: AccountingSubcategory;
  } | null>(null);

  const reorder = useMutation({
    mutationFn: (ids: Id[]) => api.accounting.categories.reorder({ ids }),
    meta: { invalidates: invalidation.accounting },
  });
  const toggle = useMutation({
    mutationFn: (target: { id: Id; activate: boolean }) =>
      target.activate
        ? api.accounting.categories.activate(target.id)
        : api.accounting.categories.deactivate(target.id),
    meta: { invalidates: invalidation.accounting },
    onSuccess: ({ category }) =>
      notify.success(
        category.active
          ? `${category.name} takes new records again`
          : `${category.name} switched off`,
        category.active
          ? undefined
          : "It takes no new records; its records keep counting.",
      ),
  });
  const remove = useMutation({
    mutationFn: (id: Id) => api.accounting.categories.remove(id),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: () => notify.success("Category deleted"),
  });

  const subCreate = useMutation({
    mutationFn: (target: { categoryId: Id; name: string }) =>
      api.accounting.categories.subcategories.create(target.categoryId, {
        name: target.name,
      }),
    meta: { invalidates: invalidation.accounting, silent: true },
  });
  const subUpdate = useMutation({
    mutationFn: (target: {
      categoryId: Id;
      subcategoryId: Id;
      input: AccountingSubcategoryUpdate;
    }) =>
      api.accounting.categories.subcategories.update(
        target.categoryId,
        target.subcategoryId,
        target.input,
      ),
    meta: { invalidates: invalidation.accounting, silent: true },
  });
  const subToggle = useMutation({
    mutationFn: (target: {
      categoryId: Id;
      subcategoryId: Id;
      activate: boolean;
    }) =>
      target.activate
        ? api.accounting.categories.subcategories.activate(
            target.categoryId,
            target.subcategoryId,
          )
        : api.accounting.categories.subcategories.deactivate(
            target.categoryId,
            target.subcategoryId,
          ),
    meta: { invalidates: invalidation.accounting },
    onSuccess: (_result, target) =>
      notify.success(
        target.activate
          ? "Subcategory switched on"
          : "Subcategory switched off",
      ),
  });
  const subRemove = useMutation({
    mutationFn: (target: { categoryId: Id; subcategoryId: Id }) =>
      api.accounting.categories.subcategories.remove(
        target.categoryId,
        target.subcategoryId,
      ),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: () => notify.success("Subcategory deleted"),
  });

  const toggleOpen = (id: Id) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Sends the whole list with one category moved one place (`PUT categories/order`). */
  const move = (
    items: readonly AccountingCategory[],
    index: number,
    by: 1 | -1,
  ) => {
    const ids = items.map((category) => category.id);
    const here = ids[index];
    const there = ids[index + by];
    if (here === undefined || there === undefined) return;
    ids[index] = there;
    ids[index + by] = here;
    reorder.mutate(ids);
  };

  const saveSub = async (target: SubTarget, values: EntryValues) => {
    if (!target.subcategory) {
      await subCreate.mutateAsync({
        categoryId: target.category.id,
        name: values.name,
      });
      notify.success(`${values.name} added to ${target.category.name}`);
      return;
    }
    const before = target.subcategory;
    const input: AccountingSubcategoryUpdate = {};
    if (values.name !== before.name) input.name = values.name;
    if (values.accountCode !== before.accountCode) {
      input.accountCode = values.accountCode;
    }
    if (values.sortOrder !== null && values.sortOrder !== before.sortOrder) {
      input.sortOrder = values.sortOrder;
    }
    if (Object.keys(input).length === 0) {
      notify.info("Nothing changed");
      return;
    }
    await subUpdate.mutateAsync({
      categoryId: target.category.id,
      subcategoryId: before.id,
      input,
    });
    notify.success(`${values.name} saved`);
  };

  const subBusy =
    subToggle.isPending && subToggle.variables
      ? subToggle.variables.subcategoryId
      : null;

  return (
    <div className="flex flex-col gap-4">
      <SectionTitle
        description="Every cost belongs to a category, and its classification decides where the amounts count. A new category shows on every screen and in every report as soon as something is booked under it."
        actions={
          <AccountingAction
            permission="accounting.categories_create"
            variant="primary"
            icon={<Plus aria-hidden="true" />}
            onClick={() => setEdit({ mode: "new" })}
          >
            New category
          </AccountingAction>
        }
      >
        Categories
      </SectionTitle>

      <Loaded query={categories} label="Loading the categories">
        {(data) =>
          data.items.length === 0 ? (
            <Card>
              <EmptyState icon={<Tags />} title="No categories">
                The API lists none. Create one to file documents and records
                under it.
              </EmptyState>
            </Card>
          ) : (
            <Card
              className={cn(
                reorder.isPending && "opacity-60 transition-opacity",
              )}
            >
              <ScrollX label="The cost categories in their order">
                <table className="w-full min-w-[62rem] text-13">
                  <caption className="sr-only">
                    The cost categories in their order
                  </caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                      <th scope="col" className="px-3 py-2.5">
                        Order
                      </th>
                      <th scope="col" className="px-3 py-2.5">
                        Category
                      </th>
                      <th scope="col" className="px-3 py-2.5">
                        Classification
                      </th>
                      <th scope="col" className="px-3 py-2.5">
                        Usual VAT
                      </th>
                      <th scope="col" className="px-3 py-2.5">
                        Account
                      </th>
                      <th scope="col" className="px-3 py-2.5">
                        State
                      </th>
                      <th scope="col" className="px-3 py-2.5">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.items.map((category, index) => {
                      const shown = open.has(category.id);
                      const panelId = `subcategories-${category.id}`;
                      return (
                        <Fragment key={category.id}>
                          <tr className="align-top">
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span className="inline-flex items-center gap-0.5">
                                <AccountingAction
                                  permission="accounting.categories_edit"
                                  quiet
                                  size="icon-sm"
                                  variant="ghost"
                                  disabled={index === 0 || reorder.isPending}
                                  onClick={() => move(data.items, index, -1)}
                                  aria-label={`Move ${category.name} up`}
                                >
                                  <ArrowUp aria-hidden="true" />
                                </AccountingAction>
                                <AccountingAction
                                  permission="accounting.categories_edit"
                                  quiet
                                  size="icon-sm"
                                  variant="ghost"
                                  disabled={
                                    index === data.items.length - 1 ||
                                    reorder.isPending
                                  }
                                  onClick={() => move(data.items, index, 1)}
                                  aria-label={`Move ${category.name} down`}
                                >
                                  <ArrowDown aria-hidden="true" />
                                </AccountingAction>
                              </span>
                            </td>
                            <td className="max-w-80 px-3 py-2.5">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-ink">
                                  {category.name}
                                </span>
                                {category.system ? (
                                  <Badge tone="planned" dot={false}>
                                    System
                                  </Badge>
                                ) : null}
                                {category.custom ? (
                                  <Badge dot={false}>Custom</Badge>
                                ) : null}
                              </span>
                              {category.description ? (
                                <span className="mt-0.5 block text-xs text-ink-subtle">
                                  {category.description}
                                </span>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => toggleOpen(category.id)}
                                aria-expanded={shown}
                                aria-controls={panelId}
                                className="mt-1 inline-flex items-center gap-1 rounded-sm text-xs text-link hover:underline"
                              >
                                {shown ? (
                                  <ChevronDown
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                ) : (
                                  <ChevronRight
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                )}
                                {category.subcategories.length === 1
                                  ? "1 subcategory"
                                  : `${category.subcategories.length} subcategories`}
                              </button>
                            </td>
                            <td className="px-3 py-2.5">
                              {readable(category.classification)}
                              <span className="block text-xs text-ink-subtle">
                                {category.sections.length > 0
                                  ? `Shows in: ${category.sections.map((section) => readable(section)).join(", ")}`
                                  : "Shows in no section"}
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              {readable(category.defaultTreatment)}
                              <span className="block text-xs text-ink-subtle tabular">
                                {category.defaultVatRate === null
                                  ? "No rate assumed"
                                  : rate(category.defaultVatRate)}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap tabular">
                              {text(category.accountCode)}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <ActiveBadge active={category.active} />
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <span className="inline-flex items-center gap-1">
                                <AccountingAction
                                  permission="accounting.categories_edit"
                                  quiet
                                  size="sm"
                                  variant="ghost"
                                  onClick={() =>
                                    setEdit({ mode: "edit", category })
                                  }
                                  aria-label={`Edit ${category.name}`}
                                >
                                  Edit
                                </AccountingAction>
                                <AccountingAction
                                  permission="accounting.categories_deactivate"
                                  quiet
                                  size="sm"
                                  variant="ghost"
                                  loading={
                                    toggle.isPending &&
                                    toggle.variables?.id === category.id
                                  }
                                  onClick={() =>
                                    toggle.mutate({
                                      id: category.id,
                                      activate: !category.active,
                                    })
                                  }
                                  aria-label={`${category.active ? "Deactivate" : "Activate"} ${category.name}`}
                                >
                                  {category.active ? "Deactivate" : "Activate"}
                                </AccountingAction>
                                <AccountingAction
                                  permission="accounting.categories_delete"
                                  quiet
                                  size="sm"
                                  variant="ghost"
                                  blocked={
                                    category.system ? SYSTEM_BLOCK : null
                                  }
                                  onClick={() => setDeleting(category)}
                                  aria-label={`Delete ${category.name}`}
                                >
                                  Delete
                                </AccountingAction>
                              </span>
                            </td>
                          </tr>
                          {shown ? (
                            <tr id={panelId}>
                              <td colSpan={7} className="px-3 pt-0 pb-3">
                                <Subcategories
                                  category={category}
                                  busy={subBusy}
                                  onAdd={() =>
                                    setSub({ category, subcategory: null })
                                  }
                                  onEdit={(subcategory) =>
                                    setSub({ category, subcategory })
                                  }
                                  onToggle={(subcategory) =>
                                    subToggle.mutate({
                                      categoryId: category.id,
                                      subcategoryId: subcategory.id,
                                      activate: !subcategory.active,
                                    })
                                  }
                                  onDelete={(subcategory) =>
                                    setSubDeleting({ category, subcategory })
                                  }
                                />
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </ScrollX>
            </Card>
          )
        }
      </Loaded>

      {edit && categories.data ? (
        <CategoryDialog
          key={edit.mode === "edit" ? edit.category.id : "new"}
          edit={edit}
          options={categories.data.options}
          onClose={() => setEdit(null)}
        />
      ) : null}

      {sub ? (
        <EntryDialog
          key={sub.subcategory ? sub.subcategory.id : `new-${sub.category.id}`}
          title={
            sub.subcategory
              ? sub.subcategory.name
              : `New subcategory of ${sub.category.name}`
          }
          description={
            sub.subcategory
              ? `A subcategory of ${sub.category.name}.`
              : "It goes to the end of the subcategories of this category."
          }
          initial={
            sub.subcategory
              ? {
                  name: sub.subcategory.name,
                  accountCode: sub.subcategory.accountCode,
                  sortOrder: sub.subcategory.sortOrder,
                }
              : undefined
          }
          rules={RULES}
          withAccount={
            sub.subcategory
              ? {
                  pattern: RULES.accountCode,
                  hint: "3 to 10 digits, or empty.",
                }
              : undefined
          }
          withPlace={sub.subcategory !== null}
          permission={
            sub.subcategory
              ? "accounting.categories_edit"
              : "accounting.categories_create"
          }
          submitLabel={sub.subcategory ? "Save changes" : "Add subcategory"}
          onSubmit={(values) => saveSub(sub, values)}
          onClose={() => setSub(null)}
        />
      ) : null}

      <ConfirmDialog
        key={deleting ? `category-${deleting.id}` : "category-none"}
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next) setDeleting(null);
        }}
        title={deleting ? `Delete ${deleting.name}?` : "Delete the category?"}
        description="Only a category that was never used can be deleted. One with records is deactivated instead and keeps them in every report."
        confirmLabel="Delete category"
        tone="danger"
        onConfirm={() =>
          deleting ? remove.mutateAsync(deleting.id) : undefined
        }
        errorHelp={(error) =>
          deleting &&
          deleting.active &&
          hasErrorCode(error, "ACCOUNTING_CATEGORY_IN_USE") ? (
            <AccountingAction
              permission="accounting.categories_deactivate"
              quiet
              size="sm"
              onClick={() => {
                toggle.mutate({ id: deleting.id, activate: false });
                setDeleting(null);
              }}
            >
              Deactivate instead
            </AccountingAction>
          ) : null
        }
      />

      <ConfirmDialog
        key={
          subDeleting
            ? `subcategory-${subDeleting.subcategory.id}`
            : "subcategory-none"
        }
        open={subDeleting !== null}
        onOpenChange={(next) => {
          if (!next) setSubDeleting(null);
        }}
        title={
          subDeleting
            ? `Delete the subcategory ${subDeleting.subcategory.name}?`
            : "Delete the subcategory?"
        }
        description="Only a subcategory that was never used can be deleted. One with records is switched off instead."
        confirmLabel="Delete subcategory"
        tone="danger"
        onConfirm={() =>
          subDeleting
            ? subRemove.mutateAsync({
                categoryId: subDeleting.category.id,
                subcategoryId: subDeleting.subcategory.id,
              })
            : undefined
        }
        errorHelp={(error) =>
          subDeleting &&
          subDeleting.subcategory.active &&
          hasErrorCode(error, "ACCOUNTING_CATEGORY_IN_USE") ? (
            <AccountingAction
              permission="accounting.categories_deactivate"
              quiet
              size="sm"
              onClick={() => {
                subToggle.mutate({
                  categoryId: subDeleting.category.id,
                  subcategoryId: subDeleting.subcategory.id,
                  activate: false,
                });
                setSubDeleting(null);
              }}
            >
              Switch it off instead
            </AccountingAction>
          ) : null
        }
      />
    </div>
  );
}
