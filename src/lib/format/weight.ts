import type { Grams } from "@/lib/api/types";

// Weights are whole grams end to end (documentation, 34). The panel shows
// kilograms and sends grams, and nothing here goes through a float:
// weights are printed and read digit by digit, like money.

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** The digits of a weight in kilograms: `5100` becomes `5.1`, `25000` becomes `25`. */
function kilograms(grams: Grams, grouped: boolean): string {
  const digits = grams.toString().padStart(4, "0");
  const whole = digits.slice(0, -3);
  const fraction = digits.slice(-3).replace(/0+$/, "");
  return `${grouped ? groupThousands(whole) : whole}${fraction ? `.${fraction}` : ""}`;
}

/** `41050` becomes `41.05 kg`, `500` becomes `0.5 kg`, `2000000` becomes `2,000 kg`. */
export function formatWeight(grams: Grams | null | undefined): string {
  if (grams === null || grams === undefined) return "—";
  if (!Number.isSafeInteger(grams) || grams < 0) return "—";
  return `${kilograms(grams, true)} kg`;
}

/** The value of a kilogram input for a weight: `5100` becomes `5.1`. */
export function gramsToInput(grams: Grams | null | undefined): string {
  if (grams === null || grams === undefined) return "";
  if (!Number.isSafeInteger(grams) || grams < 0) return "";
  return kilograms(grams, false);
}

/**
 * Reads what a person types into a kilogram field and returns whole grams,
 * or `null` when it is not a weight: `5.1`, `5,1`, `1,06`, `25`, `0.5 kg`.
 *
 * A weight has up to three decimals, so the one separator is always the
 * decimal one: `1.234` is 1.234 kg, never 1,234 kg.
 */
export function parseKilograms(input: string): Grams | null {
  const text = input.replace(/\s/g, "").replace(/kg$/i, "");
  const match = /^(\d{1,7})(?:[.,](\d{1,3}))?$/.exec(text);
  if (!match) return null;
  const grams = Number(`${match[1]}${(match[2] ?? "").padEnd(3, "0")}`);
  return Number.isSafeInteger(grams) ? grams : null;
}
