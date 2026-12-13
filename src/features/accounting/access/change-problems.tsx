"use client";

import { fieldProblems, isSessionError } from "@/lib/api/errors";
import type { IsoDateTime } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { berlinDay, berlinToIso } from "@/lib/format/dates";
import { PERMISSION_LABEL } from "../shared/access";
import { readable } from "../shared/format";
import { ChangeError } from "../shared/parts";

// Small parts the screens Steuerberater Access and Accounting Settings
// share: the error of a change with the fields the API names, a permission
// in words, and the end of a grant as the API wants it.

/**
 * The error of a change (`<ChangeError>`), and under it the fields a
 * `400 VALIDATION_FAILED` names, for a form that keeps its values in its
 * own state.
 */
export function ChangeProblems({
  error,
  className,
}: {
  error: unknown;
  className?: string;
}) {
  if (!error || isSessionError(error)) return null;
  const problems = Object.entries(fieldProblems(error));
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <ChangeError error={error} />
      {problems.length > 0 ? (
        <ul className="list-disc pl-5 text-13 text-ink-muted">
          {problems.map(([field, list]) => (
            <li key={field}>
              <span className="font-mono text-xs">{field}</span>:{" "}
              {list.join(", ")}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A permission in words; one the panel does not know yet is made readable. */
export function permissionText(permission: string): {
  label: string;
  allows: string;
} {
  const known = (
    PERMISSION_LABEL as Record<
      string,
      { label: string; allows: string } | undefined
    >
  )[permission];
  return (
    known ?? {
      label: readable(permission.replace(/^accounting\./, "")),
      allows: "",
    }
  );
}

export const DAY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * The moment a grant ends for the day a person chose: the end of that day
 * in German time. A day that was not changed keeps the moment the API gave.
 * `undefined`: no end; `null`: the day cannot be read.
 */
export function expiryOf(
  day: string,
  kept: IsoDateTime | null | undefined,
): IsoDateTime | null | undefined {
  if (day === "") return undefined;
  if (!DAY_PATTERN.test(day)) return null;
  if (kept && berlinDay(kept) === day) return kept;
  return berlinToIso(`${day}T23:59:59`);
}
