"use client";

import { Plus, X } from "lucide-react";
import { useFieldArray } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/surface";
import {
  ACCOUNTING_DOCUMENT_RULES,
  ACCOUNTING_TREATMENTS,
  type AccountingDocumentDetail,
} from "@/lib/api/types";
import { readable } from "../shared/format";
import { MarkedInput, MarkedMoney, MarkedSelect } from "./review-fields";
import { EMPTY_LINE, type Mark, type ReviewFormApi } from "./review-model";

const RULES = ACCOUNTING_DOCUMENT_RULES;

const fours =
  "grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4";

/**
 * The lines of a document. Every amount is typed by the person: the panel
 * works out neither VAT nor gross from net and rate, and adds no lines up.
 * VAT and gross left empty are worked out by the API; the checks say when
 * typed amounts do not agree.
 */
export function ReviewLines({
  form,
  document,
  mark,
  readOnly,
}: {
  form: ReviewFormApi;
  document: AccountingDocumentDetail;
  mark: (path: string) => Mark | null;
  readOnly: boolean;
}) {
  const rows = useFieldArray({ control: form.control, name: "lines" });
  // The reader names a line by its place in the document as it is saved.
  const saved = new Map(
    document.data.lines.map((line, index) => [line.id, { line, index }]),
  );
  const whole = mark("lines");

  return (
    <div className="flex flex-col gap-3">
      {whole ? (
        <Alert
          tone="warning"
          title={
            whole === "missing"
              ? "The reader found no lines"
              : "The reader was not sure of the lines"
          }
        >
          {whole === "missing"
            ? "Type them in from the file."
            : "Compare them with the file."}
        </Alert>
      ) : null}
      <p className="text-13 text-ink-muted">
        Every line needs its net amount and its VAT rate. VAT and gross are
        typed as the invoice prints them; left empty, the API works them out
        from net and rate. Nothing is added up here: the checks say when amounts
        do not agree.
      </p>

      {rows.fields.length === 0 ? (
        <p className="glass-inset rounded-lg px-3.5 py-3 text-13 text-ink-muted">
          No lines yet. The checks ask for at least one line before a document
          can be approved.
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {rows.fields.map((row, index) => {
            const before =
              row.lineId === "" ? undefined : saved.get(row.lineId);
            const at = (field: string): Mark | null =>
              before ? mark(`lines.${before.index}.${field}`) : null;
            const number = index + 1;
            return (
              <li
                key={row.id}
                className="glass-inset flex flex-col gap-3 rounded-lg p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-13 font-semibold text-ink">
                    Line {number}
                    {before ? null : (
                      <span className="ml-1.5 font-normal text-ink-subtle">
                        new
                      </span>
                    )}
                  </h3>
                  {readOnly ? null : (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove line ${number}`}
                      onClick={() => rows.remove(index)}
                    >
                      <X />
                    </Button>
                  )}
                </div>
                <MarkedInput
                  form={form}
                  name={`lines.${index}.description`}
                  label="Description"
                  mark={at("description")}
                  maxLength={RULES.lineDescriptionMax}
                />
                <div className={fours}>
                  <MarkedInput
                    form={form}
                    name={`lines.${index}.quantity`}
                    label="Quantity"
                    mark={at("quantity")}
                    inputMode="decimal"
                  />
                  <MarkedInput
                    form={form}
                    name={`lines.${index}.unit`}
                    label="Unit"
                    mark={at("unit")}
                    maxLength={RULES.lineUnitMax}
                  />
                  <MarkedInput
                    form={form}
                    name={`lines.${index}.unitPrice`}
                    label="Unit price"
                    mark={at("unitPrice")}
                    inputMode="decimal"
                    before="€"
                    hint="Without VAT."
                  />
                  <MarkedMoney
                    form={form}
                    name={`lines.${index}.discount`}
                    label="Discount"
                    mark={at("discount")}
                  />
                </div>
                <div className={fours}>
                  <MarkedMoney
                    form={form}
                    name={`lines.${index}.net`}
                    label="Net"
                    required
                    mark={at("net")}
                  />
                  <MarkedInput
                    form={form}
                    name={`lines.${index}.vatRate`}
                    label="VAT rate"
                    required
                    mark={at("vatRate")}
                    inputMode="decimal"
                    after="%"
                  />
                  <MarkedMoney
                    form={form}
                    name={`lines.${index}.vat`}
                    label="VAT"
                    mark={at("vat")}
                  />
                  <MarkedMoney
                    form={form}
                    name={`lines.${index}.gross`}
                    label="Gross"
                    mark={at("gross")}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
                  <MarkedSelect
                    form={form}
                    name={`lines.${index}.treatment`}
                    label="VAT treatment"
                    mark={at("treatment")}
                    hint={
                      before
                        ? `Counts as: ${readable(before.line.effectiveTreatment).toLowerCase()}.`
                        : undefined
                    }
                  >
                    <option value="">As the category says</option>
                    {ACCOUNTING_TREATMENTS.map((treatment) => (
                      <option key={treatment} value={treatment}>
                        {readable(treatment)}
                      </option>
                    ))}
                  </MarkedSelect>
                  <MarkedInput
                    form={form}
                    name={`lines.${index}.deductiblePercent`}
                    label="Deductible share"
                    mark={at("deductiblePercent")}
                    inputMode="decimal"
                    after="%"
                    hint="With partially deductible."
                  />
                  <MarkedInput
                    form={form}
                    name={`lines.${index}.businessPercent`}
                    label="Business share"
                    mark={at("businessPercent")}
                    inputMode="decimal"
                    after="%"
                    hint="Empty: all of it."
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {readOnly ? null : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-13 text-ink-subtle">
            At most {RULES.linesMax} lines.
          </p>
          <Button
            variant="ghost"
            size="sm"
            icon={<Plus />}
            disabled={rows.fields.length >= RULES.linesMax}
            onClick={() =>
              rows.append({ ...EMPTY_LINE }, { shouldFocus: true })
            }
          >
            Add a line
          </Button>
        </div>
      )}
    </div>
  );
}
