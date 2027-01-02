"use client";

import { History } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { Can } from "@/components/domain/permission";
import { DateTime } from "@/components/domain/values";
import { SectionTitle } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert, EmptyState } from "@/components/ui/surface";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import type { Id, SupplyImport, SupplyRevertResult } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format/dates";
import { plural } from "@/lib/format/names";
import { useRevertImport, useSupplyImports } from "./import-queries";
import { UploadLists } from "./upload-lists";

// The uploads of the supplier's file, newest first (51), the lists each of
// them keeps (52), and the one way back: the newest upload can be taken
// back, once.

const TAKE_BACK_TEXT =
  "Stock, buying prices and barcodes go back to what they were before this upload; what was sold since stays sold. Selling prices were not changed and are not touched. The supplier price changes this upload listed are removed. Its lists of new products, back-in-stock products, missing products and missing buying prices are removed as well. Products this upload created stay as drafts. This can be done once and only for the newest upload.";

const TakeBack = createContext<(upload: SupplyImport) => void>(() => undefined);

/** The upload whose lists are open, and the way to open another. */
const OpenLists = createContext<{
  openId: Id | undefined;
  open: (upload: SupplyImport) => void;
}>({ openId: undefined, open: () => undefined });

const uploadName = (upload: SupplyImport) =>
  upload.fileName ?? "without a name";

/** Opens the lists of an upload under the history, or closes them again. */
function OpenListsButton({ upload }: { upload: SupplyImport }) {
  const { openId, open } = useContext(OpenLists);
  return (
    <Button
      size="sm"
      aria-label={`Open the lists of the upload ${uploadName(upload)}`}
      aria-pressed={openId === upload.id}
      onClick={() => open(upload)}
    >
      Open lists
    </Button>
  );
}

/** A figure of the summary; a dash where the upload recorded none. */
function Figure({ value }: { value: number | undefined }) {
  return value === undefined ? (
    <span className="text-ink-subtle">–</span>
  ) : (
    <span className="tabular">{value.toLocaleString("en")}</span>
  );
}

function TakeBackButton({ upload }: { upload: SupplyImport }) {
  const takeBack = useContext(TakeBack);
  if (!upload.revertible) return null;
  return (
    <Can permission="catalog.manage">
      <Button
        size="sm"
        variant="danger-outline"
        aria-label={`Take back the upload ${uploadName(upload)}`}
        onClick={() => takeBack(upload)}
      >
        Take back
      </Button>
    </Can>
  );
}

const figure = (
  id: string,
  header: string,
  read: (upload: SupplyImport) => number | undefined,
  from?: "md" | "lg" | "xl",
): Column<SupplyImport> => ({
  id,
  header,
  cell: ({ row }) => <Figure value={read(row.original)} />,
  meta: { align: "right", skeleton: "w-8", from },
});

const columns: Column<SupplyImport>[] = [
  {
    id: "createdAt",
    header: "Date",
    cell: ({ row }) => <DateTime value={row.original.createdAt} />,
    meta: { skeleton: "w-28" },
  },
  {
    id: "fileName",
    header: "File name",
    cell: ({ row }) => (
      <span className="flex min-w-56 flex-col">
        <span className="break-words whitespace-normal text-ink">
          {row.original.fileName ?? "–"}
        </span>
        {row.original.revertedAt ? (
          <span className="text-13 text-danger-fg">
            Taken back on {formatDateTime(row.original.revertedAt)}
          </span>
        ) : null}
        {/* How far its lists are worked through, as the API counts them. */}
        {row.original.tasks ? (
          <span className="text-13 text-ink-muted tabular">
            Pending {row.original.tasks.pending.toLocaleString("en")} ·
            Completed {row.original.tasks.completed.toLocaleString("en")}
          </span>
        ) : null}
      </span>
    ),
    meta: { skeleton: "w-44" },
  },
  {
    id: "admin",
    header: "Admin",
    cell: ({ row }) => row.original.admin?.name ?? "–",
    meta: { from: "md", skeleton: "w-24" },
  },
  figure("rows", "Rows", (upload) => upload.rows),
  figure("create", "Created", (upload) => upload.summary.create),
  figure("update", "Updated", (upload) => upload.summary.update),
  figure(
    "supplierPriceChanges",
    "Supplier price changes",
    (upload) => upload.summary.supplierPriceChanges,
  ),
  figure("missing", "Missing", (upload) => upload.summary.missing, "lg"),
  figure("skipped", "Skipped", (upload) => upload.summary.skipped, "lg"),
  figure("error", "Errors", (upload) => upload.summary.error, "lg"),
  {
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row }) => (
      <span className="flex flex-col items-end gap-1.5">
        <OpenListsButton upload={row.original} />
        <TakeBackButton upload={row.original} />
      </span>
    ),
    meta: { align: "right", skeleton: "w-16" },
  },
];

