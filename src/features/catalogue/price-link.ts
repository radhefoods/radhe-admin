"use client";

import { useEffect, useRef, useState } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode, isSessionError } from "@/lib/api/errors";
import type {
  Cents,
  Id,
  PriceCalculationResult,
  PriceRule,
  ProductVariant,
} from "@/lib/api/types";
import { centsToInput, parseEuros } from "@/lib/format/money";
import { percentToInput } from "../supply/pricing";
import {
  priceCalculationInput,
  type PriceLead,
  type ProductFormValues,
} from "./product-schema";

type ProductForm = UseFormReturn<ProductFormValues, unknown, FieldValues>;

/** How long the typing rests before the API is asked. */
const PAUSE = 400;

/** The kind of a field error this file sets, so that it only clears its own. */
const CALCULATION_ERROR = "price-calculation";

/** What stands under the regular price after an answer of the API. */
export type PriceLinkNote =
  | {
      /** No margin gives the price typed: the field holds the nearest one. */
      kind: "nearest";
      requested: Cents;
      price: Cents;
      /** The text of the price field the note belongs to. */
      forText: string;
    }
  | {
      /** The API does not take the price in the field: a save gives this one. */
      kind: "afterSaving";
      price: Cents;
      forText: string;
    };

/** The fields of a row that are part of the calculation, as the form names them. */
export type PriceLinkField =
  "regularPrice" | "marginPercent" | "fulfilmentPercent" | "cost";

/**
 * Regular price and margin of a pack size whose price follows the buying
 * price (31, "Regular price and margin"): the two ends of one calculation.
 * The admin types either, and `POST …/price-calculation` answers the other:
 * a moment after the typing rests, and when the field is left. Nothing is
 * calculated here and nothing is saved; the Save button saves.
 *
 * The API is asked exactly what a save would send of the price, so the
 * answer is what the save will store.
 */
