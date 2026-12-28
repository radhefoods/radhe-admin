"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Controller } from "react-hook-form";
import { ActionButton } from "@/components/domain/permission";
import {
  BerlinDateTimeField,
  BilingualField,
  SwitchField,
  UnitField,
} from "@/components/form/fields";
import {
  FormError,
  SelectField,
  TextField,
  useFollowRecord,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioItem, Switch } from "@/components/ui/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { notify } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  DISPLAY_LAYOUTS,
  HOMEPAGE_RULES,
  SECTION_TYPES,
  type HomepageSection,
  type HomepageSectionDetail,
  type Id,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { plural } from "@/lib/format/names";
import { indentedName } from "@/features/catalogue/category-tree";
import { useCategories } from "@/features/catalogue/queries";
import { useCreateSection, useUpdateSection } from "./queries";
import {
  LAYOUT_LABEL,
  LAYOUT_TEXT,
  SOURCE_LABEL,
  TYPE_LABEL,
  sectionLabel,
  sourceText,
  statusText,
} from "./rules";
import {
  newSectionDefaults,
  sectionDefaults,
  sectionErrorField,
  sectionSchema,
  sourcesOf,
  toSectionInput,
  toSectionPatch,
  type SectionFormOutput,
} from "./section-schema";

/** What the dialog is open for: a new section, or one to change. */
export type SectionEdit = { mode: "new" } | { mode: "edit"; id: Id };

const { titleMaxLength, linkMaxLength, shown, salesPeriod } = HOMEPAGE_RULES;

const BESTSELLER_TAG_LABEL = "Show the Bestseller tag on these products";

