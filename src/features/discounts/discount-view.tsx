"use client";

import { BadgePercent, Power, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { Pagination } from "@/components/data/pagination";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import {
  AdminName,
  CopyButton,
  DateTime,
  Money,
} from "@/components/domain/values";
import {
  BerlinDateTimeField,
  MoneyField,
  SwitchField,
  UnitField,
  UnsavedGuard,
} from "@/components/form/fields";
import {
  FormError,
  SelectField,
  TextField,
  useFollowRecord,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RadioGroup, RadioItem } from "@/components/ui/controls";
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
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  DISCOUNT_RULES,
  type CustomerEligibility,
  type DiscountCode,
  type DiscountUse,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { formatDateTime } from "@/lib/format/dates";
import { plural } from "@/lib/format/names";
import { pageFailed } from "@/lib/query/page-state";
import { routes } from "@/lib/routes";
import {
  discountDefaults,
  discountErrorField,
  discountSchema,
  losesEmails,
  toDiscountInput,
  toDiscountPatch,
  type DiscountFormValues,
} from "./discount-schema";
import { switchedText } from "./discounts-view";
import { EligibilityField } from "./eligibility-fields";
import {
  useCreateDiscount,
  useDeleteDiscount,
  useDiscount,
  useDiscountUses,
  useUpdateDiscount,
} from "./queries";
import {
  ELIGIBILITY_LABEL,
  eligibilityText,
  inUse,
  inUseText,
  periodText,
  usesText,
  valueText,
} from "./rules";
import {
  BOTH_HINT,
  BrandsField,
  CategoriesField,
  scopeText,
} from "./scope-fields";
import { FORM_HINT, StripeCheckoutCard, formBlockers } from "./stripe";

const back = { href: routes.discounts, label: "Discount codes" };

/** The fields of the API's `VALIDATION_FAILED` details, as the form names them. */
const ALIASES = { expiresAt: "expiresAt", startsAt: "startsAt" };

// --- The form ----------------------------------------------------------------------

function DiscountForm({
  code,
  onCreated,
}: {
  /** Set when an existing code is changed. */
  code?: DiscountCode;
  onCreated?: (code: DiscountCode) => void;
}) {
  const manage = useCan()("discounts.manage");
  const create = useCreateDiscount();
  const update = useUpdateDiscount();
  const form = useZodForm(discountSchema, {
    defaultValues: discountDefaults(code),
  });
  const dirty = form.formState.isDirty;
  const locked = code ? inUse(code) : false;
  // The email addresses the saved code has. A save that makes the code one
  // for other customers removes them (26, section 2.2): it asks first.
  const storedEmails =
    code?.customerEligibility === "emails" ? code.eligibleEmails.length : 0;
  const [removingFor, setRemovingFor] = useState<CustomerEligibility | null>(
    null,
  );
  const removalConfirmed = useRef(false);

  // The code changed underneath (the switch in the header or in the list,
  // another admin): the form follows in every field that was not touched.
  // The save sends what differs from the code as it is now, so a field that
  // still held the older value would be sent as a change and undo the other
  // one (switch a code off, edit its note, and it was on again).
  useFollowRecord(form, code, discountDefaults);

  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: DiscountFormValues) => {
      try {
        if (code) {
          const patch = toDiscountPatch(values, code);
          if (Object.keys(patch).length === 0) {
            notify.info(
              "Nothing to save",
              "The code already has these values.",
            );
            // Typed another way (5 for 5.00): the form is the code again.
            form.reset(discountDefaults(code));
            return;
          }
          if (losesEmails(patch, code) && !removalConfirmed.current) {
            setRemovingFor(values.customerEligibility);
            return;
          }
          const saved = await update.mutateAsync({ id: code.id, ...patch });
          notify.success(`${saved.code} saved`);
          form.reset(discountDefaults(saved));
          return;
        }
        const created = await create.mutateAsync(toDiscountInput(values));
        notify.success(
          `${created.code} created`,
          values.generate
            ? "The API made the code. Customers enter it on the checkout page."
            : "Customers enter it on the checkout page.",
        );
        form.reset(discountDefaults(created));
        onCreated?.(created);
      } catch (error) {
        const field = discountErrorField(error);
        if (!field) throw error;
        form.setError(
          field,
          { type: "server", message: errorMessage(error) },
          { shouldFocus: true },
        );
      }
    },
    { aliases: ALIASES },
  );

  const type = form.watch("type");
  const generate = form.watch("generate");
  const active = form.watch("isActive");
  const saleItems = form.watch("appliesToSaleItems");
  const once = form.watch("oncePerCustomer");
  const scopeMode = form.watch("scopeMode");
  const categoryIds = form.watch("categoryIds");
  const brands = form.watch("brands");
  const scopedBoth = categoryIds.length > 0 && brands.length > 0;
  // A hint, not a check: what the rules chosen so far mean for the code
  // field of Stripe's payment page (26, "The code at Stripe").
  const cartOnly =
    formBlockers({
      type,
      scopeMode,
      categoryIds,
      brands,
      appliesToSaleItems: saleItems,
      customerEligibility: form.watch("customerEligibility"),
      oncePerCustomer: once,
    }).length > 0;
  const scopeId = useId();

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex min-w-0 flex-col gap-6"
    >
      {/* A new code leaves for its own page once it is created; an existing
          one is guarded whenever it differs from what is saved. */}
      <UnsavedGuard
        when={dirty && !(!code && form.formState.isSubmitSuccessful)}
      />
      <Card aria-label="Discount code">
        <CardHeader
          title={code ? "Discount code" : "New discount code"}
          description={
            code
              ? "Only what you change is saved. Orders made with the code keep what they were given."
              : "What the customer types on the checkout page, and what it gives: something off the goods, or a free delivery."
          }
        />
        <CardBody className="flex flex-col gap-4">
          <fieldset disabled={!manage} className="flex min-w-0 flex-col gap-4">
            <legend className="sr-only">Discount code</legend>
            <TextField
              form={form}
              name="code"
              label="Code"
              required={!generate}
              disabled={locked || generate}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={DISCOUNT_RULES.codeMaxLength}
              className="font-mono uppercase"
              aside={
                !code && manage ? (
                  generate ? (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() =>
                        form.setValue("generate", false, { shouldDirty: true })
                      }
                    >
                      Type it instead
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() => {
                        form.setValue("code", "", { shouldDirty: true });
                        form.clearErrors("code");
                        form.setValue("generate", true, { shouldDirty: true });
                      }}
                    >
                      Generate
                    </Button>
                  )
                ) : null
              }
              hint={
                locked && code
                  ? `Orders were made with this code (${inUseText(code)}), so its text cannot change.`
                  : generate
                    ? `The API makes a code of ${DISCOUNT_RULES.generatedLength} characters when the code is created.`
                    : `${DISCOUNT_RULES.codeMinLength} to ${DISCOUNT_RULES.codeMaxLength} letters, digits and hyphens. Customers may type it in any case.`
              }
            />
            <TextField
              form={form}
              name="note"
              label="Note"
              optional
              maxLength={DISCOUNT_RULES.noteMaxLength}
              hint="For the team only; customers never see it."
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField form={form} name="type" label="Kind" required>
                <option value="percent">Percentage of the goods</option>
                <option value="fixed">Fixed amount</option>
                <option value="free_delivery">Free delivery</option>
              </SelectField>
              {type === "free_delivery" ? (
                // No value to type: the API stores 0 for this kind (34).
                <p className="glass-inset self-end rounded-lg px-3 py-2 text-13 text-ink-muted">
                  Nothing comes off the goods: the delivery of the order is
                  free.
                </p>
              ) : type === "percent" ? (
                <UnitField
                  form={form}
                  name="value"
                  label="Percentage"
                  unit="%"
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  hint={`A whole number, ${DISCOUNT_RULES.percentMin} to ${DISCOUNT_RULES.percentMax}.`}
                />
              ) : (
                <MoneyField
                  form={form}
                  name="value"
                  label="Amount"
                  required
                  hint="Never more than the goods it applies to."
                />
              )}
            </div>
            {type === "free_delivery" ? (
              <p className="text-13 text-ink-muted">
                While delivery is priced by the box, such a code makes every box
                of the order free, however many it needs. Give it a minimum
                goods value or a maximum number of uses if that matters.
              </p>
            ) : (
              <SwitchField
                form={form}
                name="appliesToSaleItems"
                label={
                  saleItems
                    ? "Applies to products on sale"
                    : "Products on sale are left out"
                }
                disabled={!manage}
                hint="Off: lines sold at a reduced price get no discount."
              />
            )}
            {/* Free delivery is for the order: it has no products to choose (26, 2.1). */}
            {type === "free_delivery" ? null : (
              <div
                role="group"
                aria-labelledby={`${scopeId}-title`}
                className="flex min-w-0 flex-col gap-3"
              >
                <span
                  id={`${scopeId}-title`}
                  className="text-13 font-medium text-ink"
                >
                  Applies to
                </span>
                <RadioGroup
                  aria-labelledby={`${scopeId}-title`}
                  value={scopeMode}
                  disabled={!manage}
                  onValueChange={(value) => {
                    form.setValue("scopeMode", value as "all" | "selected", {
                      shouldDirty: true,
                    });
                    form.clearErrors("categoryIds");
                  }}
                  className="gap-2"
                >
                  <div className="flex items-center gap-2.5">
                    <RadioItem id={`${scopeId}-all`} value="all" />
                    <label
                      htmlFor={`${scopeId}-all`}
                      className="text-sm font-medium text-ink"
                    >
                      All products
                    </label>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <RadioItem id={`${scopeId}-selected`} value="selected" />
                    <label
                      htmlFor={`${scopeId}-selected`}
                      className="text-sm font-medium text-ink"
                    >
                      Selected categories and brands
                    </label>
                  </div>
                </RadioGroup>
                {scopeMode === "selected" ? (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <CategoriesField
                        form={form}
                        name="categoryIds"
                        known={code?.scope.categories}
                        max={DISCOUNT_RULES.scopeMax}
                        disabled={!manage}
                      />
                      <BrandsField
                        form={form}
                        name="brands"
                        max={DISCOUNT_RULES.scopeMax}
                        disabled={!manage}
                      />
                    </div>
                    <p className="text-13 text-ink-muted" aria-live="polite">
                      {scopedBoth
                        ? BOTH_HINT
                        : "Only the products chosen here get the discount; the rest of the cart is paid in full."}
                    </p>
                  </>
                ) : null}
              </div>
            )}
            <EligibilityField
              form={form}
              storedEmails={storedEmails}
              disabled={!manage}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <MoneyField
                form={form}
                name="minOrderValue"
                label="Minimum goods value"
                optional
                hint="What the goods must be worth before the discount, delivery not counted."
              />
              <TextField
                form={form}
                name="maxUses"
                label="Maximum uses"
                optional
                inputMode="numeric"
                autoComplete="off"
                hint="How often the code may be used in all. Empty: no limit."
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <BerlinDateTimeField
                form={form}
                name="startsAt"
                label="Start"
                optional
                hint="Empty: from now on. German time."
              />
              <BerlinDateTimeField
                form={form}
                name="expiresAt"
                label="End"
                optional
                hint="Empty: without end. German time."
              />
            </div>
            <SwitchField
              form={form}
              name="oncePerCustomer"
              label={
                once ? "Once per customer" : "Any number of times per customer"
              }
              disabled={!manage}
              hint="On: a customer may pay one order with it. An order given up unpaid does not count."
            />
            <SwitchField
              form={form}
              name="isActive"
              label={active ? "Switched on" : "Switched off"}
              disabled={!manage}
              hint="Off: the shop does not take the code, whatever else. Orders that used it are not affected."
            />
          </fieldset>
          <p
            aria-live="polite"
            className="glass-inset rounded-lg px-3 py-2 text-13 text-ink-muted"
          >
            {cartOnly ? FORM_HINT.cartOnly : FORM_HINT.both}
          </p>
          <FormError state={state} />
        </CardBody>
      </Card>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {code ? (
          <Button
            variant="ghost"
            size="lg"
            disabled={!dirty || pending}
            onClick={() => form.reset(discountDefaults(code))}
          >
            Discard changes
          </Button>
        ) : (
          <Button asChild variant="ghost" size="lg">
            <Link href={routes.discounts}>Cancel</Link>
          </Button>
        )}
        <ActionButton
          type="submit"
          permission="discounts.manage"
          variant="primary"
          size="lg"
          loading={pending}
          disabled={Boolean(code) && !dirty}
        >
          {code ? "Save changes" : "Create the code"}
        </ActionButton>
      </div>
      {code ? (
        <ConfirmDialog
          open={removingFor !== null}
          onOpenChange={(open) => {
            if (!open) setRemovingFor(null);
          }}
          title={`Remove the ${plural(storedEmails, "email address", "email addresses")} of ${code.code}?`}
          description={`The code is saved for "${ELIGIBILITY_LABEL[removingFor ?? "all"]}". The API keeps addresses only for "${ELIGIBILITY_LABEL.emails}", so the ${storedEmails === 1 ? "address is" : "addresses are"} removed with this save. To limit the code to email addresses again, they must be entered again.`}
          confirmLabel="Save and remove the addresses"
          tone="danger"
          onConfirm={async () => {
            // The same save as the button, with its checks and its errors
            // at the fields; this time it does not ask.
            removalConfirmed.current = true;
            try {
              await onSubmit();
            } finally {
              removalConfirmed.current = false;
            }
          }}
        />
      ) : null}
    </form>
  );
}

