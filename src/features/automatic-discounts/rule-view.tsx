"use client";

import { CirclePercent, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { AdminName, DateTime } from "@/components/domain/values";
import {
  BerlinDateTimeField,
  SwitchField,
  UnitField,
  UnsavedGuard,
} from "@/components/form/fields";
import {
  FormError,
  TextField,
  useFollowRecord,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Fact,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import {
  BOTH_HINT,
  BrandsField,
  CategoriesField,
  scopeText,
} from "@/features/discounts/scope-fields";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  AUTOMATIC_DISCOUNT_RULES,
  type AutomaticDiscount,
  type PreviewInput,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { formatDateTime } from "@/lib/format/dates";
import { translated } from "@/lib/format/names";
import { useDebounced } from "@/lib/hooks/use-debounced";
import { pageFailed } from "@/lib/query/page-state";
import { routes } from "@/lib/routes";
import {
  ExcludedProductsField,
  ExcludedVariantsField,
} from "./exclusion-fields";
import {
  useAutomaticDiscount,
  useCreateAutomaticDiscount,
  useDeleteAutomaticDiscount,
  useUpdateAutomaticDiscount,
  type PreviewSubject,
} from "./queries";
import { RulePreview, type PreviewExclusions } from "./rule-preview";
import {
  SCOPE_NEEDED,
  hasScope,
  ruleDefaults,
  ruleEditSchema,
  ruleErrorField,
  ruleSchema,
  toPreviewInput,
  toRuleInput,
  toRulePatch,
  type RuleFormValues,
} from "./rule-schema";
import { appliedText, percentText, pricesText, rulePeriodText } from "./rules";

const back = { href: routes.automaticDiscounts, label: "Automatic discounts" };

/** A change made from a row of the preview counts as one made in the form. */
const CHANGED = { shouldDirty: true, shouldTouch: true } as const;

/** How long the form rests before the preview follows it. */
const PREVIEW_PAUSE = 400;

/** How a price comes about (automatic-discounts.md, section 2), in the words of the brief. */
export const RULE_HELP = [
  "Exclusions always win over brands and categories.",
  "If several automatic discounts apply to a pack size, the highest one counts. They are never added up.",
  "A sale price entered on a pack size stays; the customer pays the lower of the two.",
  "Regular prices are never changed. When the rule ends, prices go back by themselves.",
] as const;

function HelpCard() {
  return (
    <Card aria-label="How the prices come about">
      <CardHeader title="How the prices come about" />
      <CardBody>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-13 text-ink-muted">
          {RULE_HELP.map((sentence) => (
            <li key={sentence}>{sentence}</li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

// --- The form ----------------------------------------------------------------------

function RuleForm({
  rule,
  onCreated,
  aside,
}: {
  /** Set when an existing rule is changed. */
  rule?: AutomaticDiscount;
  onCreated?: (rule: AutomaticDiscount) => void;
  /** What stands next to the fields, above the help text. */
  aside?: ReactNode;
}) {
  const manage = useCan()("discounts.manage");
  const create = useCreateAutomaticDiscount();
  const update = useUpdateAutomaticDiscount();
  const form = useZodForm(rule ? ruleEditSchema : ruleSchema, {
    defaultValues: ruleDefaults(rule),
  });
  const dirty = form.formState.isDirty;

  // The rule changed underneath (the switch in the list, another admin):
  // the form follows in every field that was not touched, so that a save
  // sends only what this admin changed.
  useFollowRecord(form, rule, ruleDefaults);

  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: RuleFormValues) => {
      try {
        if (rule) {
          const patch = toRulePatch(values, rule);
          if (Object.keys(patch).length === 0) {
            notify.info(
              "Nothing to save",
              "The rule already has these values.",
            );
            form.reset(ruleDefaults(rule));
            return;
          }
          const saved = await update.mutateAsync({ id: rule.id, ...patch });
          notify.success(`Saved. ${pricesText(saved.prices)}`);
          form.reset(ruleDefaults(saved.automaticDiscount));
          return;
        }
        const saved = await create.mutateAsync(toRuleInput(values));
        notify.success(`Saved. ${pricesText(saved.prices)}`);
        form.reset(ruleDefaults(saved.automaticDiscount));
        onCreated?.(saved.automaticDiscount);
      } catch (error) {
        const field = ruleErrorField(error);
        if (!field) throw error;
        form.setError(
          field,
          { type: "server", message: errorMessage(error) },
          { shouldFocus: true },
        );
      }
    },
  );

  const brands = form.watch("brands");
  const categoryIds = form.watch("categoryIds");
  const excludedProducts = form.watch("excludedProducts");
  const excludedVariants = form.watch("excludedVariants");
  const percent = form.watch("percent");
  const active = form.watch("isActive");
  const scoped = hasScope({ brands, categoryIds });

  // The preview: of the rule as it is saved while its terms are untouched,
  // else of what the form holds, once it has rested for a moment.
  const draft = JSON.stringify(
    toPreviewInput(
      { percent, brands, categoryIds, excludedProducts, excludedVariants },
      rule?.id,
    ),
  );
  const saved = rule
    ? JSON.stringify(toPreviewInput(ruleDefaults(rule), rule.id))
    : null;
  const rested = useDebounced(draft, PREVIEW_PAUSE);
  const untouched = saved !== null && draft === saved;
  const subject = useMemo<PreviewSubject>(() => {
    if (rule && untouched) return { saved: rule.id };
    const input = JSON.parse(rested) as PreviewInput | null;
    return input ? { draft: input } : null;
  }, [rule, untouched, rested]);

  const exclusions = useMemo<PreviewExclusions | undefined>(() => {
    if (!manage) return undefined;
    return {
      productIds: new Set(excludedProducts.map((entry) => entry.id)),
      variantIds: new Set(excludedVariants.map((entry) => entry.id)),
      toggleProduct: (product) =>
        form.setValue(
          "excludedProducts",
          excludedProducts.some((entry) => entry.id === product.id)
            ? excludedProducts.filter((entry) => entry.id !== product.id)
            : [
                ...excludedProducts,
                { id: product.id, name: translated(product.name) },
              ],
          CHANGED,
        ),
      toggleVariant: (product, variant) =>
        form.setValue(
          "excludedVariants",
          excludedVariants.some((entry) => entry.id === variant.id)
            ? excludedVariants.filter((entry) => entry.id !== variant.id)
            : [
                ...excludedVariants,
                {
                  id: variant.id,
                  productId: product.id,
                  name: translated(product.name),
                  label: variant.packSize.label,
                },
              ],
          CHANGED,
        ),
    };
  }, [manage, form, excludedProducts, excludedVariants]);

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex min-w-0 flex-col gap-6"
    >
      {/* A new rule leaves for its own page once it is created; an existing
          one is guarded whenever it differs from what is saved. */}
      <UnsavedGuard
        when={dirty && !(!rule && form.formState.isSubmitSuccessful)}
      />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card aria-label="Automatic discount">
          <CardHeader
            title={rule ? "Automatic discount" : "New automatic discount"}
            description={
              rule
                ? "Only what you change is saved. The prices of the shop follow at once; orders keep what was paid."
                : "A percentage off the regular price of every pack size of some brands or categories, without a code. The prices of the shop follow as soon as the rule is saved."
            }
          />
          <CardBody className="flex flex-col gap-4">
            <fieldset
              disabled={!manage}
              className="flex min-w-0 flex-col gap-4"
            >
              <legend className="sr-only">Automatic discount</legend>
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
                <TextField
                  form={form}
                  name="name"
                  label="Name"
                  required
                  autoComplete="off"
                  maxLength={AUTOMATIC_DISCOUNT_RULES.nameMaxLength}
                  hint="For the team only; customers never see it."
                />
                <UnitField
                  form={form}
                  name="percent"
                  label="Discount"
                  unit="%"
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  hint={`A whole number, ${AUTOMATIC_DISCOUNT_RULES.percentMin} to ${AUTOMATIC_DISCOUNT_RULES.percentMax}, off the regular price.`}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <BrandsField
                  form={form}
                  name="brands"
                  max={AUTOMATIC_DISCOUNT_RULES.scopeMax}
                  disabled={!manage}
                />
                <CategoriesField
                  form={form}
                  name="categoryIds"
                  known={rule?.scope.categories}
                  max={AUTOMATIC_DISCOUNT_RULES.scopeMax}
                  disabled={!manage}
                />
              </div>
              <p className="text-13 text-ink-muted" aria-live="polite">
                {!scoped
                  ? SCOPE_NEEDED
                  : brands.length > 0 && categoryIds.length > 0
                    ? BOTH_HINT
                    : "Every product of what is chosen here is reduced, new ones included."}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <ExcludedProductsField form={form} disabled={!manage} />
                <ExcludedVariantsField form={form} disabled={!manage} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <BerlinDateTimeField
                  form={form}
                  name="startsAt"
                  label="Start"
                  required={Boolean(rule)}
                  optional={!rule}
                  hint={
                    rule ? "German time." : "Empty: from now on. German time."
                  }
                />
                <BerlinDateTimeField
                  form={form}
                  name="endsAt"
                  label="End"
                  optional
                  hint="Empty: until it is switched off or deleted. German time."
                />
              </div>
              <SwitchField
                form={form}
                name="isActive"
                label={active ? "Active" : "Switched off"}
                disabled={!manage}
                hint="Off: the rule reduces nothing, whatever its period."
              />
            </fieldset>
            <FormError state={state} />
          </CardBody>
        </Card>
        <div className="flex min-w-0 flex-col gap-6">
          {aside}
          <HelpCard />
        </div>
      </div>

      <RulePreview
        subject={subject}
        waiting={!untouched && draft !== rested}
        exclusions={exclusions}
        placeholder={
          scoped
            ? "Enter the percentage to see the products and their prices."
            : "Choose a brand or a category, and the percentage, to see the products and their prices."
        }
        description={
          rule && untouched
            ? "The products of the rule as it is saved: what each pack size costs now, and why one does not get the discount."
            : "What the rule would do, before it is saved: every product in its brands and categories with its pack sizes. Nothing changes by looking."
        }
      />

      <div className="flex flex-wrap items-center justify-end gap-2">
        {rule ? (
          <Button
            variant="ghost"
            size="lg"
            disabled={!dirty || pending}
            onClick={() => form.reset(ruleDefaults(rule))}
          >
            Discard changes
          </Button>
        ) : (
          <Button asChild variant="ghost" size="lg">
            <Link href={routes.automaticDiscounts}>Cancel</Link>
          </Button>
        )}
        <ActionButton
          type="submit"
          permission="discounts.manage"
          variant="primary"
          size="lg"
          loading={pending}
          blocked={scoped ? null : SCOPE_NEEDED}
          disabled={Boolean(rule) && !dirty}
        >
          {rule ? "Save changes" : "Create the rule"}
        </ActionButton>
      </div>
    </form>
  );
}

// --- The facts ------------------------------------------------------------------------

function FactsCard({ rule }: { rule: AutomaticDiscount }) {
  return (
    <Card aria-label="Facts">
      <CardHeader title="State and reach" />
      <CardBody>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
          <Fact label="State">
            <StatusBadge kind="automaticDiscount" value={rule.state} />
          </Fact>
          <Fact label="Discount">
            <span className="tabular">{percentText(rule.percent)}</span>
          </Fact>
          <Fact label="Applies to">{scopeText(rule.scope)}</Fact>
          <Fact label="At this moment">
            {appliedText(rule.applied)}
            <span className="block text-xs text-ink-subtle">
              Fewer than its brands and categories hold when exclusions, lower
              sale prices or a higher automatic discount keep pack sizes.
            </span>
          </Fact>
          <Fact label="Period">{rulePeriodText(rule, formatDateTime)}</Fact>
          <Fact label="Created by">
            {rule.createdBy ? (
              <AdminName id={rule.createdBy.id} admin={rule.createdBy} />
            ) : (
              <span className="text-ink-subtle">—</span>
            )}
          </Fact>
          <Fact label="Created">
            <DateTime value={rule.createdAt} />
          </Fact>
          <Fact label="Last change">
            <DateTime value={rule.updatedAt} />
          </Fact>
        </dl>
      </CardBody>
    </Card>
  );
}

// --- The pages --------------------------------------------------------------------------

/** The page of an automatic discount: its form, its facts and its preview. */
export function AutomaticDiscountView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const remove = useDeleteAutomaticDiscount();
  const [deleting, setDeleting] = useState(false);
  const [gone, setGone] = useState(false);
  const rule = useAutomaticDiscount(id, !gone);
  const data = rule.data;

  if (pageFailed(rule)) {
    return (
      <RequirePermission permission="discounts.read">
        <PageHeader title="Automatic discount" back={back} />
        <div className={gutter}>
          {hasErrorCode(rule.error, "AUTOMATIC_DISCOUNT_NOT_FOUND") ? (
            <EmptyState
              icon={<CirclePercent />}
              title="This automatic discount does not exist"
            >
              It may have been deleted. The list has every automatic discount.
            </EmptyState>
          ) : (
            <Alert
              tone="danger"
              title="The automatic discount could not be loaded"
              actions={
                <Button onClick={() => void rule.refetch()}>Try again</Button>
              }
            >
              {errorMessage(rule.error)}
            </Alert>
          )}
        </div>
      </RequirePermission>
    );
  }
  if (!data) {
    return (
      <RequirePermission permission="discounts.read">
        <PageHeader title={<Skeleton className="h-9 w-48" />} back={back} />
        <PageBody>
          <Skeleton className="h-96 rounded-lg" />
          <Skeleton className="h-40 rounded-lg" />
        </PageBody>
      </RequirePermission>
    );
  }

  return (
    <RequirePermission permission="discounts.read">
      <PageHeader
        back={back}
        title={data.name}
        badges={<StatusBadge kind="automaticDiscount" value={data.state} />}
        description={
          <>
            {percentText(data.percent)} · {scopeText(data.scope)} ·{" "}
            {appliedText(data.applied)}
          </>
        }
        actions={
          <ActionButton
            permission="discounts.manage"
            variant="danger-outline"
            icon={<Trash2 />}
            onClick={() => setDeleting(true)}
          >
            Delete
          </ActionButton>
        }
      />
      <PageBody>
        <RuleForm key={data.id} rule={data} aside={<FactsCard rule={data} />} />
      </PageBody>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete the automatic discount ${data.name}?`}
        description="The prices it gives are the regular prices, or the sale prices entered on the pack sizes, again at once. Orders made meanwhile keep what was paid."
        confirmLabel="Delete the rule"
        tone="danger"
        onConfirm={async () => {
          setGone(true);
          try {
            await remove.mutateAsync(data.id);
          } catch (error) {
            // Deleted by someone else meanwhile: it is gone, which was the aim.
            if (!hasErrorCode(error, "AUTOMATIC_DISCOUNT_NOT_FOUND")) {
              setGone(false);
              throw error;
            }
          }
          notify.success(`${data.name} deleted`, "The prices went back.");
          router.push(routes.automaticDiscounts);
        }}
      />
    </RequirePermission>
  );
}

/** A new automatic discount: the form with its preview; its page opens once it exists. */
export function AutomaticDiscountNewView() {
  const router = useRouter();
  return (
    <RequirePermission permission="discounts.manage">
      <PageHeader
        back={back}
        title="New automatic discount"
        description="A rule that reduces the prices of brands and categories in the retail shop without a code. The preview shows what it would do before it is saved."
      />
      <PageBody>
        <RuleForm
          onCreated={(created) =>
            router.push(routes.automaticDiscount(created.id))
          }
        />
      </PageBody>
    </RequirePermission>
  );
}
