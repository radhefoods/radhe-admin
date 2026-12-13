"use client";

import { useMutation } from "@tanstack/react-query";
import { UnitField } from "@/components/form/fields";
import {
  FormError,
  SelectField,
  TextField,
  TextareaField,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { invalidation } from "@/lib/api/query-keys";
import {
  ACCOUNTING_CATEGORY_RULES,
  type AccountingCategory,
  type AccountingCategoryInput,
  type AccountingCategoryOptions,
  type AccountingCategoryUpdate,
  type Id,
} from "@/lib/api/types";
import { AccountingAction } from "../shared/access";
import { readable } from "../shared/format";
import {
  TREATMENT_HINT,
  categoryDefaults,
  categorySchema,
  toCategoryInput,
  toCategoryUpdate,
  type CategoryFormOutput,
} from "./category-schema";

const RULES = ACCOUNTING_CATEGORY_RULES;

export type CategoryEdit =
  { mode: "new" } | { mode: "edit"; category: AccountingCategory };

function CategoryForm({
  edit,
  options,
  onClose,
}: {
  edit: CategoryEdit;
  /** What the selects can be, as `GET categories` lists it. */
  options: AccountingCategoryOptions;
  onClose: () => void;
}) {
  const category = edit.mode === "edit" ? edit.category : undefined;
  const create = useMutation({
    mutationFn: (input: AccountingCategoryInput) =>
      api.accounting.categories.create(input),
    meta: { invalidates: invalidation.accounting, silent: true },
  });
  const update = useMutation({
    mutationFn: (target: { id: Id; input: AccountingCategoryUpdate }) =>
      api.accounting.categories.update(target.id, target.input),
    meta: { invalidates: invalidation.accounting, silent: true },
  });

  const form = useZodForm(categorySchema, {
    defaultValues: categoryDefaults(category, options.treatments[0] ?? ""),
  });
  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: CategoryFormOutput) => {
      if (category) {
        const input = toCategoryUpdate(values, category);
        if (Object.keys(input).length === 0) {
          notify.info("Nothing changed");
          onClose();
          return;
        }
        const saved = await update.mutateAsync({ id: category.id, input });
        notify.success(`${saved.category.name} saved`);
      } else {
        const saved = await create.mutateAsync(toCategoryInput(values));
        notify.success(
          `${saved.category.name} created`,
          "It stands last, and can be chosen for documents and records at once.",
        );
      }
      onClose();
    },
  );

  const classification = form.watch("classification");
  const treatment = form.watch("defaultTreatment");
  // The classification and the treatment the category has stay a choice,
  // also when the API no longer lists them.
  const classifications = options.classifications.map((entry) => entry.key);
  const classificationChoices: string[] =
    category && !classifications.includes(category.classification)
      ? [category.classification, ...classifications]
      : classifications;
  const treatmentChoices: string[] =
    category && !options.treatments.includes(category.defaultTreatment)
      ? [category.defaultTreatment, ...options.treatments]
      : options.treatments;
  const sections =
    options.classifications.find((entry) => entry.key === classification)
      ?.sections ?? [];
  const treatmentHint = (TREATMENT_HINT as Record<string, string | undefined>)[
    treatment
  ];

  return (
    <form
      onSubmit={(event) => {
        event.stopPropagation();
        void onSubmit(event);
      }}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogHeader
        title={category ? category.name : "New category"}
        description="A cost category, and what its amounts count as in the books."
      />
      <DialogBody>
        <TextField
          form={form}
          name="name"
          label="Name"
          required
          maxLength={RULES.nameMax}
          autoComplete="off"
        />
        <TextareaField
          form={form}
          name="description"
          label="Description"
          optional
          rows={2}
          maxLength={RULES.descriptionMax}
        />
        <SelectField
          form={form}
          name="classification"
          label="Classification"
          required
          hint={
            classification === ""
              ? "Decides where its amounts count."
              : sections.length > 0
                ? `Shows in: ${sections.map((section) => readable(section)).join(", ")}.`
                : "Decides where its amounts count."
          }
        >
          {category ? null : <option value="">Choose one</option>}
          {classificationChoices.map((key) => (
            <option key={key} value={key}>
              {readable(key)}
            </option>
          ))}
        </SelectField>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            form={form}
            name="defaultTreatment"
            label="Usual VAT treatment"
            hint={
              treatmentHint ??
              "How VAT is treated unless a line says otherwise."
            }
          >
            {treatmentChoices.map((key) => (
              <option key={key} value={key}>
                {readable(key)}
              </option>
            ))}
          </SelectField>
          <UnitField
            form={form}
            name="defaultVatRate"
            label="Usual VAT rate"
            unit="%"
            decimal
            optional
            hint="Empty: no rate is assumed."
          />
        </div>
        <TextField
          form={form}
          name="accountCode"
          label="Account"
          optional
          inputMode="numeric"
          autoComplete="off"
          className="tabular"
          hint="The account of the chart the DATEV export books it on: 3 to 10 digits."
        />
        {category ? null : (
          <TextareaField
            form={form}
            name="subcategories"
            label="First subcategories"
            optional
            rows={3}
            hint={`One name per line, at most ${RULES.subcategoriesMax}.`}
          />
        )}
        <FormError state={state} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <AccountingAction
          permission={
            category
              ? "accounting.categories_edit"
              : "accounting.categories_create"
          }
          type="submit"
          variant="primary"
          loading={pending}
        >
          {category ? "Save changes" : "Create category"}
        </AccountingAction>
      </DialogFooter>
    </form>
  );
}

/** Creating a category (`POST categories`) or changing one (`PATCH categories/{id}`). */
export function CategoryDialog({
  edit,
  options,
  onClose,
}: {
  edit: CategoryEdit;
  options: AccountingCategoryOptions;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="md">
        <CategoryForm edit={edit} options={options} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}
