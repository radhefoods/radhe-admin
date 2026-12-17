"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, UserPlus } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { UnsavedGuard } from "@/components/form/fields";
import { RequirePermission } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { isSessionError, isUnexpectedError } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import {
  BILLING_LIMITS,
  BILLING_WRITABLE_KINDS,
  type BillingContactLookupRow,
  type BillingDocumentResult,
  type BillingMissingDetail,
  type BillingTotals,
  type BillingPreviewInput,
  type BillingProductRow,
  type BillingSettings,
  type BillingWritableKind,
  type Id,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { berlinDay } from "@/lib/format/dates";
import { useDebounced } from "@/lib/hooks/use-debounced";
import { routes } from "@/lib/routes";
import { billingMissingText } from "../error-text";
import {
  DayControl,
  NumberControl,
  SelectControl,
  TextControl,
  TextareaControl,
} from "../fields";
import { Amount, CustomerTypeTag, RecordState } from "../parts";
import { SuggestInput } from "../suggest";
import { useBilling } from "../use-billing";
import {
  EMPTY_BUYER,
  buildDocument,
  draftOfDocument,
  emptyLine,
  isBlankLine,
  lineField,
  lineOfProduct,
  newDraft,
  pickedOf,
  previewOf,
  sortProblems,
  taxTreatmentsOf,
  type BuyerDraft,
  type DocumentDraft,
  type FieldErrors,
  type LineDraft,
  type PickedParty,
} from "./document-model";
import {
  useBillingDocument,
  useBillingPreview,
  useBillingSettings,
  useContactLookup,
  useCreateDocument,
  useIssueDocument,
  useProductLookup,
  useUpdateDocument,
} from "./queries";

type Change = (changes: Partial<DocumentDraft>) => void;

/** `43227 Musterstadt`: a line of an address that is postcode and town. */
const POSTCODE_LINE = /^(\d{4,6})\s+(.+)$/;

/**
 * The address lines of a webshop customer as fields. The lookup answers
 * lines, not fields: the admin sees the result and corrects it before it
 * is saved.
 */
function buyerOfLines(picked: PickedParty): BuyerDraft {
  const buyer: BuyerDraft = {
    ...EMPTY_BUYER,
    name: picked.name,
    contactPerson: picked.contactPerson ?? "",
    countryCode: picked.countryCode,
    email: picked.email ?? "",
    vatId: picked.vatId ?? "",
  };
  const rest: string[] = [];
  for (const line of picked.addressLines) {
    const place = POSTCODE_LINE.exec(line.trim());
    if (place && buyer.postalCode === "") {
      buyer.postalCode = place[1] ?? "";
      buyer.city = place[2] ?? "";
    } else if (line.trim() !== picked.name && line.trim() !== "") {
      rest.push(line.trim());
    }
  }
  buyer.street = rest[0] ?? "";
  buyer.additionalLine = rest.slice(1).join(", ");
  return buyer;
}

// --- Customer -------------------------------------------------------------------

function CustomerSection({
  draft,
  change,
  errors,
  editing,
  onOpenBuyer,
  buyerLoading,
}: {
  draft: DocumentDraft;
  change: Change;
  errors: FieldErrors;
  /** A stored draft: its buyer is its own copy and stays open. */
  editing: boolean;
  onOpenBuyer: () => void;
  buyerLoading: boolean;
}) {
  const { t } = useBilling();
  const d = t.documents;
  const [query, setQuery] = useState("");
  const asked = useDebounced(query, 250);
  const lookup = useContactLookup(asked);
  const searchRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [typeChanged, setTypeChanged] = useState(false);

  const setBuyer = (changes: Partial<BuyerDraft>) =>
    change({ buyer: { ...draft.buyer, ...changes } });

  const setCustomerType = (customerType: DocumentDraft["customerType"]) => {
    if (customerType === draft.customerType) return;
    const treatments = taxTreatmentsOf(customerType);
    change({
      customerType,
      taxTreatment: treatments.includes(draft.taxTreatment)
        ? draft.taxTreatment
        : "domestic",
    });
    // The prices already typed were meant for the other kind of customer.
    setTypeChanged(draft.lines.some((line) => line.unitPrice.trim() !== ""));
  };

  const pick = (row: BillingContactLookupRow) => {
    setQuery("");
    change({ picked: pickedOf(row), buyerOpen: false, language: row.language });
    setCustomerType(row.customerType);
  };

  const searching = draft.picked === null && !draft.buyerOpen;
  const treatments = taxTreatmentsOf(draft.customerType);

  return (
    <Card>
      <CardHeader
        title={d.sectionCustomer}
        actions={
          draft.picked !== null || draft.buyerOpen ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                change({
                  picked: null,
                  buyerOpen: false,
                  buyer: { ...EMPTY_BUYER },
                });
                requestAnimationFrame(() => searchRef.current?.focus());
              }}
            >
              {draft.picked !== null ? d.changeCustomer : d.findInstead}
            </Button>
          ) : null
        }
      />
      <CardBody className="flex flex-col gap-4">
        {searching ? (
          <div className="flex flex-col gap-1">
            <label
              htmlFor="billing-customer-search"
              className="text-13 font-medium text-ink"
            >
              {d.customerSearch}
            </label>
            <SuggestInput
              id="billing-customer-search"
              inputRef={searchRef}
              autoFocus
              value={query}
              onChange={setQuery}
              minLength={2}
              rows={
                query.trim().length >= 2 && asked.trim() === query.trim()
                  ? lookup.data
                  : undefined
              }
              loading={lookup.isFetching || asked !== query}
              failed={lookup.isError ? d.customerFailed : null}
              emptyText={d.customerNone}
              listLabel={d.customerList}
              placeholder={d.customerSearchPlaceholder}
              rowKey={(row) => `${row.source}:${row.id}`}
              onPick={pick}
              aria-invalid={errors.party ? true : undefined}
              aria-describedby="billing-customer-hint"
              className="max-w-xl"
              renderRow={(row) => (
                <span className="flex flex-col">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium text-ink">
                      {row.name}
                    </span>
                    <CustomerTypeTag type={row.customerType} />
                    <span className="ml-auto shrink-0 text-xs text-ink-subtle">
                      {row.source === "contact"
                        ? d.sourceContact
                        : d.sourceCustomer}
                    </span>
                  </span>
                  <span className="truncate text-xs text-ink-subtle">
                    {[...row.addressLines, row.email]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </span>
              )}
              footer={(close) => (
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-13 font-semibold text-link hover:bg-ink/7"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    close();
                    change({
                      buyerOpen: true,
                      buyer: { ...EMPTY_BUYER, name: query.trim() },
                    });
                    requestAnimationFrame(() => nameRef.current?.focus());
                  }}
                >
                  <UserPlus aria-hidden="true" className="size-4" />
                  {d.newCustomer}
                </button>
              )}
            />
            {errors.party ? (
              <p role="alert" className="text-13 text-danger-fg">
                {errors.party}
              </p>
            ) : null}
            <p id="billing-customer-hint" className="text-xs text-ink-subtle">
              {d.customerSearchHint}
            </p>
            <div>
              <Button
                size="sm"
                icon={<UserPlus />}
                onClick={() => {
                  change({
                    buyerOpen: true,
                    buyer: { ...EMPTY_BUYER, name: query.trim() },
                  });
                  requestAnimationFrame(() => nameRef.current?.focus());
                }}
              >
                {d.newCustomer}
              </Button>
            </div>
          </div>
        ) : null}

        {draft.picked !== null && !draft.buyerOpen ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-ink">
                {draft.picked.name}
              </span>
              <CustomerTypeTag type={draft.customerType} />
              <span className="text-xs text-ink-subtle">
                {draft.picked.source === "contact"
                  ? d.sourceContact
                  : d.sourceCustomer}
              </span>
            </div>
            <address className="text-13 leading-relaxed text-ink-muted not-italic">
              {draft.picked.contactPerson ? (
                <span className="block">{draft.picked.contactPerson}</span>
              ) : null}
              {draft.picked.addressLines.map((line, index) => (
                // The lines of an address may repeat; their place tells them apart.
                <span key={index} className="block">
                  {line}
                </span>
              ))}
              <span className="block">{draft.picked.countryCode}</span>
              {draft.picked.email ? (
                <span className="block">{draft.picked.email}</span>
              ) : null}
              {draft.picked.vatId ? (
                <span className="block">
                  {d.buyerVatId}: {draft.picked.vatId}
                </span>
              ) : null}
            </address>
            {errors.party ? (
              <p role="alert" className="text-13 text-danger-fg">
                {errors.party}
              </p>
            ) : null}
            <div>
              <Button size="sm" loading={buyerLoading} onClick={onOpenBuyer}>
                {d.editAddress}
              </Button>
            </div>
          </div>
        ) : null}

        {draft.buyerOpen ? (
          <div className="flex flex-col gap-3">
            {draft.picked !== null ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-13 text-ink-muted">{d.addressForDocument}</p>
                {!editing ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => change({ buyerOpen: false })}
                  >
                    {d.keepAddress}
                  </Button>
                ) : null}
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <TextControl
                label={d.buyerName}
                required
                inputRef={nameRef}
                value={draft.buyer.name}
                onValue={(name) => setBuyer({ name })}
                error={errors["buyer.name"]}
                maxLength={BILLING_LIMITS.party.nameMaxLength}
              />
              <TextControl
                label={d.buyerContactPerson}
                value={draft.buyer.contactPerson}
                onValue={(contactPerson) => setBuyer({ contactPerson })}
                error={errors["buyer.contactPerson"]}
                maxLength={BILLING_LIMITS.party.contactPersonMaxLength}
              />
              <TextControl
                label={d.buyerStreet}
                value={draft.buyer.street}
                onValue={(street) => setBuyer({ street })}
                error={errors["buyer.street"]}
                maxLength={BILLING_LIMITS.party.streetMaxLength}
                autoComplete="off"
              />
              <TextControl
                label={d.buyerAdditionalLine}
                value={draft.buyer.additionalLine}
                onValue={(additionalLine) => setBuyer({ additionalLine })}
                error={errors["buyer.additionalLine"]}
                maxLength={BILLING_LIMITS.party.additionalLineMaxLength}
              />
              <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
                <TextControl
                  label={d.buyerPostalCode}
                  value={draft.buyer.postalCode}
                  onValue={(postalCode) => setBuyer({ postalCode })}
                  error={errors["buyer.postalCode"]}
                  maxLength={BILLING_LIMITS.party.postalCodeMaxLength}
                />
                <TextControl
                  label={d.buyerCity}
                  value={draft.buyer.city}
                  onValue={(city) => setBuyer({ city })}
                  error={errors["buyer.city"]}
                  maxLength={BILLING_LIMITS.party.cityMaxLength}
                />
              </div>
              <TextControl
                label={d.buyerCountry}
                hint={t.common.countryHint}
                value={draft.buyer.countryCode}
                onValue={(countryCode) => setBuyer({ countryCode })}
                error={errors["buyer.countryCode"]}
                maxLength={2}
                className="w-20"
              />
              <TextControl
                label={d.buyerEmail}
                type="email"
                value={draft.buyer.email}
                onValue={(email) => setBuyer({ email })}
                error={errors["buyer.email"]}
                maxLength={BILLING_LIMITS.party.emailMaxLength}
              />
              <TextControl
                label={d.buyerVatId}
                value={draft.buyer.vatId}
                onValue={(vatId) => setBuyer({ vatId })}
                error={errors["buyer.vatId"]}
                maxLength={BILLING_LIMITS.party.vatIdMaxLength}
              />
              <TextControl
                label={d.buyerReference}
                hint={d.buyerReferenceHint}
                value={draft.buyer.buyerReference}
                onValue={(buyerReference) => setBuyer({ buyerReference })}
                error={errors["buyer.buyerReference"]}
                maxLength={BILLING_LIMITS.party.buyerReferenceMaxLength}
              />
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
          <SelectControl
            label={d.customerTypeLabel}
            hint={d.customerTypeHint[draft.customerType]}
            value={draft.customerType}
            onValue={setCustomerType}
            error={errors.customerType}
            options={(["b2b", "b2c"] as const).map((value) => ({
              value,
              label: t.common.customerType[value],
            }))}
          />
          <SelectControl
            label={d.taxTreatmentLabel}
            value={draft.taxTreatment}
            onValue={(taxTreatment) => change({ taxTreatment })}
            error={errors.taxTreatment}
            options={treatments.map((value) => ({
              value,
              label: t.common.taxTreatment[value],
            }))}
          />
          {draft.taxTreatment === "intra_community" ? (
            <TextareaControl
              fieldClassName="sm:col-span-2"
              label={d.vatIdConfirmation}
              hint={d.vatIdConfirmationHint}
              optional
              rows={2}
              value={draft.vatIdConfirmation}
              onValue={(vatIdConfirmation) => change({ vatIdConfirmation })}
              error={errors.vatIdConfirmation}
              maxLength={BILLING_LIMITS.document.vatIdConfirmationMaxLength}
            />
          ) : null}
        </div>
        {typeChanged ? (
          <Alert tone="warning">{d.typeChanged[draft.customerType]}</Alert>
        ) : null}
      </CardBody>
    </Card>
  );
}

