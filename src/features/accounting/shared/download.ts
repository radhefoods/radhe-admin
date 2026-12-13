"use client";

import { useCallback, useRef, useState } from "react";
import { notify } from "@/components/ui/toast";
import { saveFile, type ApiFile } from "@/lib/api/files";

/**
 * Fetches a file of the API and hands it to the browser to save (38,
 * "Files"). It is saved under the name of `Content-Disposition`; the name
 * given here is used only when the browser cannot read that header.
 *
 * One file at a time: while one is being made, a second click does
 * nothing, so a large export is never sent twice.
 */
export function useDownload() {
  /** What is being fetched now, for the button that waits. */
  const [pending, setPending] = useState<string | null>(null);
  const busy = useRef(false);

  const run = useCallback(
    async (
      key: string,
      request: () => Promise<ApiFile>,
      fallbackName: string,
    ): Promise<boolean> => {
      if (busy.current) return false;
      busy.current = true;
      setPending(key);
      try {
        saveFile(await request(), fallbackName);
        return true;
      } catch (error) {
        notify.error(error, "The file could not be made");
        return false;
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [],
  );

  return { pending, busy: pending !== null, run };
}
