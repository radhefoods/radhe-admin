"use client";

import { useEffect, useState } from "react";
import { ActionButton } from "@/components/domain/permission";
import { SwitchField } from "@/components/form/fields";
import {
  FormError,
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
import { errorMessage } from "@/lib/api/error-text";
import { fieldProblems, hasErrorCode } from "@/lib/api/errors";
import {
  SEARCH_SYNONYM_RULES as RULES,
  type BuiltInSynonym,
  type SearchSynonym,
} from "@/lib/api/types";
import { TagListField } from "@/features/catalogue/tag-list-field";
import {
  useCreateSearchSynonym,
  useReloadSearchSynonyms,
  useUpdateSearchSynonym,
} from "./queries";
import {
  NAMES_RULE,
  builtInHits,
  synonymDefaults,
  synonymSchema,
  toSynonymInput,
  toSynonymPatch,
  type SynonymFormOutput,
} from "./synonym-schema";

export type SynonymEdit =
  { mode: "new" } | { mode: "edit"; group: SearchSynonym };

/** When the shop follows a saved group (39). */
export function shopFollows(group: SearchSynonym): string {
  return group.isActive
    ? "The shop finds by it within about ten seconds."
    : "It is switched off: the search of the shop does not use it.";
}

/**
 * What the API refused about the names, as the sentence for their field:
 * the count and the lengths (`VALIDATION_FAILED`), or a name the search
 * cannot read and a group left with one name (`SEARCH_SYNONYM_INVALID`).
 */
function namesProblem(error: unknown): string | null {
  if (hasErrorCode(error, "SEARCH_SYNONYM_INVALID")) return errorMessage(error);
  const refused = Object.keys(fieldProblems(error)).some(
    (field) => field === "terms" || field.startsWith("terms."),
  );
  return refused ? NAMES_RULE : null;
}

function SynonymForm({
  edit,
  builtIn,
  onClose,
  onDirty,
}: {
  edit: SynonymEdit;
  builtIn: readonly BuiltInSynonym[];
  onClose: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const create = useCreateSearchSynonym();
  const update = useUpdateSearchSynonym();
  const reload = useReloadSearchSynonyms();
  const group = edit.mode === "edit" ? edit.group : undefined;
  const form = useZodForm(synonymSchema, {
    defaultValues: synonymDefaults(group),
  });
  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: SynonymFormOutput) => {
      try {
        if (group) {
          const patch = toSynonymPatch(values, group);
          if (Object.keys(patch).length === 0) {
            notify.info("Nothing changed");
            onClose();
            return;
          }
          const saved = await update.mutateAsync({ id: group.id, ...patch });
          notify.success("Group saved", shopFollows(saved));
        } else {
          const saved = await create.mutateAsync(toSynonymInput(values));
          notify.success("Group added", shopFollows(saved));
        }
        onClose();
      } catch (error) {
        const problem = namesProblem(error);
        if (problem) {
          form.setError(
            "terms",
            { type: "server", message: problem },
            { shouldFocus: true },
          );
          return;
        }
        // Another admin deleted it meanwhile: the list says what is left.
        if (hasErrorCode(error, "SEARCH_SYNONYM_NOT_FOUND")) {
          notify.error(error);
          void reload();
          onClose();
          return;
        }
        throw error;
      }
    },
  );

  const dirty = form.formState.isDirty;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  const hits = builtInHits(form.watch("terms"), builtIn);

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
        title={group ? "Edit group" : "Add group"}
        description="Names of one thing. A search for one of them also finds the products that carry another."
      />
      <DialogBody>
        <div className="flex flex-col gap-1.5">
          <TagListField
            form={form}
            name="terms"
            label="Names"
            noun="name"
            max={RULES.maxTerms}
            placeholder="brinjal, eggplant, aubergine …"
            hint={`Enter or a comma adds a name. A name may be several words ("lady finger"). ${RULES.minTerms} to ${RULES.maxTerms} names, ${RULES.termMinLength} to ${RULES.termMaxLength} characters each.`}
          />
          {hits.length > 0 ? (
            <div role="status" className="flex flex-col gap-0.5">
              {hits.map((hit) => (
                <p key={hit.name} className="text-13 text-ink-muted">
                  &apos;{hit.name}&apos; is already in a built-in group with:{" "}
                  {hit.others.join(", ")}.
                </p>
              ))}
            </div>
          ) : null}
        </div>
        <TextareaField
          form={form}
          name="note"
          label="Note"
          optional
          rows={2}
          maxLength={RULES.noteMaxLength}
          placeholder="Why this group exists"
          hint={`For the admins only. Up to ${RULES.noteMaxLength} characters.`}
        />
        <SwitchField
          form={form}
          name="isActive"
          label="Active"
          hint="Switched off, the group stays in the list and the search of the shop does not use it."
        />
        <FormError state={state} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" size="lg" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <ActionButton
          type="submit"
          permission="catalog.manage"
          variant="primary"
          size="lg"
          loading={pending}
        >
          {group ? "Save changes" : "Add group"}
        </ActionButton>
      </DialogFooter>
    </form>
  );
}

/** Adding a synonym group or changing one: one form for both. */
export function SynonymDialog({
  edit,
  builtIn,
  onClose,
}: {
  /** `null` closes the dialog. */
  edit: SynonymEdit | null;
  builtIn: readonly BuiltInSynonym[];
  onClose: () => void;
}) {
  // The form stays while the dialog fades out.
  const [shown, setShown] = useState<SynonymEdit | null>(edit);
  const [dirty, setDirty] = useState(false);
  if (edit && edit !== shown) setShown(edit);
  return (
    <Dialog
      open={edit !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        onInteractOutside={(event) => {
          // What was typed is not lost to a click next to the dialog.
          if (dirty) event.preventDefault();
        }}
      >
        {shown ? (
          <SynonymForm
            key={shown.mode === "edit" ? shown.group.id : "new"}
            edit={shown}
            builtIn={builtIn}
            onClose={onClose}
            onDirty={setDirty}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