export function usePriceLink({
  form,
  index,
  productId,
  variant,
  inherited,
  enabled,
}: {
  form: ProductForm;
  index: number;
  productId: Id | undefined;
  /** The pack size as the API has it; `undefined` for a row that is not saved yet. */
  variant: ProductVariant | undefined;
  /** The rule of the product, which the pack size follows; not known: `null`. */
  inherited: PriceRule | null;
  /** A saved pack size with the switch on, in the hands of someone who may change it. */
  enabled: boolean;
}) {
  const [note, setNote] = useState<PriceLinkNote | null>(null);
  const state = useRef<{
    /** Counts the questions: only the answer to the last one is used. */
    asked: number;
    timer: number | undefined;
    /** The field the admin typed in and has not left yet. */
    unsettled: PriceLead;
    last: { key: string; answer: PriceCalculationResult } | null;
  }>({ asked: 0, timer: undefined, unsettled: "", last: null });
  const row = `variants.${index}` as const;

  // A row that leaves the page takes its open question with it.
  useEffect(() => {
    const current = state.current;
    return () => {
      window.clearTimeout(current.timer);
      current.asked += 1;
    };
  }, []);

  /** The question for the row as it stands, with the text that tells two questions apart. */
  function question() {
    if (!enabled || !variant || !productId) return null;
    const values = form.getValues(row);
    const input = priceCalculationInput(values, variant, inherited);
    return input
      ? { values, input, key: JSON.stringify([values.priceLead, input]) }
      : null;
  }

  /** Removes the message this file put under a field, never one of the form. */
  function clearMessage() {
    for (const field of [
      `${row}.regularPrice`,
      `${row}.priceRule.marginPercent`,
    ] as const) {
      if (form.getFieldState(field).error?.type === CALCULATION_ERROR) {
        form.clearErrors(field);
      }
    }
  }

  function show(answer: PriceCalculationResult, settle: boolean) {
    const values = form.getValues(row);
    // Without a buying price there is nothing to calculate: both fields stay.
    if (answer.rule === null || answer.regularPrice === null) {
      setNote(null);
      return;
    }
    const set = { shouldDirty: true, shouldValidate: true } as const;
    if (values.priceLead === "margin") {
      form.setValue(
        `${row}.regularPrice`,
        centsToInput(answer.regularPrice),
        set,
      );
      setNote(null);
      return;
    }
    form.setValue(
      `${row}.priceRule.marginPercent`,
      percentToInput(answer.rule.marginPercent),
      set,
    );
    if (answer.requestedPrice !== null && !answer.exact) {
      // The VAT is rounded on its own: not every price has a margin. Once
      // the field is left it holds the nearest price, and says so.
      if (!settle) {
        setNote(null);
        return;
      }
      const forText = centsToInput(answer.regularPrice);
      form.setValue(`${row}.regularPrice`, forText, set);
      setNote({
        kind: "nearest",
        requested: answer.requestedPrice,
        price: answer.regularPrice,
        forText,
      });
      return;
    }
    // The price typed is the one the pack size has, so the API works no
    // margin out of it; with another buying price or fulfilment in the
    // form, a save calculates another price.
    setNote(
      answer.requestedPrice === null &&
        answer.regularPrice !== parseEuros(values.regularPrice)
        ? {
            kind: "afterSaving",
            price: answer.regularPrice,
            forText: values.regularPrice,
          }
        : null,
    );
  }

  /** @param settle the field was left: the nearest price may go into it, and a failure is said */
  async function ask(settle: boolean) {
    const current = state.current;
    window.clearTimeout(current.timer);
    const asked = question();
    if (!asked || !variant || !productId) return;
    const turn = (current.asked += 1);
    // The form moved on while the API answered: the answer belongs to nothing.
    const stale = () => turn !== current.asked || question()?.key !== asked.key;
    let answer: PriceCalculationResult;
    try {
      answer =
        current.last?.key === asked.key
          ? current.last.answer
          : await api.products.priceCalculation(
              productId,
              variant.id,
              asked.input,
            );
    } catch (error) {
      if (isSessionError(error) || stale()) return;
      // A price below what the pack costs has no margin: said under the
      // price, and the margin stays as it was.
      const belowCost =
        hasErrorCode(error, "PRODUCT_PRICE_INVALID") &&
        typeof error.details?.lowestPrice === "number";
      if (belowCost || settle) {
        form.setError(
          asked.values.priceLead === "margin"
            ? `${row}.priceRule.marginPercent`
            : `${row}.regularPrice`,
          { type: CALCULATION_ERROR, message: errorMessage(error) },
        );
      }
      return;
    }
    if (stale()) return;
    current.last = { key: asked.key, answer };
    clearMessage();
    show(answer, settle);
  }

  function later() {
    window.clearTimeout(state.current.timer);
    state.current.timer = window.setTimeout(() => void ask(false), PAUSE);
  }

  return {
    note,
    /** The admin typed in a field of the calculation. */
    typed(field: PriceLinkField) {
      if (!enabled) return;
      if (field === "regularPrice" || field === "marginPercent") {
        const lead: PriceLead = field === "regularPrice" ? "price" : "margin";
        if (form.getValues(`${row}.priceLead`) !== lead) {
          form.setValue(`${row}.priceLead`, lead, { shouldDirty: true });
        }
        state.current.unsettled = lead;
        clearMessage();
        later();
        return;
      }
      // Another buying price or fulfilment: what was typed last still
      // leads, and the other field follows the new figures.
      if (form.getValues(`${row}.priceLead`) !== "") later();
    },
    /** The admin left a field of the calculation. */
    left(field: PriceLinkField) {
      if (!enabled) return;
      const lead: PriceLead =
        field === "regularPrice"
          ? "price"
          : field === "marginPercent"
            ? "margin"
            : "";
      if (lead === "" || state.current.unsettled !== lead) return;
      state.current.unsettled = "";
      void ask(true);
    },
  };
}
