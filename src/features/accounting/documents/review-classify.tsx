"use client";

import { useQuery } from "@tanstack/react-query";
import { Tags } from "lucide-react";
import { useId, useState } from "react";
import { Field } from "@/components/form/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";
import { Card, CardBody, CardHeader, Fact } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingCategory,
  AccountingDocumentClassificationInput,
  AccountingDocumentDetail,
  AccountingDocumentLineClassification,
  Id,
} from "@/lib/api/types";
import { AccountingAction } from "../shared/access";
import { DASH, cents, readable, text } from "../shared/format";
import { ChangeError, Loaded } from "../shared/parts";
import { useDocumentStep } from "./review-data";

/** Every category in the owner's order, with its subcategories: the names are data of the API. */
function useCategories() {
  return useQuery({
    queryKey: queryKeys.accounting.part("categories", {}),
    queryFn: ({ signal }) => api.accounting.categories.list({}, signal),
  });
}

/** A category and a subcategory as two selects hold them; empty is "none". */
interface Filing {
  categoryId: string;
  subcategoryId: string;
}

/** The categories a select offers: the ones that take new records, and the one in use. */
function offered(
  categories: readonly AccountingCategory[],
  current: string,
): AccountingCategory[] {
  return categories.filter(
    (category) => category.active || category.id === current,
  );
}

