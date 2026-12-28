"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from "@/components/ui/dialog";
import { Alert, Skeleton } from "@/components/ui/surface";
import { Segmented } from "@/features/legal/segmented";
import { errorMessage } from "@/lib/api/error-text";
import type { Locale } from "@/lib/api/types";
import { useChatbotPrompt } from "./queries";

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "de", label: "German" },
] as const;

/**
 * Everything the model is given now, for a visitor: the rules, the shop
 * facts, the instructions of the shop, and what it can look up. Read from
 * the API when the dialog opens; nothing of it is put together here.
 */
export function PromptDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [locale, setLocale] = useState<Locale>("en");
  const query = useChatbotPrompt(locale, open);
  const prompt = query.data;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl">
        <DialogHeader
          title="Everything the assistant is told"
          description="The whole text as it is at this moment, for a visitor who is not signed in."
        />
        <DialogBody>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented
              label="Language of the text"
              value={locale}
              options={LANGUAGES}
              onChange={setLocale}
            />
            {prompt ? (
              <p className="text-13 text-ink-muted">
                Model: <code className="text-ink">{prompt.model}</code>
              </p>
            ) : null}
          </div>

          {query.isError && !prompt ? (
            <Alert
              tone="danger"
              title="The text could not be loaded"
              actions={
                <Button size="sm" onClick={() => void query.refetch()}>
                  Try again
                </Button>
              }
            >
              {errorMessage(query.error)}
            </Alert>
          ) : !prompt ? (
            <Skeleton className="h-72 w-full" />
          ) : (
            <>
              <section
                aria-label="Text for the model"
                className="flex flex-col gap-1.5"
              >
                <h3 className="text-13 font-semibold text-ink">
                  Text for the model
                </h3>
                <pre
                  tabIndex={0}
                  lang={prompt.locale}
                  className="max-h-[26rem] overflow-auto rounded-md border border-line bg-sunken p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink"
                >
                  {prompt.system}
                </pre>
              </section>
              <section
                aria-label="What the assistant can look up"
                className="flex flex-col gap-1.5"
              >
                <h3 className="text-13 font-semibold text-ink">
                  What the assistant can look up
                </h3>
                {prompt.tools.length === 0 ? (
                  <p className="text-13 text-ink-muted">Nothing.</p>
                ) : (
                  <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
                    {prompt.tools.map((tool) => (
                      <li
                        key={tool.name}
                        className="flex flex-col gap-0.5 px-3 py-2"
                      >
                        <code className="text-13 font-semibold text-ink">
                          {tool.name}
                        </code>
                        <span className="text-13 text-ink-muted">
                          {tool.description}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
