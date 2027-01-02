"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useState } from "react";
import { Can } from "@/components/domain/permission";
import { Field, useControlProps } from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Alert, FactRows } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { useProductChoices } from "@/features/announcements/queries";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import {
  SUPPLIER_ITEM_LIMITS,
  type Id,
  type PackUnit,
  type SupplierItem,
  type SupplierItemPatch,
  type SupplierItemResolution,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { parseVatRate, rateToInput } from "@/lib/format/money";
import { translated } from "@/lib/format/names";
import {
  formatCost,
  formatPack,
  formatVat,
  hintLabel,
  problemLabel,
} from "./import-labels";
import {
  useResolveSupplierItem,
  useUpdateSupplierItem,
} from "./import-queries";
import { costToInput, parseCost } from "./pricing";

// One line of the supplier's file that waits for a person (31): what the
// name left open is filled in here, and the line is decided: a new draft,
// or a pack size the shop has. The supplier's category, expiry date and
// selling price have no field: the shop does not keep them.

/** The units a pack size of the shop can have. */
const PACK_UNITS: readonly PackUnit[] = ["g", "kg", "ml", "l", "pcs"];

interface FormValues {
  brand: string;
  title: string;
  packValue: string;
  packUnit: PackUnit;
  cost: string;
  vatRate: string;
}

const valuesOf = (item: SupplierItem): FormValues => ({
  brand: item.brand ?? "",
  title: item.title,
  packValue: item.packSize ? String(item.packSize.value) : "",
  packUnit: item.packSize?.unit ?? "g",
  cost: costToInput(item.cost),
  vatRate: rateToInput(item.vatRate),
});

function packValueOf(text: string): number | null {
  const value = Number(text.trim().replace(",", "."));
  if (text.trim() === "" || !Number.isFinite(value)) return null;
  if (value < 0.001 || value > 1_000_000) return null;
  return Math.round(value * 1000) === value * 1000 ? value : null;
}

type Problems = Partial<Record<keyof FormValues, string>>;

/**
 * What changed, as the API takes it. A field that was emptied removes the
 * admin's addition (`null`), so that what the file says counts again.
 */
function patchOf(
  item: SupplierItem,
  values: FormValues,
): { patch: SupplierItemPatch; problems: Problems } {
  const before = valuesOf(item);
  const patch: SupplierItemPatch = {};
  const problems: Problems = {};
  if (values.brand.trim() !== before.brand) {
    patch.brand = values.brand.trim() || null;
  }
  if (values.title.trim() !== before.title) {
    patch.title = values.title.trim() || null;
  }
  if (
    values.packValue.trim() !== before.packValue ||
    values.packUnit !== before.packUnit
  ) {
    if (values.packValue.trim() === "") patch.packSize = null;
    else {
      const value = packValueOf(values.packValue);
      if (value === null) {
        problems.packValue = "A number from 0.001, with at most 3 decimals";
      } else patch.packSize = { value, unit: values.packUnit };
    }
  }
  if (values.cost.trim() !== before.cost) {
    if (values.cost.trim() === "") patch.cost = null;
    else {
      const cost = parseCost(values.cost);
      if (cost === null || cost < 0.0001) {
        problems.cost = "An amount in euros, with at most 6 decimals";
      } else patch.cost = cost;
    }
  }
  if (values.vatRate.trim() !== before.vatRate) {
    if (values.vatRate.trim() === "") patch.vatRate = null;
    else {
      const rate = parseVatRate(values.vatRate);
      if (rate === null)
        problems.vatRate = "A rate in percent, such as 7 or 19";
      else patch.vatRate = rate;
    }
  }
  return { patch, problems };
}

function Control(props: React.ComponentProps<typeof Input>) {
  return <Input {...useControlProps()} {...props} />;
}

function SelectControl(props: React.ComponentProps<typeof Select>) {
  return <Select {...useControlProps()} {...props} />;
}

/** Chooses a pack size of the shop through the search of the catalogue. */
function PackSizeSearch({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (variantId: Id, label: string) => void;
}) {
  const [text, setText] = useState("");
  const choices = useProductChoices(text, text.trim().length >= 2);
  const items = text.trim().length >= 2 ? (choices.data?.items ?? []) : [];
  return (
    <div className="flex flex-col gap-2">
      <Field
        label="Another pack size of the shop"
        hint="Search by name or article number, then choose the pack size this line is."
      >
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-subtle"
          />
          <Control
            type="search"
            value={text}
            disabled={disabled}
            placeholder="Name or article number"
            className="pl-8"
            onChange={(event) => setText(event.target.value)}
          />
        </div>
      </Field>
      {choices.isError ? (
        <p className="text-13 text-danger-fg">
          The catalogue could not be searched.
        </p>
      ) : null}
      {choices.searched && !choices.waiting && items.length === 0 ? (
        <p className="text-13 text-ink-muted">
          No product matches &quot;{choices.searched}&quot;.
        </p>
      ) : null}
      {items.length > 0 ? (
        <ul className="flex max-h-56 flex-col gap-2 overflow-y-auto">
          {items.map((product) => (
            <li key={product.id} className="flex flex-col gap-1">
              <span className="text-13 font-medium text-ink">
                {translated(product.name)}
              </span>
              <span className="flex flex-wrap gap-1.5">
                {product.variants.map((variant) => {
                  const label = `${translated(product.name)}, ${variant.packSize.label}`;
                  return (
                    <Button
                      key={variant.id}
                      size="sm"
                      disabled={disabled}
                      aria-label={`Same product as ${label}`}
                      onClick={() => onPick(variant.id, label)}
                    >
                      {variant.sku} · {variant.packSize.label}
                    </Button>
                  );
                })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The form and the decisions of one line. Mounted per line, so it starts from its values. */
function ItemForm({
  item,
  onClose,
}: {
  item: SupplierItem;
  onClose: () => void;
}) {
  const can = useCan()("catalog.manage");
  const update = useUpdateSupplierItem();
  const resolve = useResolveSupplierItem();
  const queryClient = useQueryClient();
  const [values, setValues] = useState(() => valuesOf(item));
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState<unknown>(null);
  const busy = update.isPending || resolve.isPending;
  const waiting = item.state === "review";
  const has = (problem: string) => item.problems.includes(problem);
  // The file states a buying price or a VAT rate itself: nothing to add.
  const costFromFile = item.cost !== null && item.overrides?.cost === undefined;
  const vatFromFile =
    item.vatRate !== null && item.overrides?.vatRate === undefined;
  const set = (field: keyof FormValues) => (text: string) =>
    setValues((before) => ({ ...before, [field]: text }));
  const { patch } = patchOf(item, values);
  const changed = Object.keys(patch).length > 0;

  async function save() {
    const next = patchOf(item, values);
    setProblems(next.problems);
    setError(null);
    if (Object.keys(next.problems).length > 0) return;
    try {
      const saved = await update.mutateAsync({
        id: item.id,
        patch: next.patch,
      });
      setValues(valuesOf(saved));
      notify.success("Line saved", saved.name);
    } catch (caught) {
      setError(caught);
    }
  }

  async function decide(resolution: SupplierItemResolution, done: string) {
    setError(null);
    try {
      await resolve.mutateAsync({ id: item.id, resolution });
      notify.success(done, item.name);
      onClose();
    } catch (caught) {
      // Decided or removed in the meantime: the list says what is true now,
      // and the line leaves it.
      if (
        hasErrorCode(caught, "SUPPLIER_ITEM_LINKED") ||
        hasErrorCode(caught, "SUPPLIER_ITEM_NOT_FOUND")
      ) {
        notify.error(caught, "The line was not changed");
        void queryClient.invalidateQueries({
          queryKey: queryKeys.supply.itemsAll,
        });
        onClose();
        return;
      }
      setError(caught);
    }
  }

  const sameLabel = item.renameOf
    ? `Same product as ${item.renameOf.name}`
    : null;

  return (
    <>
      <DialogHeader
        title={item.name}
        description={
          item.supplierSku
            ? `Supplier SKU ${item.supplierSku}`
            : "A line of the files of before, without a supplier SKU"
        }
      />
      <DialogBody>
        <FactRows
          rows={[
            {
              label: "Read from the name",
              value: [
                item.brand ?? "No brand",
                item.title,
                // An article without a size is sold by the piece; the
                // supplier's wording of a size stands beside what it gave.
                item.soldByPiece
                  ? "No pack size stated; will be sold by the piece (1 pc)"
                  : formatPack(item.packSize),
                ...(item.statedSize ? [`supplier: ${item.statedSize}`] : []),
              ].join(" · "),
            },
            { label: "Buying price", value: formatCost(item.cost) },
            { label: "VAT", value: formatVat(item.vatRate) },
            {
              label: "Quantity",
              value: `${item.quantity.toLocaleString("en")} ${item.unitOfMeasure}`,
            },
            { label: "Barcode", value: item.barcode ?? "–" },
          ]}
        />
        {item.problems.length > 0 || item.hints.length > 0 ? (
          <span className="flex flex-wrap gap-1">
            {item.problems.map((problem) => (
              <Badge key={problem} tone="attention" dot={false}>
                {problemLabel(problem)}
              </Badge>
            ))}
            {item.hints.map((hint) => (
              <Badge key={hint} tone="planned" dot={false}>
                {hintLabel(hint)}
              </Badge>
            ))}
          </span>
        ) : null}

        {waiting && can ? (
          <form
            aria-label="What the line does not say"
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Brand" optional>
                <Control
                  value={values.brand}
                  maxLength={SUPPLIER_ITEM_LIMITS.brand}
                  disabled={busy}
                  onChange={(event) => set("brand")(event.target.value)}
                />
              </Field>
              <Field label="Title">
                <Control
                  value={values.title}
                  maxLength={SUPPLIER_ITEM_LIMITS.title}
                  disabled={busy}
                  onChange={(event) => set("title")(event.target.value)}
                />
              </Field>
              <Field label="Pack size" error={problems.packValue}>
                <Control
                  inputMode="decimal"
                  value={values.packValue}
                  disabled={busy}
                  onChange={(event) => set("packValue")(event.target.value)}
                />
              </Field>
              <Field label="Unit">
                <SelectControl
                  value={values.packUnit}
                  disabled={busy}
                  onChange={(event) =>
                    set("packUnit")(event.target.value as PackUnit)
                  }
                >
                  {PACK_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </SelectControl>
              </Field>
              <Field
                label="Buying price (€)"
                error={problems.cost}
                hint={
                  costFromFile
                    ? "Stated by the supplier's file."
                    : "Used while the file states none."
                }
              >
                <Control
                  inputMode="decimal"
                  value={values.cost}
                  disabled={busy || costFromFile}
                  onChange={(event) => set("cost")(event.target.value)}
                />
              </Field>
              <Field
                label="VAT (%)"
                error={problems.vatRate}
                hint={
                  vatFromFile
                    ? "Stated by the supplier's file."
                    : "Used while the file states none."
                }
              >
                <Control
                  inputMode="decimal"
                  value={values.vatRate}
                  disabled={busy || vatFromFile}
                  onChange={(event) => set("vatRate")(event.target.value)}
                />
              </Field>
            </div>
            <div>
              <Button
                type="submit"
                disabled={!changed}
                loading={update.isPending}
              >
                Save the line
              </Button>
            </div>
          </form>
        ) : null}

        {has("duplicate_name") ? (
          <p className="text-13 text-ink-muted">
            The supplier lists this name under more than one SKU. Decide for
            each line what it is.
          </p>
        ) : null}
        {has("duplicate_listing") && item.renameOf ? (
          <p className="text-13 text-ink-muted">
            Second listing of {item.renameOf.name}; the shop follows that line.
          </p>
        ) : null}
        {changed && waiting && can ? (
          <p className="text-13 text-ink-muted">
            Save the line before you decide what it is.
          </p>
        ) : null}
        {error ? (
          <Alert tone="danger" title="That did not work">
            {errorMessage(error)}
          </Alert>
        ) : null}

        {waiting ? (
          <Can permission="catalog.manage">
            {has("duplicate_listing") ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  disabled={busy || changed || !item.renameOf}
                  onClick={() =>
                    void decide(
                      { as: "same" },
                      "The shop follows this line now",
                    )
                  }
                >
                  Follow this line instead
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  {item.ready ? (
                    <Button
                      variant="primary"
                      disabled={busy || changed}
                      onClick={() =>
                        void decide({ as: "new" }, "Created as a draft")
                      }
                    >
                      Create as draft
                    </Button>
                  ) : null}
                  {sameLabel ? (
                    <Button
                      disabled={busy || changed}
                      onClick={() =>
                        void decide({ as: "same" }, "Linked to the pack size")
                      }
                    >
                      {sameLabel}
                    </Button>
                  ) : null}
                </div>
                <PackSizeSearch
                  disabled={busy || changed}
                  onPick={(variantId) =>
                    void decide(
                      { as: "same", variantId },
                      "Linked to the pack size",
                    )
                  }
                />
              </div>
            )}
          </Can>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <Button onClick={onClose}>Close</Button>
      </DialogFooter>
    </>
  );
}

export function ReviewItemDialog({
  item,
  onClose,
}: {
  item: SupplierItem | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={item !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent size="lg">
        {item ? <ItemForm key={item.id} item={item} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