// --- The facts and the uses -----------------------------------------------------------

function FactsCard({ code }: { code: DiscountCode }) {
  return (
    <Card aria-label="Facts">
      <CardHeader title="Uses and state" />
      <CardBody>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          <Fact label="State">
            <StatusBadge kind="discount" value={code.state} />
          </Fact>
          <Fact label="Discount">
            <span className="tabular">{valueText(code)}</span>
          </Fact>
          <Fact label="Period">{periodText(code, formatDateTime)}</Fact>
          {code.type === "free_delivery" ? null : (
            <Fact label="Applies to">{scopeText(code.scope)}</Fact>
          )}
          <Fact label="Customers">{eligibilityText(code)}</Fact>
          <Fact label="Paid orders">
            <span className="tabular">{code.usedCount}</span>
          </Fact>
          <Fact label="At checkout now">
            <span className="tabular">{code.reservedCount}</span>
            <span className="block text-xs text-ink-subtle">
              Held while a customer is at the payment page. Released by itself
              if the payment does not come.
            </span>
          </Fact>
          <Fact label="Remaining">
            <span className="tabular">
              {code.remainingUses === null
                ? "Unlimited"
                : `${code.remainingUses} of ${code.maxUses}`}
            </span>
          </Fact>
          <Fact label="Created by">
            {code.createdBy ? (
              <AdminName id={code.createdBy.id} admin={code.createdBy} />
            ) : (
              <span className="text-ink-subtle">—</span>
            )}
          </Fact>
          <Fact label="Created">
            <DateTime value={code.createdAt} />
          </Fact>
          <Fact label="Last change">
            <DateTime value={code.updatedAt} />
          </Fact>
          {code.customerEligibility === "emails" ? (
            <Fact label="Email addresses" className="col-span-full">
              <ul
                aria-label={`Email addresses of ${code.code}`}
                className="glass-inset mt-1 grid max-h-48 gap-x-6 gap-y-1 overflow-y-auto rounded-lg px-3 py-2 sm:grid-cols-2"
              >
                {code.eligibleEmails.map((email) => (
                  <li key={email} className="truncate" title={email}>
                    {email}
                  </li>
                ))}
              </ul>
            </Fact>
          ) : null}
        </dl>
      </CardBody>
    </Card>
  );
}