// --- Lines ------------------------------------------------------------------------

const LINE_GRID =
  "xl:grid-cols-[minmax(0,1fr)_5rem_4.5rem_7.5rem_5rem_6rem_6.5rem_2rem]";

/** The label of a field of a line: said above it in a card, and in the head row of the table. */
function LineLabel({
  htmlFor,
  children,
}: {
  htmlFor: string;
  children: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="text-xs font-medium text-ink-subtle xl:sr-only"
    >
      {children}
    </label>
  );
}

function LineError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-xs text-danger-fg">
      {message}
    </p>
  );
}

function LineRow({
  line,
  index,
  draft,
  settings,
  errors,
  total,
  stale,
  autoFocus,
  canRemove,
  onChange,
  onRemove,
  onEnter,
}: {
  line: LineDraft;
  index: number;
  draft: DocumentDraft;
  settings: BillingSettings;
  errors: FieldErrors;
  /** The line total the preview answered; `undefined` while there is none. */
  total: number | undefined;
  stale: boolean;
  autoFocus: boolean;
  canRemove: boolean;
  onChange: (line: LineDraft) => void;
  onRemove: () => void;
  /** Enter in the last field of the line: on to the next one. */
  onEnter: () => void;
}) {
  const { t, f, language } = useBilling();
  const d = t.documents;
  const id = `billing-line-${line.key}`;
  const quantityRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  // The list of products belongs to what is being typed, not to a line that is only passed through.
  const [searching, setSearching] = useState(false);
  const asked = useDebounced(line.description, 250);
  const lookup = useProductLookup(
    asked,
    draft.customerType,
    draft.language,
    searching,
  );
  const inStep = asked.trim() === line.description.trim();

  const pick = (row: BillingProductRow) => {
    setSearching(false);
    onChange(lineOfProduct(line, row, language));
    // A wholesale article has no price: the cursor goes there. Else to the quantity.
    requestAnimationFrame(() => {
      const next =
        row.unitPrice === null ? priceRef.current : quantityRef.current;
      next?.focus();
      next?.select();
    });
  };

  // A rate the settings no longer list stays selectable on the line that has it.
  const rates = settings.vatRates.includes(line.vatRate)
    ? settings.vatRates
    : [...settings.vatRates, line.vatRate];
  const error = (field: string) => errors[lineField(line.key, field)];
  const enter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    onEnter();
  };
  const fieldClass = (field: string) =>
    cn(
      "flex min-w-0 flex-col gap-1",
      error(field) && "[&_input]:border-danger-dot",
    );

  return (
    <li
      aria-label={d.lineNumber(index + 1)}
      className={cn(
        "glass-inset grid grid-cols-2 gap-2 rounded-lg p-3 sm:grid-cols-4",
        "xl:items-start xl:rounded-none xl:bg-transparent xl:p-0",
        LINE_GRID,
      )}
    >
      <div
        className={cn(
          fieldClass("description"),
          "col-span-2 sm:col-span-4 xl:col-span-1",
        )}
      >
        <LineLabel htmlFor={`${id}-description`}>{d.lineDescription}</LineLabel>
        <SuggestInput
          id={`${id}-description`}
          autoFocus={autoFocus}
          value={line.description}
          onChange={(description) => {
            setSearching(true);
            onChange(
              description.trim() === ""
                ? {
                    ...line,
                    description,
                    sku: "",
                    productId: null,
                    variantId: null,
                  }
                : { ...line, description },
            );
          }}
          minLength={2}
          rows={searching && inStep ? lookup.data : undefined}
          loading={searching && (lookup.isFetching || !inStep)}
          failed={searching && lookup.isError ? d.lineProductsFailed : null}
          emptyText={d.lineProductsNone}
          listLabel={d.lineProducts}
          placeholder={d.lineDescriptionPlaceholder}
          rowKey={(row) =>
            `${row.source}:${row.productId}:${row.variantId ?? ""}:${row.sku}`
          }
          onPick={pick}
          aria-invalid={error("description") ? true : undefined}
          aria-describedby={
            error("description") ? `${id}-description-error` : undefined
          }
          renderRow={(row) => (
            <span className="flex flex-col">
              <span className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate font-medium text-ink">
                  {row.description}
                </span>
                <span className="shrink-0 text-ink tabular">
                  {row.unitPrice === null
                    ? d.lineNoPrice
                    : f.money(row.unitPrice)}
                </span>
              </span>
              <span className="truncate text-xs text-ink-subtle">
                {[
                  row.source === "retail"
                    ? d.lineSourceRetail
                    : d.lineSourceWholesale,
                  row.sku,
                  f.rate(row.vatRate),
                  row.source === "wholesale"
                    ? d.lineCarton(row.unitsPerCarton)
                    : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </span>
          )}
        />
        {line.sku ? (
          <span className="text-xs text-ink-subtle">
            {d.lineSku}: {line.sku}
          </span>
        ) : null}
        <LineError
          id={`${id}-description-error`}
          message={error("description")}
        />
      </div>

      <div className={fieldClass("quantity")}>
        <LineLabel htmlFor={`${id}-quantity`}>{d.lineQuantity}</LineLabel>
        <input
          id={`${id}-quantity`}
          ref={quantityRef}
          inputMode="decimal"
          autoComplete="off"
          value={line.quantity}
          aria-invalid={error("quantity") ? true : undefined}
          aria-describedby={
            error("quantity") ? `${id}-quantity-error` : undefined
          }
          onChange={(event) =>
            onChange({ ...line, quantity: event.target.value })
          }
          onFocus={(event) => event.target.select()}
          className={lineInputClass}
        />
        <LineError id={`${id}-quantity-error`} message={error("quantity")} />
      </div>

      <div className={fieldClass("unit")}>
        <LineLabel htmlFor={`${id}-unit`}>{d.lineUnit}</LineLabel>
        <input
          id={`${id}-unit`}
          autoComplete="off"
          value={line.unit}
          maxLength={BILLING_LIMITS.document.unitMaxLength}
          aria-invalid={error("unit") ? true : undefined}
          onChange={(event) => onChange({ ...line, unit: event.target.value })}
          className={cn(lineInputClass, "text-left")}
        />
        <LineError id={`${id}-unit-error`} message={error("unit")} />
      </div>

      <div className={fieldClass("unitPrice")}>
        <LineLabel htmlFor={`${id}-price`}>
          {d.linePrice[draft.customerType]}
        </LineLabel>
        <input
          id={`${id}-price`}
          ref={priceRef}
          inputMode="decimal"
          autoComplete="off"
          value={line.unitPrice}
          aria-invalid={error("unitPrice") ? true : undefined}
          aria-describedby={
            error("unitPrice") ? `${id}-price-error` : undefined
          }
          onChange={(event) =>
            onChange({ ...line, unitPrice: event.target.value })
          }
          onKeyDown={enter}
          className={lineInputClass}
        />
        <LineError id={`${id}-price-error`} message={error("unitPrice")} />
      </div>

      <div className={fieldClass("discountPercent")}>
        <LineLabel htmlFor={`${id}-discount`}>{d.lineDiscount}</LineLabel>
        <input
          id={`${id}-discount`}
          inputMode="decimal"
          autoComplete="off"
          value={line.discountPercent}
          aria-invalid={error("discountPercent") ? true : undefined}
          aria-describedby={
            error("discountPercent") ? `${id}-discount-error` : undefined
          }
          onChange={(event) =>
            onChange({ ...line, discountPercent: event.target.value })
          }
          onKeyDown={enter}
          className={lineInputClass}
        />
        <LineError
          id={`${id}-discount-error`}
          message={error("discountPercent")}
        />
      </div>

      <div className={fieldClass("vatRate")}>
        <LineLabel htmlFor={`${id}-rate`}>{d.lineRate}</LineLabel>
        <Select
          id={`${id}-rate`}
          value={String(line.vatRate)}
          aria-invalid={error("vatRate") ? true : undefined}
          aria-describedby={error("vatRate") ? `${id}-rate-error` : undefined}
          onChange={(event) =>
            onChange({ ...line, vatRate: Number(event.target.value) })
          }
          className="tabular"
        >
          {rates.map((rate) => (
            <option key={rate} value={rate}>
              {f.rate(rate)}
            </option>
          ))}
        </Select>
        <LineError id={`${id}-rate-error`} message={error("vatRate")} />
      </div>

      <div className="flex min-w-0 flex-col gap-1 xl:items-end">
        <span className="text-xs font-medium text-ink-subtle xl:sr-only">
          {d.lineTotal}
        </span>
        <span
          className={cn(
            "flex h-ctl items-center text-sm transition-opacity",
            stale && "opacity-50",
          )}
        >
          {total === undefined ? (
            <span className="text-ink-subtle" aria-hidden="true">
              …
            </span>
          ) : (
            <Amount value={total} strong signed />
          )}
        </span>
      </div>

      <div className="flex items-end justify-end xl:items-start">
        <Button
          size="icon"
          variant="ghost"
          aria-label={d.lineRemove(index + 1)}
          disabled={!canRemove}
          onClick={onRemove}
        >
          <Trash2 />
        </Button>
      </div>
    </li>
  );
}

const lineInputClass =
  "h-ctl w-full min-w-0 rounded-ctl border border-line-strong bg-field px-2 text-right text-sm tabular text-ink shadow-card transition-[border-color,box-shadow] duration-150 hover:border-ink-subtle focus-visible:border-accent focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-offset-0 aria-invalid:border-danger-dot pointer-coarse:text-base";

// --- The bill --------------------------------------------------------------------

/** The bill as the preview answered it. Nothing here is worked out by the panel. */
export function BillTable({
  totals,
  stale = false,
}: {
  totals: BillingTotals;
  /** A newer bill is on its way: this one is shown paler. */
  stale?: boolean;
}) {
  const { t, f } = useBilling();
  const d = t.documents;
  const withShipping = totals.shipping !== 0;
  return (
    <div className={cn("transition-opacity", stale && "opacity-60")}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-80 text-13">
          <caption className="sr-only">{d.sectionBill}</caption>
          <thead>
            <tr className="text-left text-xs font-medium text-ink-subtle">
              <th scope="col" className="py-1 pr-3 font-medium">
                {d.billByRate}
              </th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">
                {d.billNet}
              </th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">
                {d.billVat}
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                {d.billGross}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {totals.byRate.map((rate) => (
              <tr key={rate.vatRate}>
                <th
                  scope="row"
                  className="py-1.5 pr-3 text-left font-medium text-ink"
                >
                  {d.billRate(f.rate(rate.vatRate))}
                  {withShipping ? (
                    <span className="block text-xs font-normal text-ink-subtle">
                      {d.billGoods} {f.money(rate.goods)}, {d.billShippingShare}{" "}
                      {f.money(rate.shipping)}
                    </span>
                  ) : null}
                </th>
                <td className="py-1.5 pr-3 text-right align-top">
                  <Amount value={rate.net} />
                </td>
                <td className="py-1.5 pr-3 text-right align-top">
                  <Amount value={rate.vat} />
                </td>
                <td className="py-1.5 text-right align-top">
                  <Amount value={rate.gross} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-line-strong">
            <tr>
              <th
                scope="row"
                className="pt-2 pr-3 text-left font-semibold text-ink"
              >
                {t.common.total}
              </th>
              <td className="pt-2 pr-3 text-right">
                <Amount value={totals.net} strong />
              </td>
              <td className="pt-2 pr-3 text-right">
                <Amount value={totals.vat} strong />
              </td>
              <td className="pt-2 text-right">
                <Amount value={totals.gross} strong className="text-base" />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink-subtle">
        {totals.pricesIncludeVat ? d.billPricesGross : d.billPricesNet}
      </p>
    </div>
  );
}

// --- The form ---------------------------------------------------------------------

/** A value that follows another after a short pause, with what belongs to it. */
function useAskedPreview(draft: DocumentDraft, language: "de" | "en") {
  const current = useMemo(() => previewOf(draft, language), [draft, language]);
  const signature = useMemo(() => JSON.stringify(current), [current]);
  const askedSignature = useDebounced(signature, 350);
  const asked = useMemo(
    () =>
      JSON.parse(askedSignature) as {
        input: BillingPreviewInput;
        keys: string[];
      } | null,
    [askedSignature],
  );
  return {
    asked,
    waiting: signature !== askedSignature,
    empty: current === null,
  };
}

function DocumentForm({
  kind,
  settings,
  stored,
}: {
  kind: BillingWritableKind;
  settings: BillingSettings;
  /** The draft being changed; left out for a new document. */
  stored?: BillingDocumentResult;
}) {
  const { t, f, language, fail, describe } = useBilling();
  const d = t.documents;
  const router = useRouter();
  const client = useQueryClient();
  const documentId = stored?.document.id;
  const [draft, setDraft] = useState<DocumentDraft>(() =>
    stored
      ? draftOfDocument(stored.document, language, settings)
      : newDraft(kind, settings, berlinDay()),
  );
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [general, setGeneral] = useState<string[]>([]);
  const [seller, setSeller] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [focusLine, setFocusLine] = useState<string | null>(null);
  const [buyerLoading, setBuyerLoading] = useState(false);
  // Made once when the form opens: the same request sent twice creates one document.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const busy = useRef(false);
  const [pending, setPending] = useState<"draft" | "issue" | null>(null);

  const create = useCreateDocument();
  const update = useUpdateDocument(documentId ?? "");
  const issue = useIssueDocument(documentId ?? "");

  const change = useCallback<Change>((changes) => {
    setDraft((current) => ({ ...current, ...changes }));
    setDirty(true);
  }, []);

  const { asked, waiting, empty } = useAskedPreview(draft, language);
  const preview = useBillingPreview(asked);
  const stale = waiting || preview.isFetching;
  const answered = empty ? undefined : preview.data;
  const shown = answered?.preview;
  const totals = useMemo(() => {
    const byKey: Record<string, number> = {};
    if (!answered) return byKey;
    for (const line of answered.preview.lines) {
      const key = answered.keys[line.line];
      if (key !== undefined) byKey[key] = line.lineTotal;
    }
    return byKey;
  }, [answered]);

  const setLine = (next: LineDraft) =>
    change({
      lines: draft.lines.map((line) => (line.key === next.key ? next : line)),
    });
  const addLine = () => {
    const line = emptyLine(settings.defaultVatRate);
    change({ lines: [...draft.lines, line] });
    setFocusLine(line.key);
  };

  /** Opens the buyer fields for the chosen customer, filled with the address it has. */
  const openBuyer = useCallback(async () => {
    const picked = draft.picked;
    if (!picked) {
      change({ buyerOpen: true });
      return;
    }
    let buyer = buyerOfLines(picked);
    if (picked.source === "contact") {
      setBuyerLoading(true);
      try {
        const contact = await client.fetchQuery({
          queryKey: queryKeys.billing.contact(picked.id),
          queryFn: ({ signal }) => api.billing.contact(picked.id, signal),
        });
        buyer = {
          name: contact.name,
          contactPerson: contact.contactPerson ?? "",
          street: contact.address.street ?? "",
          additionalLine: contact.address.additionalLine ?? "",
          postalCode: contact.address.postalCode ?? "",
          city: contact.address.city ?? "",
          countryCode: contact.address.countryCode,
          email: contact.email ?? "",
          vatId: contact.vatId ?? "",
          buyerReference: contact.buyerReference ?? "",
        };
      } catch {
        // The lines of the lookup are shown instead: the admin completes them.
      } finally {
        setBuyerLoading(false);
      }
    }
    change({ buyerOpen: true, buyer });
  }, [change, client, draft.picked]);

  async function submit(andIssue: boolean) {
    if (busy.current) return;
    const built = buildDocument(draft, language, t);
    setGeneral([]);
    setSeller(false);
    if (!built.input) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    busy.current = true;
    let left = false;
    setPending(andIssue ? "issue" : "draft");
    const confirmation = draft.vatIdConfirmation.trim();
    try {
      let result: BillingDocumentResult;
      if (documentId) {
        result = await update.mutateAsync(built.input);
        setDirty(false);
        if (andIssue) {
          result = await issue.mutateAsync(
            confirmation ? { vatIdConfirmation: confirmation } : {},
          );
        }
      } else {
        result = await create.mutateAsync({
          ...built.input,
          ...(andIssue && { issue: true }),
          ...(andIssue && confirmation && { vatIdConfirmation: confirmation }),
          idempotencyKey,
        });
      }
      setDirty(false);
      if (result.document.status === "draft") {
        notify.success(d.draftSaved);
      } else {
        notify.success(
          d.issued(
            result.document.number ?? t.common.kind[result.document.kind],
          ),
          d.issuedText,
        );
      }
      // The page is being left: the form stays locked, so a late second
      // click finds nothing to send.
      left = true;
      router.push(routes.billingDocument(result.document.id));
    } catch (error) {
      if (isSessionError(error)) return;
      setIssuing(andIssue);
      const sorted = sortProblems(error, built.keys, language, t);
      setErrors(sorted.fields);
      setGeneral(sorted.general);
      setSeller(sorted.seller);
      if (sorted.openBuyer && !draft.buyerOpen) void openBuyer();
      if (isUnexpectedError(error)) fail(error);
    } finally {
      if (!left) {
        busy.current = false;
        setPending(null);
      }
    }
  }

  // After a refusal the first marked field is brought into view.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (Object.keys(errors).length === 0) return;
    const first = formRef.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]',
    );
    first?.focus();
  }, [errors]);

  const missing: BillingMissingDetail[] =
    stored && !dirty ? stored.document.missingDetails : [];
  const termDefault = draft.picked?.paymentTermDays ?? settings.paymentTermDays;
  const previewNotice = preview.isError ? describe(preview.error) : null;
  const hasProblems = general.length > 0 || Object.keys(errors).length > 0;

  return (
    <>
      <UnsavedGuard when={dirty && pending === null} text={t.common.leave} />
      <PageHeader
        title={stored ? d.formEdit[draft.kind] : d.formNew[draft.kind]}
        description={d.formDescription}
        back={
          stored
            ? {
                href: routes.billingDocument(stored.document.id),
                label: d.backToDocument,
              }
            : { href: routes.billingDocuments, label: d.backToDocuments }
        }
      />
      <PageBody>
        <form
          ref={formRef}
          noValidate
          className="flex flex-col gap-4"
          // Enter in a field picks a product or goes to the next line; it never saves by accident.
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              event.target instanceof HTMLInputElement
            ) {
              event.preventDefault();
            }
          }}
          onSubmit={(event) => {
            event.preventDefault();
            void submit(false);
          }}
        >
          {missing.length > 0 ? (
            <Alert tone="warning" title={d.missingTitle}>
              <ul className="list-disc pl-4">
                {[
                  ...new Set(
                    missing.map((detail) =>
                      billingMissingText(detail, language),
                    ),
                  ),
                ].map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
              <p className="mt-1">{d.missingText}</p>
            </Alert>
          ) : null}

          {!stored ? (
            <SelectControl
              fieldClassName="max-w-xs"
              label={d.kindLabel}
              value={draft.kind}
              onValue={(next) =>
                change({
                  kind: next,
                  serviceDate:
                    next === "quote" ? "" : draft.serviceDate || berlinDay(),
                })
              }
              error={errors.kind}
              options={BILLING_WRITABLE_KINDS.map((value) => ({
                value,
                label: t.common.kind[value],
              }))}
            />
          ) : null}

          <CustomerSection
            draft={draft}
            change={change}
            errors={errors}
            editing={stored !== undefined}
            onOpenBuyer={() => void openBuyer()}
            buyerLoading={buyerLoading}
          />

          <Card>
            <CardHeader title={d.sectionLines} />
            <CardBody className="flex flex-col gap-3">
              <div
                aria-hidden="true"
                className={cn(
                  "hidden gap-2 text-xs font-medium text-ink-subtle xl:grid",
                  LINE_GRID,
                )}
              >
                <span>{d.lineDescription}</span>
                <span className="text-right">{d.lineQuantity}</span>
                <span>{d.lineUnit}</span>
                <span className="text-right">
                  {d.linePrice[draft.customerType]}
                </span>
                <span className="text-right">{d.lineDiscount}</span>
                <span>{d.lineRate}</span>
                <span className="text-right">{d.lineTotal}</span>
                <span />
              </div>
              <ol className="flex flex-col gap-2">
                {draft.lines.map((line, index) => (
                  <LineRow
                    key={line.key}
                    line={line}
                    index={index}
                    draft={draft}
                    settings={settings}
                    errors={errors}
                    total={totals[line.key]}
                    stale={stale}
                    autoFocus={focusLine === line.key}
                    canRemove={draft.lines.length > 1 || !isBlankLine(line)}
                    onChange={setLine}
                    onRemove={() => {
                      const rest = draft.lines.filter(
                        (other) => other.key !== line.key,
                      );
                      change({
                        lines:
                          rest.length > 0
                            ? rest
                            : [emptyLine(settings.defaultVatRate)],
                      });
                    }}
                    onEnter={() => {
                      if (index === draft.lines.length - 1) addLine();
                    }}
                  />
                ))}
              </ol>
              {errors.lines ? (
                <p role="alert" className="text-13 text-danger-fg">
                  {errors.lines}
                </p>
              ) : null}
              <div className="flex flex-wrap items-start justify-between gap-4">
                <Button
                  icon={<Plus />}
                  onClick={addLine}
                  disabled={
                    draft.lines.length >= BILLING_LIMITS.document.linesMax
                  }
                >
                  {d.addLine}
                </Button>
                <NumberControl
                  fieldClassName="w-full sm:w-56"
                  label={d.shipping[draft.customerType]}
                  hint={d.shippingHint}
                  value={draft.shipping}
                  onValue={(shipping) => change({ shipping })}
                  error={errors.shipping}
                  placeholder={f.moneyInput(0)}
                  className="text-right"
                />
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={d.sectionBill}
              actions={
                stale && !empty ? (
                  <span
                    role="status"
                    className="flex items-center gap-1.5 text-xs text-ink-subtle"
                  >
                    <Spinner className="size-3.5" />
                    {d.billUpdating}
                  </span>
                ) : null
              }
            />
            <CardBody>
              {previewNotice && !waiting ? (
                <Alert tone="danger" title={d.billFailed}>
                  {previewNotice.message}
                </Alert>
              ) : shown ? (
                <BillTable totals={shown.totals} stale={stale} />
              ) : (
                <p className="text-13 text-ink-muted">
                  {empty || !preview.isFetching ? d.billEmpty : d.billUpdating}
                </p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={d.sectionDetails} />
            <CardBody className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <SelectControl
                  label={d.language}
                  value={draft.language}
                  onValue={(next) => change({ language: next })}
                  error={errors.language}
                  options={(["de", "en"] as const).map((value) => ({
                    value,
                    label: t.common.documentLanguage[value],
                  }))}
                />
                <DayControl
                  label={d.serviceDate}
                  hint={
                    draft.kind === "invoice"
                      ? d.serviceDateHint.invoice
                      : d.serviceDateHint.other
                  }
                  value={draft.serviceDate}
                  onValue={(serviceDate) => change({ serviceDate })}
                  error={errors.serviceDate}
                />
                <DayControl
                  label={d.serviceTo}
                  hint={d.serviceToHint}
                  optional
                  value={draft.serviceTo}
                  onValue={(serviceTo) => change({ serviceTo })}
                  error={errors.serviceTo}
                />
                {draft.kind === "invoice" ? (
                  <NumberControl
                    label={d.paymentTermDays}
                    hint={d.paymentTermDefault(termDefault)}
                    inputMode="numeric"
                    value={draft.paymentTermDays}
                    onValue={(paymentTermDays) => change({ paymentTermDays })}
                    error={errors.paymentTermDays}
                    placeholder={String(termDefault)}
                  />
                ) : null}
                {draft.kind === "quote" ? (
                  <DayControl
                    label={d.validUntil}
                    optional
                    value={draft.validUntil}
                    onValue={(validUntil) => change({ validUntil })}
                    error={errors.validUntil}
                  />
                ) : null}
                <TextControl
                  fieldClassName="sm:col-span-2"
                  label={d.reference}
                  hint={d.referenceHint}
                  optional
                  value={draft.reference}
                  onValue={(reference) => change({ reference })}
                  error={errors.reference}
                  maxLength={BILLING_LIMITS.document.referenceMaxLength}
                />
              </div>
              <details
                className="group"
                open={Boolean(
                  draft.intro ||
                  draft.closing ||
                  draft.notes ||
                  errors.intro ||
                  errors.closing ||
                  errors.notes,
                )}
              >
                <summary className="cursor-pointer text-13 font-semibold text-link">
                  {d.moreDetails}
                </summary>
                <div className="mt-3 grid gap-3 xl:grid-cols-2">
                  <TextareaControl
                    label={d.intro}
                    hint={d.textDefault}
                    rows={3}
                    value={draft.intro}
                    onValue={(intro) => change({ intro })}
                    error={errors.intro}
                    maxLength={BILLING_LIMITS.document.textMaxLength}
                  />
                  <TextareaControl
                    label={d.closing}
                    hint={d.textDefault}
                    rows={3}
                    value={draft.closing}
                    onValue={(closing) => change({ closing })}
                    error={errors.closing}
                    maxLength={BILLING_LIMITS.document.textMaxLength}
                  />
                  <TextareaControl
                    fieldClassName="xl:col-span-2"
                    label={d.notes}
                    hint={d.notesHint}
                    rows={2}
                    value={draft.notes}
                    onValue={(notes) => change({ notes })}
                    error={errors.notes}
                    maxLength={BILLING_LIMITS.document.textMaxLength}
                  />
                </div>
              </details>
            </CardBody>
          </Card>

          {hasProblems ? (
            <Alert
              tone="danger"
              title={issuing ? d.cannotIssue : d.cannotSave}
              actions={
                seller ? (
                  <Button asChild size="sm">
                    <Link href={routes.settingsCompany}>
                      {d.companySettings}
                    </Link>
                  </Button>
                ) : null
              }
            >
              {general.length > 0 ? (
                <ul className={cn(general.length > 1 && "list-disc pl-4")}>
                  {general.map((sentence) => (
                    <li key={sentence}>{sentence}</li>
                  ))}
                </ul>
              ) : (
                <p>{t.errors.general.VALIDATION_FAILED}</p>
              )}
            </Alert>
          ) : null}

          {/* The bill stays in view while lines are typed: the total and the two saves. */}
          <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-glass-line bg-glass px-4 pt-3 pb-safe backdrop-blur-xl sm:mx-0 sm:px-0 sm:pb-3">
            <p
              className={cn(
                "flex items-baseline gap-2 text-13 text-ink-muted transition-opacity",
                stale && "opacity-60",
              )}
              aria-live="polite"
            >
              {d.billTotal}
              <span className="text-lg font-semibold text-ink tabular">
                {shown ? f.money(shown.totals.gross) : "…"}
              </span>
            </p>
            <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
              <Button
                type="submit"
                size="lg"
                loading={pending === "draft"}
                disabled={pending !== null}
              >
                {d.saveDraft}
              </Button>
              <Button
                size="lg"
                variant="primary"
                loading={pending === "issue"}
                disabled={pending !== null}
                onClick={() => void submit(true)}
              >
                {d.issueNow[draft.kind]}
              </Button>
            </div>
          </div>
        </form>
      </PageBody>
    </>
  );
}

function FormShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { t } = useBilling();
  return (
    <>
      <PageHeader
        title={title}
        back={{
          href: routes.billingDocuments,
          label: t.documents.backToDocuments,
        }}
      />
      <PageBody>{children}</PageBody>
    </>
  );
}