/** What went back, in the words of the answer. */
function revertText(result: SupplyRevertResult): string {
  const sizes = result.sizes ?? 0;
  return `The stock of ${plural(result.stock, "pack size")} and the buying price of ${plural(result.costs, "pack size")} went back. ${plural(result.priceChangesRemoved, "supplier price change")} ${result.priceChangesRemoved === 1 ? "was" : "were"} removed from the list.${sizes > 0 ? ` ${plural(sizes, "pack size")} ${sizes === 1 ? "has its" : "have their"} previous size again.` : ""}`;
}

export function ImportHistory({
  openId,
  onOpen,
}: {
  /** The upload whose lists are shown under the history. */
  openId: Id | undefined;
  onOpen: (id: Id | undefined) => void;
}) {
  const uploads = useSupplyImports();
  const revert = useRevertImport();
  const queryClient = useQueryClient();
  const [taking, setTaking] = useState<SupplyImport | null>(null);
  const [taken, setTaken] = useState<SupplyRevertResult | null>(null);
  const opened = uploads.data?.find((upload) => upload.id === openId);

  return (
    <TakeBack.Provider
      value={(upload) => {
        setTaken(null);
        setTaking(upload);
      }}
    >
      <OpenLists.Provider
        value={{
          openId,
          // The button of the open upload closes its lists again.
          open: (upload) =>
            onOpen(upload.id === openId ? undefined : upload.id),
        }}
      >
        <section aria-label="History" className="flex flex-col gap-3">
          <SectionTitle description="The last 60 uploads of the supplier's file, newest first.">
            History
          </SectionTitle>
          {taken ? (
            <Alert tone="success" title="The upload was taken back">
              {revertText(taken)}
            </Alert>
          ) : null}
          <DataTable
            caption="Uploads of the supplier's file, newest first"
            columns={columns}
            data={uploads.data}
            getRowId={(upload) => upload.id}
            error={uploads.error}
            onRetry={() => void uploads.refetch()}
            empty={
              <EmptyState icon={<History />} title="No file was uploaded yet.">
                An upload appears here with what it did.
              </EmptyState>
            }
          />
        </section>
        {openId ? (
          <section
            aria-label="The lists of the upload"
            className="flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <SectionTitle
                description={
                  opened
                    ? `${uploadName(opened)}, uploaded on ${formatDateTime(opened.createdAt)}. Work through them and mark each product as completed; marking changes the status only.`
                    : "Work through them and mark each product as completed; marking changes the status only."
                }
              >
                The lists of the upload
              </SectionTitle>
              <Button size="sm" onClick={() => onOpen(undefined)}>
                Close the lists
              </Button>
            </div>
            <UploadLists key={openId} importId={openId} />
          </section>
        ) : null}
      </OpenLists.Provider>

      <ConfirmDialog
        open={taking !== null}
        onOpenChange={(next) => {
          if (!next) setTaking(null);
        }}
        title="Take this upload back?"
        description={TAKE_BACK_TEXT}
        facts={
          taking
            ? [
                { label: "File", value: taking.fileName ?? "–" },
                {
                  label: "Uploaded",
                  value: formatDateTime(taking.createdAt),
                },
              ]
            : []
        }
        tone="danger"
        confirmLabel="Take back"
        cancelLabel="Keep the upload"
        onConfirm={async () => {
          if (!taking) return;
          try {
            setTaken(await revert.mutateAsync(taking.id));
            setTaking(null);
          } catch (error) {
            // Another admin was faster, or a newer upload exists: the
            // history says what is true now.
            if (
              hasErrorCode(error, "SUPPLY_IMPORT_NOT_FOUND") ||
              hasErrorCode(error, "SUPPLY_IMPORT_NOT_REVERTIBLE")
            ) {
              void queryClient.invalidateQueries({
                queryKey: queryKeys.supply.imports,
              });
            }
            throw error;
          }
        }}
      />
    </TakeBack.Provider>
  );
}