function SectionForm({
  section,
  enabled,
  onClose,
  onCreated,
  onDirty,
}: {
  /** The section being changed; `null` for a new one. */
  section: HomepageSection | null;
  /** The switch of the page, for the sentence after a save. */
  enabled: boolean;
  onClose: () => void;
  onCreated: (section: HomepageSectionDetail) => void;
  /** Tells the dialog whether something was typed that is not saved yet. */
  onDirty: (dirty: boolean) => void;
}) {
  const manage = useCan()("catalog.manage");
  const create = useCreateSection();
  const update = useUpdateSection();
  const categoriesQuery = useCategories();
  const categories = categoriesQuery.data?.items;
  const form = useZodForm(sectionSchema, {
    defaultValues: section ? sectionDefaults(section) : newSectionDefaults(),
  });
  const dirty = form.formState.isDirty;
  const layoutId = useId();
  const tagId = useId();
  // The section changed underneath (the switch in the list, another admin):
  // untouched fields follow, what was typed stays.
  useFollowRecord(form, section ?? undefined, sectionDefaults);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  const type = form.watch("type");
  const source = form.watch("source");
  const categoryId = form.watch("categoryId");
  const days = form.watch("salesPeriodDays");
  const seeAll = form.watch("showSeeAll");
  const active = form.watch("isActive");

  // Another type takes other sources: the one that no longer fits gives way.
  useEffect(() => {
    if (!sourcesOf(type).includes(source)) {
      form.setValue("source", "manual", { shouldDirty: true });
    }
  }, [type, source, form]);

  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: SectionFormOutput) => {
      try {
        if (!section) {
          const created = await create.mutateAsync(toSectionInput(values));
          notify.success(
            `${sectionLabel(created)} created`,
            statusText(created, enabled),
          );
          onCreated(created);
          return;
        }
        const patch = toSectionPatch(values, section);
        if (Object.keys(patch).length === 0) {
          notify.info("Nothing changed");
          onClose();
          return;
        }
        const saved = await update.mutateAsync({ id: section.id, ...patch });
        notify.success(
          `${sectionLabel(saved)} saved`,
          statusText(saved, enabled),
        );
        onClose();
      } catch (error) {
        // The section is gone: the list was loaded again, nothing is left to edit.
        if (hasErrorCode(error, "HOMEPAGE_SECTION_NOT_FOUND")) {
          notify.error(error);
          onClose();
          return;
        }
        // A documented refusal that belongs to one field is shown there.
        const field = sectionErrorField(error);
        if (!field) throw error;
        form.setError(
          field,
          { type: "server", message: errorMessage(error) },
          { shouldFocus: true },
        );
      }
    },
  );

  // The category of the section is an option from the first moment on, also
  // while the list still loads; one deleted since is named as such.
  const stored = section?.categoryId ?? null;
  const own =
    stored && !categories?.some((entry) => entry.id === stored)
      ? [{ id: stored, label: categories ? "Deleted category" : "Category" }]
      : [];
  const categoryOptions = [
    ...own,
    ...(categories ?? []).map((entry) => ({
      id: entry.id,
      label: indentedName(entry),
    })),
  ];
  const kept =
    section && source !== "manual" && section.itemCount > 0
      ? `${plural(section.itemCount, "picked entry", "picked entries")} ${section.itemCount === 1 ? "is" : "are"} kept for when the source is "${SOURCE_LABEL.manual}" again.`
      : null;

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
        title={section ? sectionLabel(section) : "New section"}
        description={
          section
            ? "Only what you change is saved. The entries of a section picked by hand are kept under “Entries” in the list."
            : "A section is one row of the homepage: a heading with products, categories or brands under it. It starts last in the order."
        }
      />
      <DialogBody>
        <fieldset disabled={!manage} className="flex min-w-0 flex-col gap-4">
          <legend className="sr-only">Section</legend>
          <BilingualField
            form={form}
            name="title"
            label="Heading"
            requiredEn
            maxLength={titleMaxLength}
            placeholder={{ en: "Trending now", de: "Jetzt im Trend" }}
            hint="The heading of the section in the shop. Without a German one, the shop shows the English."
          />
          <div className="grid gap-4 sm:grid-cols-2">
            {section ? (
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-13 font-medium text-ink">
                  What it shows
                </span>
                <span className="flex h-ctl items-center text-sm text-ink">
                  {TYPE_LABEL[section.type]}
                </span>
                <span className="text-xs leading-snug text-ink-subtle">
                  Fixed since the section was created.
                </span>
              </div>
            ) : (
              <SelectField
                form={form}
                name="type"
                label="What it shows"
                required
                hint="It cannot be changed later."
              >
                {SECTION_TYPES.map((entry) => (
                  <option key={entry} value={entry}>
                    {TYPE_LABEL[entry]}
                  </option>
                ))}
              </SelectField>
            )}
            <SelectField
              form={form}
              name="source"
              label="Where the content comes from"
              required
              disabled={!manage}
            >
              {sourcesOf(type).map((entry) => (
                <option key={entry} value={entry}>
                  {SOURCE_LABEL[entry]}
                </option>
              ))}
            </SelectField>
          </div>
          <p
            aria-live="polite"
            className="glass-inset -mt-1 rounded-lg px-3 py-2 text-13 text-ink-muted"
          >
            {sourceText(
              {
                type,
                source,
                salesPeriodDays: /^\d+$/.test(days.trim())
                  ? Number(days)
                  : salesPeriod.default,
                categoryId: categoryId || null,
              },
              categories,
            )}
            {source === "manual"
              ? section
                ? ""
                : " You pick them right after creating the section."
              : " It has no entry list: the preview shows what it holds now."}
            {kept ? ` ${kept}` : ""}
          </p>

          {source === "category" ? (
            <SelectField
              form={form}
              name="categoryId"
              label="Category"
              required
              disabled={!manage}
              hint={
                categoriesQuery.isError
                  ? "The categories could not be loaded."
                  : "Its sub-categories are included."
              }
            >
              <option value="">Choose a category</option>
              {categoryOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </SelectField>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            {source === "bestsellers" ? (
              <UnitField
                form={form}
                name="salesPeriodDays"
                label="Days of sales counted"
                unit="days"
                required
                hint={`${salesPeriod.min} to ${salesPeriod.max}. An order counts from the moment it was paid.`}
              />
            ) : null}
            <UnitField
              form={form}
              name="maxItems"
              label="Most entries shown"
              required
              hint={`${shown.min} to ${shown.max}. The shop shows the first ones that can be shown.`}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <span
              id={`${layoutId}-label`}
              className="text-13 font-medium text-ink"
            >
              Display layout
            </span>
            <Controller
              control={form.control}
              name="displayLayout"
              render={({ field }) => (
                <RadioGroup
                  aria-labelledby={`${layoutId}-label`}
                  aria-describedby={`${layoutId}-hint`}
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={!manage}
                  className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2"
                >
                  {DISPLAY_LAYOUTS.map((layout) => (
                    <div key={layout} className="flex items-start gap-2.5">
                      <RadioItem
                        id={`${layoutId}-${layout}`}
                        value={layout}
                        aria-describedby={`${layoutId}-${layout}-text`}
                        className="mt-0.5"
                      />
                      <div className="flex min-w-0 flex-col">
                        <label
                          htmlFor={`${layoutId}-${layout}`}
                          className="text-sm font-medium text-ink"
                        >
                          {LAYOUT_LABEL[layout]}
                        </label>
                        <p
                          id={`${layoutId}-${layout}-text`}
                          className="text-13 text-ink-muted"
                        >
                          {LAYOUT_TEXT[layout]}
                        </p>
                      </div>
                    </div>
                  ))}
                </RadioGroup>
              )}
            />
            <p
              id={`${layoutId}-hint`}
              className="text-xs leading-snug text-ink-subtle"
            >
              How the shop lays this section out. Its entries, their order and
              the most shown are the same in both.
            </p>
          </div>

          {type === "products" && source === "bestsellers" ? (
            // The shop marks a Bestsellers section whatever the switch says:
            // shown on and locked, and the stored switch stays as it is.
            <div className="flex items-start gap-3">
              <Switch
                id={tagId}
                checked
                disabled
                aria-describedby={`${tagId}-hint`}
                className="mt-0.5"
              />
              <div className="flex min-w-0 flex-col">
                <label htmlFor={tagId} className="text-sm font-medium text-ink">
                  {BESTSELLER_TAG_LABEL}
                </label>
                <p id={`${tagId}-hint`} className="text-13 text-ink-muted">
                  Always on for the source “Bestsellers”.
                </p>
              </div>
            </div>
          ) : type === "products" ? (
            <SwitchField
              form={form}
              name="bestsellerTag"
              label={BESTSELLER_TAG_LABEL}
              disabled={!manage}
            />
          ) : null}

          {type === "products" ? (
            <SwitchField
              form={form}
              name="hideSoldOut"
              label="Leave out what cannot be ordered"
              disabled={!manage}
              hint="Off: a product that is sold out or not available is shown, marked as such, as in every list of the shop."
            />
          ) : null}

          <SwitchField
            form={form}
            name="showSeeAll"
            label="Offer “See all”"
            disabled={!manage}
            hint="The shop shows “View all” on every Horizontal Scroll section by itself and never on a Full Grid. Switch this on only to give “View all” an address of your own."
          />
          {seeAll ? (
            <TextField
              form={form}
              name="seeAllUrl"
              label="Address of “See all”"
              optional
              inputMode="url"
              maxLength={linkMaxLength}
              placeholder="/categories/rice"
              hint="A page of the shop as a path (/categories/…, /products/…), or an https:// address, which opens in a new tab."
            />
          ) : null}

          <SwitchField
            form={form}
            name="isActive"
            label={active ? "Switched on" : "Switched off"}
            disabled={!manage}
            hint="A switched-on section is shown inside its period, once the homepage itself is switched on. Switched off, it stays here for later."
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <BerlinDateTimeField
              form={form}
              name="startsAt"
              label="Start"
              optional
              hint="German time. Empty: from now on."
            />
            <BerlinDateTimeField
              form={form}
              name="endsAt"
              label="End"
              optional
              hint="German time. Empty: no end. The end must come after the start."
            />
          </div>
        </fieldset>
        <FormError state={state} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" size="lg" onClick={onClose} disabled={pending}>
          {manage ? "Cancel" : "Close"}
        </Button>
        <ActionButton
          type="submit"
          permission="catalog.manage"
          variant="primary"
          size="lg"
          loading={pending}
        >
          {section ? "Save changes" : "Create the section"}
        </ActionButton>
      </DialogFooter>
    </form>
  );
}

/**
 * Creating and changing a section in a dialog. What a manual section
 * shows is picked in its own dialog, where every change is saved at once.
 */
export function SectionDialog({
  edit,
  section,
  enabled,
  onClose,
  onCreated,
}: {
  /** `null` closes the dialog. */
  edit: SectionEdit | null;
  /** The section being changed, as the list has it now. */
  section: HomepageSection | null;
  enabled: boolean;
  onClose: () => void;
  onCreated: (section: HomepageSectionDetail) => void;
}) {
  // What was typed is not lost to a click next to the dialog.
  const dirty = useRef(false);
  const onDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);
  // The form stays while the dialog fades out.
  const [shown, setShown] = useState<{
    edit: SectionEdit;
    section: HomepageSection | null;
  } | null>(edit ? { edit, section } : null);
  if (edit && (edit !== shown?.edit || section !== shown.section)) {
    setShown({ edit, section });
  }

  return (
    <Dialog
      open={edit !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        size="lg"
        onInteractOutside={(event) => {
          if (dirty.current) event.preventDefault();
        }}
      >
        {shown?.edit.mode === "new" ? (
          <SectionForm
            key="new"
            section={null}
            enabled={enabled}
            onClose={onClose}
            onCreated={onCreated}
            onDirty={onDirty}
          />
        ) : shown?.section ? (
          <SectionForm
            key={shown.section.id}
            section={shown.section}
            enabled={enabled}
            onClose={onClose}
            onCreated={onCreated}
            onDirty={onDirty}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
