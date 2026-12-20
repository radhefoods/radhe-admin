"use client";

import { useId } from "react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/controls";
import type { AdminImage } from "@/lib/api/types";
import { cn } from "@/lib/cn";

/**
 * The API brings every picture of a retail pack size to one size: it cuts
 * the margin of a packshot off and puts the product in the middle of a
 * white square (8, "Images"). What it did with one picture is its
 * `framing`. The words here are for the two cases the admin should know
 * about; a normalised picture and one stored before 2026-12-20 say nothing.
 */
export interface FramingNote {
  /** The short form, for the tile of a gallery. */
  short: string;
  /** The whole note. */
  text: string;
  /** What follows from it, said where there is room. */
  hint: string;
}

export function framingNote(
  framing: AdminImage["framing"],
): FramingNote | null {
  if (framing === "kept") {
    return {
      short: "Kept as uploaded",
      text: "Kept as uploaded",
      hint: 'To have it trimmed, replace it with the same file without "Keep as uploaded".',
    };
  }
  if (framing === "unchanged") {
    return {
      short: "Not trimmed",
      text: "Not trimmed: no plain white ground",
      hint: "The shop shows this picture with its own margins.",
    };
  }
  return null;
}

/** The quiet note on a picture of a gallery; nothing for a normalised one. */
export function FramingBadge({
  framing,
  className,
}: {
  framing: AdminImage["framing"];
  className?: string;
}) {
  const note = framingNote(framing);
  if (!note) return null;
  return (
    <Badge
      tone="neutral"
      dot={false}
      title={`${note.text}. ${note.hint}`}
      className={cn("h-5 max-w-full px-1.5 text-2xs", className)}
    >
      {note.short === note.text ? (
        <span className="min-w-0 truncate">{note.text}</span>
      ) : (
        <>
          <span aria-hidden="true" className="min-w-0 truncate">
            {note.short}
          </span>
          <span className="sr-only">{note.text}</span>
        </>
      )}
    </Badge>
  );
}

/**
 * "Keep as uploaded": the files that follow are stored with their own
 * margins (`?keepAsUploaded=true`). Off unless the admin ticks it.
 */
export function KeepAsUploaded({
  checked,
  onCheckedChange,
  disabled = false,
  whose = "",
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Several galleries share a page: "for 5 kg", read out with the label. */
  whose?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("flex items-start gap-2.5", className)}>
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        disabled={disabled}
        aria-describedby={`${id}-hint`}
        className="mt-0.5"
      />
      <div className="flex min-w-0 flex-col">
        <label htmlFor={id} className="text-13 font-medium text-ink">
          Keep as uploaded
          {whose ? (
            <>
              {" "}
              <span className="sr-only">{whose}</span>
            </>
          ) : null}
        </label>
        <p id={`${id}-hint`} className="text-xs text-ink-subtle">
          Stores the picture with its own margins. Use it when the automatic
          trim spoils a picture.
        </p>
      </div>
    </div>
  );
}
