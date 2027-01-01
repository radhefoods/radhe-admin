"use client";

import { Plus, Star, Trash2, Undo2 } from "lucide-react";
import { useEffect } from "react";
import {
  useFieldArray,
  useWatch,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from "react-hook-form";
import { ActionButton } from "@/components/domain/permission";
import {
  CheckboxField,
  MoneyField,
  SwitchField,
  UnitField,
} from "@/components/form/fields";
import { SelectField, TextField } from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/surface";
import {
  PRICE_RULE_FIELDS,
  type Cents,
  type PriceRuleField,
  type PricingOverride,
  type ProductDetail,
  type ProductVariant,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { centsToInput, formatMoney } from "@/lib/format/money";
import { PACK_UNIT_LABEL, plural } from "@/lib/format/names";
import { AutomaticDiscountBadge } from "./automatic-discount-badge";
import { CopyPictures } from "./copy-pictures";
import { ImageManager } from "./image-manager";
import type { SizeReader } from "./image-rules";
import { NewRowPictures } from "./new-product-pictures";
import { usePriceLink, type PriceLinkField } from "./price-link";
import {
  PACK_UNITS,
  SALE_MODES,
  emptyVariantRow,
  salePreview,
  type ProductFormValues,
  type SaleMode,
  type VariantRowValues,
} from "./product-schema";
import {
  parseCost,
  percentToInput,
  sameOverride,
  toOverride,
  type ResolvedRule,
} from "../supply/pricing";
import { RuleOverrideFields } from "../supply/rule-fields";
import { variantImages } from "./queries";
import { stockState } from "./stock";
import { VARIANTS_MAX, packLabelOf } from "./variants";

type ProductForm = UseFormReturn<ProductFormValues, unknown, FieldValues>;

const SALE_LABEL: Record<SaleMode, string> = {
  none: "No sale",
  price: "Sale price",
  percent: "Discount in percent",
};

/**
 * The price the price rule gives for a buying price (cents), with the
 * category and the VAT rate as the form has them and the values the pack
 * size sets itself (`own`); `null` while the rule is not known.
 */
export type Quote = (
  cost: number,
  own?: PricingOverride | null,
) => Cents | null;
const noQuote: Quote = () => null;

/** What the API said about one row when the product was saved, with the way out. */
export interface RowNotice {
  message: string;
  /** The pack size cannot be removed: offer to disable it instead. */
  canDisable: boolean;
}

/** The key of a row for notices: a saved pack size by its id, a new one by its place. */
export function rowKey(
  row: Pick<VariantRowValues, "variantId">,
  index: number,
) {
  return row.variantId || `new:${index}`;
}

function Row({
  form,
  index,
  product,
  variant,
  manage,
  removable,
  notice,
  readSize,
  quote,
  inherited,
  onRemove,
  onRestore,
  onDisableInstead,
  onChangeStock,
}: {
  form: ProductForm;
  index: number;
  /** The product the row belongs to; `undefined` while a new one is typed. */
  product: ProductDetail | undefined;
  /** The pack size as the API has it; `undefined` for a row that is not saved yet. */
  variant: ProductVariant | undefined;
  manage: boolean;
  removable: boolean;
  notice: RowNotice | undefined;
  /** How the size of a picture file is read; tests have no decoder. */
  readSize: SizeReader | undefined;
  /** What the price rule gives for a buying price; `null` while the rule is not known. */
  quote: Quote;
  /** The rule of the product, which a pack size follows where it sets nothing; `null` while not known. */
  inherited: ResolvedRule | null;
  onRemove: () => void;
  onRestore: () => void;
  onDisableInstead: () => void;
  onChangeStock: (variant: ProductVariant) => void;
}) {
  const row = useWatch({ control: form.control, name: `variants.${index}` });
  const label = packLabelOf(row.packSize.value, row.packSize.unit);
  const title = label || "New pack size";
  const preview = salePreview(row);
  const state = variant ? stockState(variant.stock) : null;
  const name = (field: string) =>
    `variants.${index}.${field}` as `variants.${number}.sku`;

  // The values of the price rule the pack size sets itself (31), as typed;
  // `null` while it sets none and follows its product.
  const ownRule = toOverride(row.priceRule);
  const savedOwnRule = variant ? !sameOverride(variant.priceRule, null) : false;
  const ruleNames = Object.fromEntries(
    PRICE_RULE_FIELDS.map((field) => [
      field,
      `variants.${index}.priceRule.${field}`,
    ]),
  ) as Record<PriceRuleField, FieldPath<ProductFormValues>>;

  // The price of a pack size that follows its buying price (31): the API
  // calculates it; the form shows what the rule gives before it is saved.
  const cost = row.auto ? parseCost(row.cost) : null;
  const calculated = cost !== null && cost > 0 ? quote(cost, ownRule) : null;
  // The API wants a regular price for a new pack size also in `auto`, and
  // calculates over it: the form sends what the rule gives.
  const fill = !variant && calculated !== null && calculated >= 1;
  useEffect(() => {
    if (!fill) return;
    const text = centsToInput(calculated);
    const path = `variants.${index}.regularPrice` as const;
    if (form.getValues(path) !== text) {
      form.setValue(path, text, { shouldDirty: true, shouldValidate: true });
    }
  }, [fill, calculated, form, index]);
  // A new pack size in `auto` shows the price the rule gave and cannot be
  // typed over: the API calculates over whatever is sent with it.
  const locked = row.auto && !variant && fill;
  // A saved one in `auto` (31, "Regular price and margin"): regular price
  // and margin are the two ends of one calculation. The admin types
  // either, and the API answers the other; nothing is calculated here.
  const linked = manage && Boolean(variant) && row.auto;
  const link = usePriceLink({
    form,
    index,
    productId: product?.id,
    variant,
    inherited: inherited?.rule ?? null,
    enabled: linked,
  });
  // The fields of the calculation, by the name the form gives them.
  const linkField = (target: EventTarget): PriceLinkField | null => {
    if (!(target instanceof HTMLInputElement)) return null;
    switch (target.name) {
      case `variants.${index}.regularPrice`:
        return "regularPrice";
      case `variants.${index}.priceRule.marginPercent`:
        return "marginPercent";
      case `variants.${index}.priceRule.fulfilmentPercent`:
        return "fulfilmentPercent";
      case `variants.${index}.cost`:
        return "cost";
      default:
        return null;
    }
  };
  // The switch went off: the price is the admin's again, and a margin the
  // API answered for a typed price is not the admin's to save.
  const storedMargin = percentToInput(variant?.priceRule?.marginPercent);
  useEffect(() => {
    if (row.auto || row.priceLead === "") return;
    if (row.priceLead === "price") {
      form.setValue(`variants.${index}.priceRule.marginPercent`, storedMargin, {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
    form.setValue(`variants.${index}.priceLead`, "", { shouldDirty: true });
  }, [row.auto, row.priceLead, storedMargin, form, index]);
  // What the API said last, while the field still holds what it was said about.
  const note =
    link.note && link.note.forText === row.regularPrice ? link.note : null;
  const priceHint = !row.auto
    ? undefined
    : !variant
      ? fill
        ? "Calculated from the buying price."
        : "Type a price: it stands until a buying price is known."
      : note?.kind === "nearest"
        ? `No margin gives exactly ${formatMoney(note.requested)}. The nearest price is ${formatMoney(note.price)}.`
        : note?.kind === "afterSaving"
          ? `Calculated. After saving: about ${formatMoney(note.price)}.`
          : // Neither price nor margin was typed: a save calculates by the
            // buying price and the rule as the form has them.
            row.priceLead === "" &&
              calculated !== null &&
              calculated !== variant.pricing.regularPrice
            ? `Calculated. After saving: about ${formatMoney(calculated)}.`
            : variant.cost === null && cost === null
              ? "Calculated, but there is no buying price yet: it stays as it is."
              : "Changing the price changes the margin of this pack size. The buying price, fulfilment and VAT stay as they are.";

  return (
    <li
      aria-label={title}
      className={cn(
        "glass-inset flex flex-col gap-3 rounded-lg p-3.5",
        row.removed && "border-dashed bg-canvas/50",
      )}
      // What is typed into a field of the calculation, and leaving it,
      // comes by here: the fields themselves belong to the form.
      onChange={(event) => {
        const field = linkField(event.target);
        if (field) link.typed(field);
      }}
      onBlur={(event) => {
        const field = linkField(event.target);
        if (field) link.left(field);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">{title}</span>
          {variant?.isDefault ? (
            <Badge tone="neutral" dot={false} className="gap-1">
              <Star aria-hidden="true" className="size-3 fill-current" />
              Default
            </Badge>
          ) : null}
          {variant && !row.isEnabled ? (
            <Badge tone="neutral">Not offered</Badge>
          ) : null}
          {state ? <Badge tone={state.tone}>{state.label}</Badge> : null}
          {savedOwnRule ? <Badge tone="neutral">Own price rule</Badge> : null}
          {variant ? (
            <span className="text-13 text-ink-subtle tabular">
              {variant.sku}
              {variant.supplierSku
                ? ` · Supplier SKU ${variant.supplierSku}`
                : ""}{" "}
              · /{variant.slug.en}
            </span>
          ) : (
            <Badge tone="planned">Not saved yet</Badge>
          )}
        </div>
        {manage ? (
          row.removed ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={onRestore}
              aria-label={`Keep the pack size ${title}`}
            >
              <Undo2 />
              Keep it
            </Button>
          ) : removable ? (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove the pack size ${title}`}
              onClick={onRemove}
            >
              <Trash2 />
              Remove
            </Button>
          ) : null
        ) : null}
      </div>

      {row.removed ? (
        <p className="text-13 text-gold">
          Removed for good when you save.{" "}
          {variant && variant.images.length > 0
            ? `Its ${variant.images.length === 1 ? "picture is" : `${variant.images.length} pictures are`} deleted with it, and its price history goes too; `
            : "Its pictures and its price history go with it; "}
          its stock history stays. A pack size an order holds cannot be removed:
          disable it instead.
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)]">
            <TextField
              form={form}
              name={name("packSize.value")}
              label="Pack size"
              required
              inputMode="decimal"
              autoComplete="off"
              className="tabular"
              placeholder="5"
            />
            <SelectField
              form={form}
              name={name("packSize.unit")}
              label="Unit"
              required
            >
              {PACK_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {PACK_UNIT_LABEL[unit]}
                </option>
              ))}
            </SelectField>
            <MoneyField
              form={form}
              name={name("regularPrice")}
              label="Regular price"
              required
              readOnly={locked}
              aria-readonly={locked || undefined}
              className={cn(
                "pl-7 tabular",
                locked && "bg-sunken text-ink-muted",
              )}
              hint={priceHint}
            />
            <SelectField form={form} name={name("saleMode")} label="Sale">
              {SALE_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {SALE_LABEL[mode]}
                </option>
              ))}
            </SelectField>
          </div>
          {row.saleMode === "price" ? (
            <MoneyField
              form={form}
              name={name("salePrice")}
              label="Sale price"
              required
              fieldClassName="sm:max-w-60"
              hint="Must be below the regular price."
            />
          ) : null}
          {row.saleMode === "percent" ? (
            <UnitField
              form={form}
              name={name("discountPercent")}
              label="Discount"
              required
              unit="%"
              placeholder="20"
              fieldClassName="sm:max-w-60"
              hint="A whole number from 1 to 99. The API sets the sale price from it."
            />
          ) : null}
          {preview ? (
            <p className="text-13 text-ink-muted" aria-live="polite">
              {row.saleMode === "percent"
                ? "Customers will pay about "
                : "Customers will pay "}
              <span className="font-semibold text-ink">
                {formatMoney(preview.price)}
              </span>
              {row.saleMode === "price"
                ? `, about ${preview.percent} % less.`
                : "."}
            </p>
          ) : null}
          <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)]">
            <MoneyField
              form={form}
              name={name("cost")}
              label="Buying price"
              optional
              placeholder="Not known"
              hint="What one pack costs the shop, without VAT."
            />
            <UnitField
              form={form}
              name={name("costVatRate")}
              label="VAT of the supplier"
              unit="%"
              decimal
              optional
              hint="What the supplier adds to the buying price. Empty: the VAT rate of the product counts. It changes no price."
            />
            <SwitchField
              form={form}
              name={name("auto")}
              label="Price follows the buying price"
              disabled={!manage}
              hint="On: the regular price is calculated from the buying price by the price rule, and again whenever one of them changes. Off: only you change the price."
              className="sm:col-span-2 xl:col-span-1 xl:pt-[26px]"
            />
          </div>
          {/* The price rule of the pack size (31): saved with the row, as
              `priceRule`. An empty field follows the product. */}
          <div
            role="group"
            aria-label={`Price rule of ${title}`}
            className="flex flex-col gap-3 border-t border-line pt-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">
                  Price rule of this pack size
                </p>
                <p className="mt-0.5 text-13 text-ink-muted">
                  Set a value only where this pack size differs from its
                  product. An empty field follows the product.
                </p>
              </div>
              {manage && ownRule ? (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Follow the product: ${title}`}
                  onClick={() => {
                    for (const field of PRICE_RULE_FIELDS) {
                      form.setValue(
                        `variants.${index}.priceRule.${field}`,
                        "",
                        { shouldDirty: true, shouldValidate: true },
                      );
                    }
                    // The margin is the product's again: the price follows.
                    link.typed("marginPercent");
                  }}
                >
                  <Undo2 />
                  Follow the product
                </Button>
              ) : null}
            </div>
            <RuleOverrideFields
              form={form}
              names={ruleNames}
              inherited={inherited}
              unknown="Empty: the value of the product, its category or the shop counts."
              dropsRepeats
            />
            {ownRule && !row.auto ? (
              <p className="text-13 text-ink-muted">
                The price of this pack size is set by hand. Its rule does not
                change the price, only the profit shown.
              </p>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <TextField
              form={form}
              name={name("sku")}
              label="Article number (SKU)"
              optional={!variant}
              required={Boolean(variant)}
              maxLength={40}
              autoComplete="off"
              spellCheck={false}
              className="uppercase tabular placeholder:normal-case"
              placeholder={variant ? undefined : "Generated when left empty"}
            />
            <TextField
              form={form}
              name={name("gtin")}
              label="Barcode (GTIN)"
              optional
              inputMode="numeric"
              maxLength={14}
              autoComplete="off"
              className="tabular"
            />
            <UnitField
              form={form}
              name={name("lowStockThreshold")}
              label="Low-stock threshold"
              unit="units"
              optional
              placeholder="No threshold"
            />
          </div>
          {/* The one field of a pack size that belongs to shipping (34):
              what a pack weighs is its pack size, and nothing is entered. */}
          <CheckboxField
            form={form}
            name={name("shipsSeparately")}
            label="Ships as a parcel of its own"
            disabled={!manage}
            hint="Every pack travels alone and shares no box with other goods: a sack that is shipped as it is, for example."
          />
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-t border-line pt-3">
            {variant ? (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span>
                  <span className="font-semibold tabular">
                    {variant.stock.quantity}
                  </span>{" "}
                  <span className="text-ink-muted">in stock</span>
                </span>
                <ActionButton
                  permission="catalog.manage"
                  size="sm"
                  variant="ghost"
                  aria-label={`Change the stock of ${title}`}
                  onClick={() => onChangeStock(variant)}
                >
                  Change
                </ActionButton>
                <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-13 text-ink-subtle">
                  <span>
                    Now {formatMoney(variant.pricing.price)}
                    {variant.pricing.basePrice
                      ? `, ${formatMoney(variant.pricing.basePrice.amount)} per ${
                          variant.pricing.basePrice.per === "pcs"
                            ? "piece"
                            : variant.pricing.basePrice.per
                        }`
                      : ""}
                    .
                  </span>
                  {/* The price a rule gives (39). It is never written into
                      the sale-price field: that stays what was entered. */}
                  {variant.pricing.automaticDiscount ? (
                    <AutomaticDiscountBadge
                      applied={variant.pricing.automaticDiscount}
                    />
                  ) : null}
                </span>
              </div>
            ) : (
              <UnitField
                form={form}
                name={name("stockQuantity")}
                label="Opening stock"
                unit="units"
                fieldClassName="sm:max-w-60"
                hint="What is on the shelf now, recorded in the stock history. Later changes go through the stock dialog."
              />
            )}
            <SwitchField
              form={form}
              name={name("isEnabled")}
              label="Offered in the shop"
              disabled={!manage}
              hint="Off: not listed and not orderable. The product stays in the shop with its other pack sizes."
              className="sm:max-w-72"
            />
          </div>
          {/* The pictures belong to the pack size (8): a saved one has its
              gallery, which saves by itself; a new product takes the files
              along and uploads them once it exists. */}
          {product && variant ? (
            <ImageManager
              product={product}
              target={variantImages(product.id, variant)}
              readSize={readSize}
              inline
              actions={
                manage && product.variants.length > 1 ? (
                  <CopyPictures product={product} variant={variant} />
                ) : undefined
              }
            />
          ) : product ? (
            <p className="border-t border-line pt-3 text-13 text-ink-muted">
              <span className="font-semibold text-ink">Pictures</span> can be
              added here once the pack size is saved: up to 8 of its own, or
              copies of the pictures of another pack size.
            </p>
          ) : (
            <NewRowPictures
              files={row.pictures}
              onChange={(files) =>
                form.setValue(`variants.${index}.pictures`, files, {
                  shouldDirty: true,
                })
              }
              keep={row.keepPictures}
              onKeepChange={(keep) =>
                form.setValue(`variants.${index}.keepPictures`, keep, {
                  shouldDirty: true,
                })
              }
              label={label}
              disabled={!manage || form.formState.isSubmitting}
              readSize={readSize}
            />
          )}
        </>
      )}

      {notice ? (
        <Alert
          tone="danger"
          title={notice.message}
          actions={
            notice.canDisable ? (
              <Button size="sm" onClick={onDisableInstead}>
                Disable it instead
              </Button>
            ) : undefined
          }
        />
      ) : null}
    </li>
  );
}

/**
 * The pack-size table of the product form (8): one row per pack size with
 * its article number, barcode, pack, prices, buying price, its own values
 * of the price rule, enabled switch, threshold, stock and pictures. A new product sends the rows with `POST /products`;
 * an existing one sends each row to its own endpoint when it is saved. The
 * pictures of a saved pack size are saved by its gallery, not by the form.
 */
export function VariantRows({
  form,
  product,
  manage,
  notices,
  readSize,
  quote = noQuote,
  inherited = null,
  onDisableInstead,
  onChangeStock,
}: {
  form: ProductForm;
  /** Set when an existing product is changed. */
  product?: ProductDetail;
  manage: boolean;
  /** What the API said about a row, by `rowKey`. */
  notices: Record<string, RowNotice>;
  readSize?: SizeReader;
  /** What the price rule gives for a buying price, as the form stands. */
  quote?: Quote;
  /** The rule of the product as the form stands: what a pack size follows where it sets nothing. */
  inherited?: ResolvedRule | null;
  onDisableInstead: (index: number) => void;
  onChangeStock: (variant: ProductVariant) => void;
}) {
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "variants",
  });
  const rows = useWatch({ control: form.control, name: "variants" });
  const live = rows.filter((row) => !row.removed);
  const byId = new Map((product?.variants ?? []).map((v) => [v.id, v]));
  const tableError = form.formState.errors.variants;
  const tableMessage =
    typeof tableError?.message === "string"
      ? tableError.message
      : typeof tableError?.root?.message === "string"
        ? tableError.root.message
        : null;

  return (
    <div className="flex flex-col gap-3">
      <ol aria-label="Pack sizes" className="flex flex-col gap-3">
        {fields.map((field, index) => {
          const row = rows[index];
          if (!row) return null;
          return (
            <Row
              key={field.id}
              form={form}
              index={index}
              product={product}
              variant={byId.get(row.variantId)}
              manage={manage}
              removable={live.length > 1}
              notice={notices[rowKey(row, index)]}
              readSize={readSize}
              quote={quote}
              inherited={inherited}
              onRemove={() => {
                // A row that is not saved yet simply goes; a saved one is
                // marked and removed when the product is saved.
                if (row.variantId === "") remove(index);
                else
                  form.setValue(`variants.${index}.removed`, true, {
                    shouldDirty: true,
                    shouldValidate: true,
                  });
              }}
              onRestore={() =>
                form.setValue(`variants.${index}.removed`, false, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
              onDisableInstead={() => onDisableInstead(index)}
              onChangeStock={onChangeStock}
            />
          );
        })}
      </ol>
      {tableMessage ? (
        <p className="text-13 text-danger-fg" role="alert">
          {tableMessage}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ActionButton
          permission="catalog.manage"
          variant="secondary"
          icon={<Plus />}
          disabled={live.length >= VARIANTS_MAX}
          onClick={() => append(emptyVariantRow(live[0]?.packSize.unit ?? "g"))}
        >
          Add a pack size
        </ActionButton>
        <span className="text-13 text-ink-subtle">
          {plural(live.length, "pack size")} of {VARIANTS_MAX} at most. All of
          one unit family, each pack once; the smallest enabled one in stock
          stands for the product in the shop.
        </span>
      </div>
    </div>
  );
}