const PAGE_SIZE = 25;

/**
 * The uses stand beside the form, in half the page. Six columns need about
 * 750 px. Where the card is narrower (`@3xl` of its body), the table keeps
 * "Order", "Taken off" and "State": the customer and the time of the order
 * stand with the order number, the time it was settled under the state.
 * Nothing leaves the card and nothing scrolls sideways.
 */
const useColumns: Column<DiscountUse>[] = [
  {
    id: "order",
    header: "Order",
    cell: ({ row }) => (
      <>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <Link
            href={routes.order(row.original.orderId)}
            className="font-semibold whitespace-nowrap text-link hover:underline"
          >
            {row.original.orderNumber}
          </Link>
          <span className="text-xs text-ink-subtle @3xl:hidden">
            <span className="sr-only">Ordered </span>
            <DateTime value={row.original.at} short />
          </span>
        </div>
        <div
          className="truncate text-xs text-ink-muted @3xl:hidden"
          title={row.original.customer.email}
        >
          {row.original.customer.email}
        </div>
      </>
    ),
    meta: {
      skeleton: "w-20",
      // Narrow: the column takes the room the others leave, and an address
      // longer than that is cut with "…" instead of widening the table.
      className: "w-full max-w-0 @3xl:w-auto @3xl:max-w-none",
    },
  },
  {
    id: "customer",
    header: "Customer",
    cell: ({ row }) => (
      <span
        className="block max-w-56 truncate text-ink-muted"
        title={row.original.customer.email}
      >
        {row.original.customer.email}
      </span>
    ),
    meta: { from: "@3xl", skeleton: "w-40" },
  },
  {
    id: "amount",
    header: "Taken off",
    cell: ({ row }) => <Money cents={row.original.amount} />,
    meta: { align: "right", skeleton: "w-14", className: "whitespace-nowrap" },
  },
  {
    id: "state",
    header: "State",
    cell: ({ row }) => (
      <div className="flex flex-col items-start gap-0.5">
        <StatusBadge kind="discountUse" value={row.original.state} />
        {row.original.settledAt ? (
          <span className="text-xs text-ink-subtle @3xl:hidden">
            <span className="sr-only">Settled </span>
            <DateTime value={row.original.settledAt} short />
          </span>
        ) : null}
      </div>
    ),
    meta: { skeleton: "w-24", className: "whitespace-nowrap" },
  },
  {
    id: "at",
    header: "Ordered",
    cell: ({ row }) => (
      <DateTime value={row.original.at} short className="text-ink-muted" />
    ),
    meta: { from: "@3xl", skeleton: "w-20" },
  },
  {
    id: "settled",
    header: "Settled",
    cell: ({ row }) =>
      row.original.settledAt ? (
        <DateTime
          value={row.original.settledAt}
          short
          className="text-ink-muted"
        />
      ) : (
        <span className="text-ink-subtle">—</span>
      ),
    meta: { from: "@3xl", skeleton: "w-20" },
  },
];

