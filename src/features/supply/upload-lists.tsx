"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ListChecks } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Column } from "@/components/data/data-table";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import {
  SUPPLY_TASK_KINDS,
  type Id,
  type SupplyTask,
  type SupplyTaskKind,
} from "@/lib/api/types";
import { translated } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { costOrDash, formatQuantity } from "./import-labels";
import { useSetTaskStatus, useSupplyTasks } from "./import-queries";
import { UploadPriceChanges } from "./price-changes-view";
import {
  STATUS_TAB_LABEL,
  StatusCell,
  StatusList,
  statusOf,
  useStatusActions,
  type StatusTab,
} from "./status-list";

// The lists of an upload (52): its new products, the products that are
// back in stock, the products the file lacked and the rows without a
// buying price, and the supplier price changes it found as the fifth.
// Every entry is the API's, with the status a person set: nothing is kept
// here, so a list looks the same after a refresh and when the upload is
// opened again. "Mark as completed" sets the status and nothing else.

/** What a kind is called, and what its list shows beside the product and the status. */
const KINDS: Record<
  SupplyTaskKind,
  {
    tab: string;
    /** In a sentence: "new products". */
    plural: string;
    /** What is counted: "new product". */
    noun: string;
    explanation: string;
    facts: [string, (task: SupplyTask) => string][];
  }
> = {
  new_product: {
    tab: "New Products",
    plural: "new products",
    noun: "new product",
    explanation:
      "An import lists an article here when the supplier has it in stock and the shop meets it for the first time.",
    facts: [
      ["Available stock", (task) => formatQuantity(task.supplierStock)],
      ["Buying price", (task) => costOrDash(task.cost)],
    ],
  },
  back_in_stock: {
    tab: "Back in Stock",
    plural: "products back in stock",
    noun: "product back in stock",
    explanation:
      "An import lists a product here when the supplier had none of it in the file before and has it again.",
    facts: [
      ["Previous stock", (task) => formatQuantity(task.previousSupplierStock)],
      ["New stock", (task) => formatQuantity(task.supplierStock)],
      ["Buying price", (task) => costOrDash(task.cost)],
    ],
  },
  missing_product: {
    tab: "Missing Products",
    plural: "missing products",
    noun: "missing product",
    explanation:
      "An import lists a product of the shop here when it was not in the uploaded file.",
    facts: [
      ["Previous supplier stock", (task) => formatQuantity(task.supplierStock)],
      [
        "Radhe Foods stock before the import",
        (task) => formatQuantity(task.shopStock),
      ],
      ["Stock entered", (task) => formatQuantity(task.enteredStock)],
      ["Stock now", (task) => formatQuantity(task.currentStock)],
    ],
  },
  missing_buying_price: {
    tab: "Missing Buying Price",
    plural: "missing buying prices",
    noun: "missing buying price",
    explanation:
      "An import lists a row here when the supplier has the article in stock and the file states no buying price for it.",
    facts: [
      ["Available stock", (task) => formatQuantity(task.supplierStock)],
      ["Buying price entered", (task) => costOrDash(task.cost)],
      ["Buying price now", (task) => costOrDash(task.currentCost)],
    ],
  },
};

/** The product with its pack size, or what the supplier called the article. */
function taskLabel(task: SupplyTask): string {
  if (!task.productExists || !task.productName) return task.supplierName;
  const name = translated(task.productName);
  return task.packSize ? `${name}, ${task.packSize.label}` : name;
}

/**
 * The product, linked to its page; a line that still waits, linked to the
 * review list; and plain text where the line is gone.
 */
function ProductCell({ task }: { task: SupplyTask }) {
  const waits = task.lineState === "review" && task.supplierSku !== null;
  const facts = [
    task.sku,
    task.productExists
      ? task.supplierName
      : waits
        ? "Waits in the review list"
        : null,
  ].filter(Boolean);
  return (
    <span className="flex max-w-xl min-w-56 flex-col gap-0.5 whitespace-normal">
      {task.productExists && task.productId ? (
        <Link
          href={routes.product(task.productId)}
          className="font-semibold text-link hover:underline"
        >
          {taskLabel(task)}
        </Link>
      ) : waits && task.supplierSku ? (
        <Link
          href={routes.supplierReviewLine(task.supplierSku)}
          className="font-semibold text-link hover:underline"
        >
          {task.supplierName}
        </Link>
      ) : (
        <span className="font-semibold text-ink">{task.supplierName}</span>
      )}
      {facts.length > 0 ? (
        <span className="text-13 break-words text-ink-subtle">
          {facts.join(" · ")}
        </span>
      ) : null}
    </span>
  );
}

const productColumn: Column<SupplyTask> = {
  id: "product",
  header: "Product Name",
  cell: ({ row }) => <ProductCell task={row.original} />,
  meta: { skeleton: "w-64" },
};
const skuColumn: Column<SupplyTask> = {
  id: "supplierSku",
  header: "Supplier SKU",
  cell: ({ row }) => (
    <span className="tabular">{row.original.supplierSku ?? "–"}</span>
  ),
  meta: { skeleton: "w-16" },
};
const statusColumn: Column<SupplyTask> = {
  id: "status",
  header: "Status",
  cell: ({ row }) => (
    <StatusCell entry={row.original} label={taskLabel(row.original)} />
  ),
  meta: { skeleton: "w-28" },
};