function FilingSelects({
  categories,
  value,
  saved,
  onChange,
  categoryLabel,
  emptyLabel,
}: {
  categories: readonly AccountingCategory[];
  value: Filing;
  /** What the record holds now: stays on offer when it is switched off. */
  saved: Filing;
  onChange: (next: Filing) => void;
  categoryLabel: string;
  /** The first choice of the category when a record may have none of its own. */
  emptyLabel?: string;
}) {
  const id = useId();
  const chosen = categories.find(
    (category) => category.id === value.categoryId,
  );
  const subcategories = (chosen?.subcategories ?? []).filter(
    (subcategory) =>
      subcategory.active || subcategory.id === saved.subcategoryId,
  );
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label={categoryLabel} htmlFor={`${id}-category`}>
        <Select
          id={`${id}-category`}
          value={value.categoryId}
          onChange={(event) =>
            // A new category has other subcategories: the old one does not carry over.
            onChange({ categoryId: event.target.value, subcategoryId: "" })
          }
        >
          {emptyLabel !== undefined || value.categoryId === "" ? (
            <option value="">{emptyLabel ?? "Choose a category"}</option>
          ) : null}
          {offered(categories, saved.categoryId).map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
              {category.active ? "" : " (switched off)"}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Subcategory" htmlFor={`${id}-subcategory`}>
        <Select
          id={`${id}-subcategory`}
          value={value.subcategoryId}
          disabled={value.categoryId === "" || subcategories.length === 0}
          onChange={(event) =>
            onChange({ ...value, subcategoryId: event.target.value })
          }
        >
          <option value="">None</option>
          {subcategories.map((subcategory) => (
            <option key={subcategory.id} value={subcategory.id}>
              {subcategory.name}
              {subcategory.active ? "" : " (switched off)"}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

/** `PUT documents/{id}/classification`: the document, and single lines of it. */
function ClassifyDialog({
  document,
  categories,
  onClose,
}: {
  document: AccountingDocumentDetail;
  categories: readonly AccountingCategory[];
  onClose: () => void;
}) {
  const saved: Filing = {
    categoryId: document.category?.id ?? "",
    subcategoryId: document.subcategory?.id ?? "",
  };
  const [filing, setFiling] = useState<Filing>(saved);
  const [lines, setLines] = useState<Record<Id, Filing>>(() => {
    const start: Record<Id, Filing> = {};
    for (const line of document.data.lines) {
      start[line.id] = {
        categoryId: line.categoryId ?? "",
        subcategoryId: line.subcategoryId ?? "",
      };
    }
    return start;
  });
  const classify = useDocumentStep(
    document.id,
    (input: AccountingDocumentClassificationInput) =>
      api.accounting.documents.classify(document.id, input),
  );

  /** Only what differs from the document: a field that is left out stays. */
  function changes(): AccountingDocumentClassificationInput {
    const input: AccountingDocumentClassificationInput = {};
    const moved = filing.categoryId !== saved.categoryId;
    if (moved && filing.categoryId !== "") input.categoryId = filing.categoryId;
    if (moved || filing.subcategoryId !== saved.subcategoryId) {
      input.subcategoryId =
        filing.subcategoryId === "" ? null : filing.subcategoryId;
    }
    const changed: AccountingDocumentLineClassification[] = [];
    for (const line of document.data.lines) {
      const next = lines[line.id];
      if (!next) continue;
      const lineMoved = next.categoryId !== (line.categoryId ?? "");
      const subMoved = next.subcategoryId !== (line.subcategoryId ?? "");
      if (!lineMoved && !subMoved) continue;
      changed.push({
        id: line.id,
        ...(lineMoved
          ? { categoryId: next.categoryId === "" ? null : next.categoryId }
          : {}),
        subcategoryId: next.subcategoryId === "" ? null : next.subcategoryId,
      });
    }
    if (changed.length > 0) input.lines = changed;
    return input;
  }

  function save() {
    const input = changes();
    if (Object.keys(input).length === 0) {
      notify.info("Nothing to change", "It is filed as it was.");
      onClose();
      return;
    }
    classify.mutate(input, {
      onSuccess: () => {
        notify.success(`${document.reference} filed`);
        onClose();
      },
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(open) =>
        open || classify.isPending ? undefined : onClose()
      }
    >
      <DialogContent size="lg">
        <DialogHeader
          title={`File ${document.reference}`}
          description="The category says where its costs count. A line can be filed under a category of its own; without one it goes with the document."
        />
        <DialogBody>
          <FilingSelects
            categories={categories}
            value={filing}
            saved={saved}
            onChange={setFiling}
            categoryLabel="Category of the document"
          />
          {document.data.lines.length > 0 ? (
            <section className="flex flex-col gap-3">
              <h3 className="text-13 font-semibold text-ink">Single lines</h3>
              <ol className="flex flex-col gap-3">
                {document.data.lines.map((line, index) => (
                  <li
                    key={line.id}
                    className="glass-inset flex flex-col gap-2 rounded-lg p-3.5"
                  >
                    <p className="flex items-baseline justify-between gap-3 text-13">
                      <span className="min-w-0 truncate text-ink">
                        Line {index + 1}
                        {line.description ? `: ${line.description}` : ""}
                      </span>
                      <span className="shrink-0 text-ink-muted tabular">
                        {cents(line.net)} net
                      </span>
                    </p>
                    <FilingSelects
                      categories={categories}
                      value={
                        lines[line.id] ?? { categoryId: "", subcategoryId: "" }
                      }
                      saved={{
                        categoryId: line.categoryId ?? "",
                        subcategoryId: line.subcategoryId ?? "",
                      }}
                      onChange={(next) =>
                        setLines((current) => ({ ...current, [line.id]: next }))
                      }
                      categoryLabel="Category of this line"
                      emptyLabel="As the document"
                    />
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          <ChangeError error={classify.error} />
        </DialogBody>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={classify.isPending}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={classify.isPending}
            disabled={filing.categoryId === ""}
            onClick={save}
          >
            File it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Where the document is filed: its category and subcategory, and the lines
 * that are filed elsewhere. A sale has no category of spending.
 */
export function ReviewClassification({
  document,
}: {
  document: AccountingDocumentDetail;
}) {
  const [editing, setEditing] = useState(false);
  const categories = useCategories();
  const outgoing = document.direction === "outgoing";
  const approved = document.status === "approved";
  const ownLines = document.data.lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.categoryId !== null);
  const nameOf = (id: Id): string =>
    categories.data?.items.find((category) => category.id === id)?.name ??
    "another category";

  return (
    <Card>
      <CardHeader
        title="Filed under"
        actions={
          outgoing ? null : (
            <AccountingAction
              permission="accounting.classify"
              quiet
              size="sm"
              icon={<Tags />}
              blocked={
                approved
                  ? "An approved document is not filed elsewhere. Reopen it first."
                  : null
              }
              onClick={() => setEditing(true)}
            >
              Change
            </AccountingAction>
          )
        }
      />
      <CardBody className="flex flex-col gap-3">
        {outgoing ? (
          <p className="text-sm text-ink-muted">
            A sale invoiced outside the shop: it has no category of spending.
          </p>
        ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Fact label="Category">
              {text(document.category?.name)}
              {document.category ? (
                <span className="block text-13 text-ink-muted">
                  {readable(document.category.classification)}
                </span>
              ) : null}
            </Fact>
            <Fact label="Subcategory">{text(document.subcategory?.name)}</Fact>
            <Fact label="Marketing campaign">
              {document.campaignId ? "Assigned to a campaign" : DASH}
            </Fact>
          </dl>
        )}
        {ownLines.length > 0 ? (
          <ul className="flex flex-col gap-1 border-t border-line pt-3 text-13 text-ink-muted">
            {ownLines.map(({ line, index }) => (
              <li key={line.id}>
                Line {index + 1} is filed under{" "}
                {line.categoryId ? nameOf(line.categoryId) : DASH}.
              </li>
            ))}
          </ul>
        ) : null}
      </CardBody>
      {editing ? (
        categories.data ? (
          <ClassifyDialog
            document={document}
            categories={categories.data.items}
            onClose={() => setEditing(false)}
          />
        ) : (
          <Dialog
            open
            onOpenChange={(open) => (open ? undefined : setEditing(false))}
          >
            <DialogContent size="md">
              <DialogHeader title={`File ${document.reference}`} />
              <DialogBody>
                <Loaded
                  query={categories}
                  label="Loading the categories"
                  title="The categories could not be loaded"
                >
                  {() => null}
                </Loaded>
              </DialogBody>
            </DialogContent>
          </Dialog>
        )
      ) : null}
    </Card>
  );
}