/** A new invoice, quotation or delivery note (`?kind=`; an invoice when left out). */
export function BillingDocumentNewView() {
  const { t } = useBilling();
  const requested = useSearchParams().get("kind");
  const kind: BillingWritableKind = (
    BILLING_WRITABLE_KINDS as readonly string[]
  ).includes(requested ?? "")
    ? (requested as BillingWritableKind)
    : "invoice";
  const settings = useBillingSettings();
  return (
    <RequirePermission permission="billing.manage">
      {settings.data ? (
        <DocumentForm kind={kind} settings={settings.data.settings} />
      ) : (
        <FormShell title={t.documents.formNew[kind]}>
          <RecordState query={settings} />
        </FormShell>
      )}
    </RequirePermission>
  );
}

/** A draft, changed. An issued document is locked: the page says so and leads back. */
export function BillingDocumentEditView() {
  const { t } = useBilling();
  const d = t.documents;
  const { id } = useParams<{ id: Id }>();
  const settings = useBillingSettings();
  const document = useBillingDocument(id);
  // The page keeps the draft as it was when it opened: the answer of the
  // issue (a locked document) must not put the notice in place of the form
  // on the way to the document's page.
  const [stored, setStored] = useState<BillingDocumentResult | null>(null);
  if (document.data && stored === null) setStored(document.data);

  return (
    <RequirePermission permission="billing.manage">
      {stored?.document.locked ? (
        <FormShell
          title={stored.document.number ?? d.draftOf[stored.document.kind]}
        >
          <Alert
            tone="info"
            title={d.lockedTitle}
            actions={
              <Button asChild size="sm">
                <Link href={routes.billingDocument(id)}>
                  {d.backToDocument}
                </Link>
              </Button>
            }
          >
            {d.lockedText}
          </Alert>
        </FormShell>
      ) : stored && settings.data ? (
        <DocumentForm
          kind={
            stored.document.kind === "quote" ||
            stored.document.kind === "delivery_note"
              ? stored.document.kind
              : "invoice"
          }
          settings={settings.data.settings}
          stored={stored}
        />
      ) : (
        <FormShell title={d.formEdit.invoice}>
          <RecordState
            query={document.isError || document.isPending ? document : settings}
          />
        </FormShell>
      )}
    </RequirePermission>
  );
}