/** The columns of each kind: the same on every render, so no cell is rebuilt. */
const COLUMNS = Object.fromEntries(
  SUPPLY_TASK_KINDS.map((kind) => [
    kind,
    [
      productColumn,
      skuColumn,
      ...KINDS[kind].facts.map(([header, read], index): Column<SupplyTask> => ({
        id: `fact${index}`,
        header,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular">
            {read(row.original)}
          </span>
        ),
        meta: { align: "right", skeleton: "w-12" },
      })),
      statusColumn,
    ],
  ]),
) as Record<SupplyTaskKind, Column<SupplyTask>[]>;

/** One entry on a phone: the product, its figures, the status with its control. */
function TaskCard({ task }: { task: SupplyTask }) {
  return (
    <div className="glass-card flex flex-col gap-2.5 rounded-xl p-3.5">
      <ProductCell task={task} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div className="flex flex-col">
          <dt className="text-xs text-ink-subtle">Supplier SKU</dt>
          <dd className="text-ink tabular">{task.supplierSku ?? "–"}</dd>
        </div>
        {KINDS[task.kind].facts.map(([label, read]) => (
          <div key={label} className="flex flex-col">
            <dt className="text-xs text-ink-subtle">{label}</dt>
            <dd className="text-ink tabular">{read(task)}</dd>
          </div>
        ))}
      </dl>
      <StatusCell entry={task} label={taskLabel(task)} />
    </div>
  );
}

/** One of the four lists: Pending, Completed and All, with a search and "load more". */
function TaskList({ importId, kind }: { importId: Id; kind: SupplyTaskKind }) {
  const [tab, setTab] = useState<StatusTab>("pending");
  const [q, setQ] = useState("");
  const tasks = useSupplyTasks({ importId, kind, status: statusOf(tab), q });
  const setStatus = useSetTaskStatus();
  const queryClient = useQueryClient();
  const words = KINDS[kind];
  const actions = useStatusActions({
    mutation: setStatus,
    gone: (error) => hasErrorCode(error, "SUPPLY_TASK_NOT_FOUND"),
    onGone: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.supply.tasksAll,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.supply.imports,
      });
    },
  });
  return (
    <StatusList
      tab={tab}
      onTab={setTab}
      q={q}
      onSearch={setQ}
      counts={tasks.data?.pages[0]?.counts}
      list={tasks}
      columns={COLUMNS[kind]}
      card={(task) => <TaskCard task={task} />}
      actions={actions}
      tabsLabel={`${words.tab} by status`}
      caption={(entry) =>
        `${words.tab}, ${STATUS_TAB_LABEL[entry].toLowerCase()}, newest first`
      }
      searchLabel={`Search the ${words.plural}`}
      searchPlaceholder="Supplier SKU, supplier's name or article number"
      noun={words.noun}
      icon={<ListChecks />}
      emptyTitle={{
        pending: `No pending ${words.plural}.`,
        completed: `No completed ${words.plural} yet.`,
        all: `This upload found no ${words.plural}.`,
      }}
      matchTitle="No entry matches"
      emptyText={words.explanation}
    />
  );
}

const PRICE_CHANGES = "price_changes";
type ListTab = SupplyTaskKind | typeof PRICE_CHANGES;
const LIST_TABS: readonly ListTab[] = [...SUPPLY_TASK_KINDS, PRICE_CHANGES];

/**
 * The five lists of one upload as tabs. The four lists of the upload carry
 * the number of their pending entries; the list in view is the only one
 * that is asked for.
 */
export function UploadLists({ importId }: { importId: Id }) {
  const [tab, setTab] = useState<ListTab>("new_product");
  // The counts of all four kinds come with every answer: the first list,
  // as it opens, is the one that is read for them.
  const counted = useSupplyTasks({
    importId,
    kind: "new_product",
    status: "pending",
    q: "",
  });
  const byKind = counted.data?.pages[0]?.byKind;
  return (
    <Tabs
      value={tab}
      onValueChange={(next) =>
        setTab(LIST_TABS.find((entry) => entry === next) ?? "new_product")
      }
      className="flex flex-col gap-3"
    >
      <TabsList aria-label="The lists of the upload">
        {SUPPLY_TASK_KINDS.map((kind) => (
          <TabsTrigger key={kind} value={kind}>
            {KINDS[kind].tab}
            {byKind ? (
              <span className="text-ink-subtle tabular">
                {byKind[kind].pending.toLocaleString("en")}
              </span>
            ) : null}
          </TabsTrigger>
        ))}
        <TabsTrigger value={PRICE_CHANGES}>Price Changes</TabsTrigger>
      </TabsList>
      <TabsContent value={tab}>
        {tab === PRICE_CHANGES ? (
          <UploadPriceChanges importId={importId} />
        ) : (
          // A list of its own per kind: its tab and its search start anew.
          <TaskList key={tab} importId={importId} kind={tab} />
        )}
      </TabsContent>
    </Tabs>
  );
}
