"use client";

import { useId } from "react";
import { Select } from "@/components/ui/input";
import { runningYear, yearChoices } from "./tax";

/**
 * The year of a yearly route (`year`). While none is chosen the select
 * shows the year the answer names; before the answer is there, the year
 * that runs.
 */
export function YearSelect({
  label,
  chosen,
  answered,
  also = [],
  onChange,
}: {
  /** What the year is of, for a screen reader: "Year of the calendar". */
  label: string;
  /** The year of the address; `undefined`: left to the API. */
  chosen: number | undefined;
  /** The year the answer names. */
  answered: number | undefined;
  /** More years to offer (the years of a history). */
  also?: readonly number[];
  onChange: (year: number) => void;
}) {
  const id = useId();
  const shown = chosen ?? answered ?? runningYear();
  const years = yearChoices(shown, ...also);
  return (
    <>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Select
        id={id}
        value={String(shown)}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-8 w-24 text-13 tabular"
      >
        {years.map((year) => (
          <option key={year} value={String(year)}>
            {year}
          </option>
        ))}
      </Select>
    </>
  );
}