/** The uses of a free-delivery code: without "Taken off", which is always €0.00. */
const freeDeliveryUseColumns = useColumns.filter(
  (column) => column.id !== "amount",
);

function UsesCard({
  code,
  paused = false,
}: {
  code: DiscountCode;
  /** The code is being deleted: the uses are not asked for again. */
  paused?: boolean;
}) {
  const [page, setPage] = useState(1);
  const uses = useDiscountUses(code.id, { page, limit: PAGE_SIZE }, !paused);
  const data = uses.data;
  // A free-delivery code takes nothing off the goods (34): the amount of
  // every use is 0, and what it saved a customer stands on the order.
  const freeDelivery = code.type === "free_delivery";
  return (
    <Card id="uses" aria-label="Uses" className="scroll-mt-20">
      <CardHeader
        title="Uses"
        description={
          freeDelivery
            ? "Every order made with the code, newest first. A use waits for the payment, is counted once paid, and is given back when the order was given up unpaid. What the free delivery saved the customer is on each order."
            : "Every order made with the code, newest first. A use waits for the payment, is counted once paid, and is given back when the order was given up unpaid."
        }
      />
      <CardBody className="@container">
        <DataTable
          caption={`Uses of ${code.code}`}
          columns={freeDelivery ? freeDeliveryUseColumns : useColumns}
          data={data?.items}
          getRowId={(use) => use.id}
          refreshing={uses.isPlaceholderData}
          error={uses.error}
          onRetry={() => void uses.refetch()}
          empty={
            <p className="p-4 text-13 text-ink-muted">
              No order was made with this code yet.
            </p>
          }
          footer={
            data ? <Pagination {...data} noun="use" onPage={setPage} /> : null
          }
        />
      </CardBody>
    </Card>
  );
}

