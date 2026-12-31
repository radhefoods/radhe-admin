"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { hasErrorCode, isSessionError } from "@/lib/api/errors";
import { saveFile } from "@/lib/api/files";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  Id,
  LegalDocument,
  LegalDocumentSummary,
  LegalPageInput,
  LegalState,
  LegalType,
  Locale,
  UpdateLegalDocumentInput,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { LOCALE_LABEL } from "@/lib/format/names";
import {
  downloadName,
  legalTypeMeta,
  toContent,
  toTitle,
  versionName,
} from "./legal";

/**
 * The history: every version of every type, newest first per type, without
 * the content. With a `state`, only the drafts, the active versions or the
 * archived ones.
 */
export function useLegalDocuments(state?: LegalState) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.legal.list(state),
    queryFn: ({ signal }) =>
      api.legal.list(state ? { state } : undefined, signal),
    enabled: can("legal.read"),
    // The tables keep their rows while another state is fetched.
    placeholderData: keepPreviousData,
  });
}

/**
 * Two versions of one type compared by the API, line by line and per
 * language. `from` is the earlier one.
 */
export function useLegalComparison(
  from: Id | null | undefined,
  to: Id | null | undefined,
) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.legal.compare(from ?? "", to ?? ""),
    queryFn: ({ signal }) => api.legal.compare(from as Id, to as Id, signal),
    enabled: Boolean(from) && Boolean(to) && can("legal.read"),
  });
}

/**
 * Saves one version in one language as a Markdown file, with its record
 * at the top. The API gives the file only to a signed-in admin, so there
 * is no address to link to.
 */
export function useDownloadLegalVersion() {
  return useMutation({
    mutationFn: async ({
      document,
      locale,
    }: {
      document: Pick<LegalDocument, "id" | "type" | "version">;
      locale: Locale;
    }) =>
      saveFile(
        await api.legal.download(document.id, locale),
        downloadName(document, locale),
      ),
    onError: (error, { document, locale }) => {
      if (isSessionError(error)) return;
      // The list does not say which languages a version has a text in.
      if (hasErrorCode(error, "LEGAL_DOCUMENT_NOT_FOUND")) {
        notify.info(
          `${versionName(document)} has no ${LOCALE_LABEL[locale]} text`,
          "There is nothing to download in this language.",
        );
        return;
      }
      notify.error(error, `${versionName(document)} could not be downloaded`);
    },
    meta: { silent: true },
  });
}

/**
 * The pages: what is published and drafted of each type, its address
 * and its texts for search engines. One per type, also for a type nobody has
 * written yet.
 */
export function useLegalPages() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.legal.pages(),
    queryFn: ({ signal }) => api.legal.pages(signal),
    enabled: can("legal.read"),
  });
}

/**
 * Sets the address and the search-engine texts of a page, as a whole. It
 * applies at once and is no new version of the text.
 */
export function useSetLegalPage(type: LegalType) {
  return useMutation({
    mutationFn: async (input: LegalPageInput) =>
      (await api.legal.setPage(type, input)).page,
    meta: { invalidates: [queryKeys.legal.pages()], silent: true },
  });
}

/** One version with its content. */
export function useLegalDocument(id: Id | undefined) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.legal.detail(id ?? ""),
    queryFn: async ({ signal }) =>
      (await api.legal.get(id as Id, signal)).document,
    enabled: Boolean(id) && can("legal.read"),
  });
}

export interface NewVersionInput {
  type: LegalType;
  /** The latest version of the type: the new one starts from its text. */
  from: Pick<LegalDocumentSummary, "id"> | null;
  /**
   * The version to start from when its text is at hand already: it is
   * not read again.
   */
  source?: Pick<LegalDocument, "title" | "content">;
  note?: string;
}

/**
 * Creates the next version of a type as a draft. The API numbers it; the
 * text starts as a copy of the latest version, so only what changes has to
 * be written.
 */
export function useCreateLegalVersion() {
  return useMutation({
    mutationFn: async ({
      type,
      from,
      source: given,
      note,
    }: NewVersionInput): Promise<LegalDocument> => {
      const source =
        given ?? (from ? (await api.legal.get(from.id)).document : null);
      const { document } = await api.legal.create({
        type,
        title: toTitle(source?.title ?? legalTypeMeta(type).defaultTitle),
        content: toContent(source?.content ?? {}),
        note: note || undefined,
      });
      return document;
    },
    meta: { invalidates: [queryKeys.legal.all], silent: true },
  });
}

export function useUpdateLegalDocument(id: Id) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateLegalDocumentInput) =>
      (await api.legal.update(id, input)).document,
    onSuccess: (document) => {
      client.setQueryData(queryKeys.legal.detail(id), document);
    },
    meta: { invalidates: [queryKeys.legal.all], silent: true },
  });
}

export function usePublishLegalDocument(id: Id) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.legal.publish(id)).document,
    onSuccess: (document) => {
      client.setQueryData(queryKeys.legal.detail(id), document);
    },
    meta: { invalidates: [queryKeys.legal.all], silent: true },
  });
}

/**
 * What publishing the prepared texts would do: the legal texts written for
 * the shop are files of the API, and the panel keeps none of them.
 */
export function usePreparedLegalTexts() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.legal.prepared(),
    queryFn: ({ signal }) => api.legal.prepared(signal),
    enabled: can("legal.read"),
  });
}

/**
 * One prepared page with its texts. Nothing of it is kept once it is
 * closed: the text is read from the API each time it is opened.
 */
export function usePreparedLegalText(type: LegalType) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.legal.preparedText(type),
    queryFn: async ({ signal }) =>
      (await api.legal.preparedText(type, signal)).page,
    enabled: can("legal.read"),
    gcTime: 0,
  });
}

/**
 * Publishes every prepared page that is not live already, each as a new
 * version. The cards, the histories and the block itself are read again.
 */
export function usePublishPreparedLegalTexts() {
  return useMutation({
    mutationFn: () => api.legal.publishPrepared(),
    meta: { invalidates: [queryKeys.legal.all], silent: true },
  });
}

/**
 * Deletes a draft. Only the lists are fetched again: the page of the draft
 * is still open at that moment and must not ask for what is gone.
 */
export function useDeleteLegalDocument() {
  return useMutation({
    mutationFn: (id: Id) => api.legal.remove(id),
    meta: {
      invalidates: [queryKeys.legal.lists, queryKeys.legal.pages()],
      silent: true,
    },
  });
}
