"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { EmailTestChoice, EmailTestSendInput } from "./types";

// The keys live here, not in `query-keys.ts`: the feature is temporary and
// is removed as one folder.
const OPTIONS_KEY = ["email-testing", "options"] as const;

/** What a test email can be. Read once; it does not change while the page is open. */
export function useEmailTestOptions() {
  return useQuery({
    queryKey: OPTIONS_KEY,
    queryFn: ({ signal }) => api.emailTesting.options(signal),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** The email as a page. Nothing is sent and nothing is stored. */
export function usePreviewTestEmail() {
  return useMutation({
    mutationFn: (choice: EmailTestChoice) => api.emailTesting.preview(choice),
    meta: { silent: true },
  });
}

/** Sends the test email to the one address the admin typed. */
export function useSendTestEmail() {
  return useMutation({
    mutationFn: (input: EmailTestSendInput) => api.emailTesting.send(input),
    meta: { silent: true },
  });
}
