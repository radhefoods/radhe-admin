"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { withoutLinkTargets } from "@/features/announcements/schema";
import type { EmailPreview, Locale } from "@/lib/api/types";

// As in Shop settings → Email testing: the widths an email is read at.
const WIDTHS = [
  { key: "wide", label: "Wide, 640 px", px: 640 },
  { key: "narrow", label: "Narrow, 390 px", px: 390 },
] as const;
type Width = (typeof WIDTHS)[number]["key"];

/**
 * The finished email as the API drew it (`GET /emails/{id}/preview`), in a
 * frame that runs nothing: no script, no form, no link that leaves. The
 * panel adds nothing to its look.
 */
export function EmailPreviewFrame({
  preview,
  locale,
  title = "Preview of the email",
}: {
  preview: EmailPreview;
  locale: Locale;
  title?: string;
}) {
  const [width, setWidth] = useState<Width>("wide");
  const px = WIDTHS.find((entry) => entry.key === width)?.px ?? 640;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 text-sm">
          <span className="text-ink-muted">Subject: </span>
          <span
            className="font-medium [overflow-wrap:anywhere] text-ink"
            lang={locale}
          >
            {preview.subject || "No subject yet"}
          </span>
        </p>
        <div
          role="group"
          aria-label="Width of the preview"
          className="flex shrink-0 gap-1"
        >
          {WIDTHS.map((entry) => (
            <Button
              key={entry.key}
              size="sm"
              variant={width === entry.key ? "soft" : "ghost"}
              aria-pressed={width === entry.key}
              onClick={() => setWidth(entry.key)}
            >
              {entry.label}
            </Button>
          ))}
        </div>
      </div>
      <iframe
        title={title}
        srcDoc={withoutLinkTargets(preview.html)}
        sandbox=""
        style={{ width: px }}
        className="mx-auto block h-[36rem] max-w-full rounded-md border border-line bg-paper"
      />
    </div>
  );
}
