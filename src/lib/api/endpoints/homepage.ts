// Section 42: the homepage of the shop as sections.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  HomepageBrand,
  HomepageOverview,
  HomepagePreview,
  HomepagePreviewQuery,
  HomepageSectionDetail,
  Id,
  ListResult,
  SectionInput,
  SectionItem,
  SectionPatch,
} from "../types";

export function homepageApi({ request }: SessionTransport) {
  const base = "/v1/admin/homepage";
  const sections = `${base}/sections`;
  return {
    /** The switch of the page and every section in display order. */
    overview: (signal?: AbortSignal) =>
      request<HomepageOverview>(base, { signal }),
    /** Off: the shop shows its built-in homepage, whatever the sections say. */
    setStatus: (enabled: boolean) =>
      request<{ enabled: boolean }>(`${base}/status`, {
        method: "PUT",
        body: { enabled },
      }),
    /** The homepage as the shop would show it, read now. */
    preview: (query: HomepagePreviewQuery, signal?: AbortSignal) =>
      request<HomepagePreview>(`${base}/preview`, {
        query: query as Query,
        signal,
      }),
    /** The brands to pick from. */
    brands: (signal?: AbortSignal) =>
      request<ListResult<HomepageBrand>>(`${base}/brands`, { signal }),
    /** The section starts last in the order. */
    create: (input: SectionInput) =>
      request<{ section: HomepageSectionDetail }>(sections, {
        method: "POST",
        body: input,
      }),
    /** Every section exactly once, in the new order. */
    reorder: (orderedIds: Id[]) =>
      request<void>(`${sections}/order`, {
        method: "PUT",
        body: { orderedIds },
      }),
    /** One section with its entries. */
    get: (id: Id, signal?: AbortSignal) =>
      request<{ section: HomepageSectionDetail }>(`${sections}/${id}`, {
        signal,
      }),
    update: (id: Id, input: SectionPatch) =>
      request<{ section: HomepageSectionDetail }>(`${sections}/${id}`, {
        method: "PATCH",
        body: input,
      }),
    /** Every entry of the section, in display order: add, remove and move are all this call. */
    setItems: (id: Id, items: SectionItem[]) =>
      request<{ section: HomepageSectionDetail }>(`${sections}/${id}/items`, {
        method: "PUT",
        body: { items },
      }),
    remove: (id: Id) =>
      request<void>(`${sections}/${id}`, { method: "DELETE" }),
  };
}