// --- The pages --------------------------------------------------------------------------

/** The page of a discount code: its form, its counts and the orders made with it. */
export function DiscountView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const update = useUpdateDiscount();
  const remove = useDeleteDiscount();
  const [deleting, setDeleting] = useState(false);
  const [switchingOff, setSwitchingOff] = useState(false);
  const [gone, setGone] = useState(false);
  const code = useDiscount(id, !gone);
  const data = code.data;

  if (pageFailed(code)) {
    return (
      <RequirePermission permission="discounts.read">
        <PageHeader title="Discount code" back={back} />
        <div className={gutter}>
          {hasErrorCode(code.error, "DISCOUNT_NOT_FOUND") ? (
            <EmptyState
              icon={<BadgePercent />}
              title="This code does not exist"
            >
              It may have been deleted. The list has every discount code.
            </EmptyState>
          ) : (
            <Alert
              tone="danger"
              title="The code could not be loaded"
              actions={
                <Button onClick={() => void code.refetch()}>Try again</Button>
              }
            >
              {errorMessage(code.error)}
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

  const used = inUse(data);

  return (
    <RequirePermission permission="discounts.read">
      <PageHeader
        back={back}
        title={
          <span className="inline-flex items-center gap-2">
            <span className="font-mono">{data.code}</span>
            <CopyButton
              value={data.code}
              label={`Copy the code ${data.code}`}
            />
          </span>
        }
        badges={<StatusBadge kind="discount" value={data.state} />}
        description={
          <>
            {valueText(data)} · {usesText(data)}
            {data.note ? ` · ${data.note}` : ""}
          </>
        }
        actions={
          used ? (
            <ActionButton
              permission="discounts.manage"
              variant="danger-outline"
              icon={<Power />}
              blocked={
                data.isActive ? null : "The code is switched off already."
              }
              onClick={() => setSwitchingOff(true)}
            >
              Switch off
            </ActionButton>
          ) : (
            <ActionButton
              permission="discounts.manage"
              variant="danger-outline"
              icon={<Trash2 />}
              onClick={() => setDeleting(true)}
            >
              Delete
            </ActionButton>
          )
        }
      />
      <PageBody>
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <DiscountForm key={data.id} code={data} />
          <div className="flex min-w-0 flex-col gap-6">
            <FactsCard code={data} />
            <StripeCheckoutCard code={data} />
            <UsesCard code={data} paused={gone} />
          </div>
        </div>
      </PageBody>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete the code ${data.code}?`}
        description="It is removed for good. No order was made with it."
        confirmLabel="Delete the code"
        tone="danger"
        onConfirm={async () => {
          setGone(true);
          try {
            await remove.mutateAsync(data.id);
          } catch (error) {
            setGone(false);
            throw error;
          }
          notify.success(`${data.code} deleted`);
          router.push(routes.discounts);
        }}
        errorHelp={(error) =>
          hasErrorCode(error, "DISCOUNT_IN_USE") ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setDeleting(false);
                setSwitchingOff(true);
              }}
            >
              Switch it off instead
            </Button>
          ) : null
        }
      />
      <ConfirmDialog
        open={switchingOff}
        onOpenChange={setSwitchingOff}
        title={`Switch off ${data.code}?`}
        description={`The shop stops taking the code at once. It stays for the order history: ${plural(data.usedCount, "paid order")}${data.reservedCount > 0 ? ` and ${plural(data.reservedCount, "order")} waiting for payment` : ""} were made with it, and they keep their discount. Switch it on again whenever you like.`}
        confirmLabel="Switch off"
        tone="danger"
        onConfirm={async () => {
          const saved = await update.mutateAsync({
            id: data.id,
            isActive: false,
          });
          notify.success(...switchedText(saved));
        }}
      />
    </RequirePermission>
  );
}

/** A new discount code: the form alone; its page opens once it exists. */
export function DiscountNewView() {
  const router = useRouter();
  return (
    <RequirePermission permission="discounts.manage">
      <PageHeader
        back={back}
        title="New discount code"
        description="A code for the checkout page of the retail shop. Its uses are counted on its page once it exists."
      />
      <PageBody className="max-w-3xl">
        <DiscountForm
          onCreated={(created) => router.push(routes.discount(created.id))}
        />
      </PageBody>
    </RequirePermission>
  );
}
