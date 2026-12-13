// Section 38: Tax & Accounting, access, history, settings, options and
// categories (docs/reference/backend/tax-accounting.md, sections 1 to 3).
// Every route answers `403 ACCOUNTING_ACCESS_DENIED` to an admin who is
// neither the owner nor a tax adviser, and `403 ADMIN_PERMISSION_DENIED` to
// a tax adviser without the permission named at the route. A body or a
// query the API cannot read, and an id that is not one, answer
// `400 VALIDATION_FAILED`.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type { AccountingDay } from "../types/accounting-common";
import type {
  AccountingAccess,
  AccountingAccessDecisionInput,
  AccountingAccessOverview,
  AccountingAccessRequest,
  AccountingAccessRequestInput,
  AccountingAccessRequestQuery,
  AccountingAccessRequestResult,
  AccountingAdviserResult,
  AccountingAuditEntry,
  AccountingAuditQuery,
  AccountingCategory,
  AccountingCategoryInput,
  AccountingCategoryList,
  AccountingCategoryOrderInput,
  AccountingCategoryQuery,
  AccountingCategoryResult,
  AccountingCategoryUpdate,
  AccountingGrantablePermission,
  AccountingGrantsInput,
  AccountingOption,
  AccountingOptionInput,
  AccountingOptionList,
  AccountingOptionResult,
  AccountingOptionUpdate,
  AccountingSettingsChange,
  AccountingSettingsChangeResult,
  AccountingSettingsVersion,
  AccountingSettingsView,
  AccountingSubcategoryInput,
  AccountingSubcategoryUpdate,
} from "../types/accounting-setup";
import type { CursorResult, Id, ListResult } from "../types/common";

export function accountingSetupApi({ request }: SessionTransport) {
  const base = "/v1/admin/accounting";
  const categories = `${base}/categories`;
  return {
    access: {
      /** `accounting.read`. What the signed-in person may do (`403 ACCOUNTING_ACCESS_DENIED`: no menu at all). */
      me: (signal?: AbortSignal) =>
        request<AccountingAccess>(`${base}/access/me`, { signal }),
      /** `accounting.access`. The tax advisers, what each may change, and the role to give a new one. */
      overview: (signal?: AbortSignal) =>
        request<AccountingAccessOverview>(`${base}/access`, { signal }),
      /** `accounting.access`. Sets the whole list of grants of one tax adviser (`404 ACCOUNTING_ADVISER_NOT_FOUND`). */
      setGrants: (adminId: Id, input: AccountingGrantsInput) =>
        request<AccountingAdviserResult>(
          `${base}/access/advisers/${adminId}/grants`,
          { method: "PUT", body: input },
        ),
      /** `accounting.access`. Takes one permission back (`400 ACCOUNTING_GRANT_INVALID`, `404 ACCOUNTING_ADVISER_NOT_FOUND`). */
      revokeGrant: (adminId: Id, permission: AccountingGrantablePermission) =>
        request<AccountingAdviserResult>(
          `${base}/access/advisers/${adminId}/grants/${permission}`,
          { method: "DELETE" },
        ),
      /** `accounting.read`. A tax adviser asks for permissions (`400 ACCOUNTING_GRANT_INVALID` when the owner asks). */
      request: (input: AccountingAccessRequestInput) =>
        request<AccountingAccessRequestResult>(`${base}/access/requests`, {
          method: "POST",
          body: input,
        }),
      /** `accounting.read`. The requests, newest first: all for the owner, the own ones for a tax adviser. */
      requests: (
        query: AccountingAccessRequestQuery = {},
        signal?: AbortSignal,
      ) =>
        request<CursorResult<AccountingAccessRequest>>(
          `${base}/access/requests`,
          { query: query as Query, signal },
        ),
      /** `accounting.access`. Answers a request once (`404 ACCOUNTING_REQUEST_NOT_FOUND`, `409 ACCOUNTING_REQUEST_DECIDED`, `400 ACCOUNTING_GRANT_INVALID`, `404 ACCOUNTING_ADVISER_NOT_FOUND`). */
      decide: (id: Id, input: AccountingAccessDecisionInput) =>
        request<AccountingAccessRequestResult>(
          `${base}/access/requests/${id}/decide`,
          { method: "POST", body: input },
        ),
    },
    audit: {
      /** `accounting.read`. The history of changes, newest first; read only. */
      list: (query: AccountingAuditQuery = {}, signal?: AbortSignal) =>
        request<CursorResult<AccountingAuditEntry>>(`${base}/audit`, {
          query: query as Query,
          signal,
        }),
    },
    settings: {
      /** `accounting.read`. The settings as they count today, or on the day `at`. */
      get: (at?: AccountingDay, signal?: AbortSignal) =>
        request<AccountingSettingsView>(`${base}/settings`, {
          query: { at },
          signal,
        }),
      /** `accounting.read`. Every version, newest first; no pages. */
      history: (signal?: AbortSignal) =>
        request<ListResult<AccountingSettingsVersion>>(
          `${base}/settings/history`,
          { signal },
        ),
      /** `accounting.settings`. Changes what is sent, from `validFrom` on (`400 ACCOUNTING_SETTINGS_INVALID`: a day that does not exist). */
      change: (input: AccountingSettingsChange) =>
        request<AccountingSettingsChangeResult>(`${base}/settings`, {
          method: "PATCH",
          body: input,
        }),
    },
    options: {
      /** `accounting.read`. A list in its order, switched-off entries included; no pages. */
      list: (list: AccountingOptionList, signal?: AbortSignal) =>
        request<ListResult<AccountingOption>>(`${base}/options/${list}`, {
          signal,
        }),
      /** `accounting.settings`. Adds an entry at the end (`409 ACCOUNTING_OPTION_NAME_TAKEN`). */
      create: (list: AccountingOptionList, input: AccountingOptionInput) =>
        request<AccountingOptionResult>(`${base}/options/${list}`, {
          method: "POST",
          body: input,
        }),
      /** `accounting.settings`. Renames, switches on or off, or moves (`404 ACCOUNTING_OPTION_NOT_FOUND`, `409 ACCOUNTING_OPTION_NAME_TAKEN`). */
      update: (
        list: AccountingOptionList,
        id: Id,
        input: AccountingOptionUpdate,
      ) =>
        request<AccountingOptionResult>(`${base}/options/${list}/${id}`, {
          method: "PATCH",
          body: input,
        }),
      /** `accounting.settings`. Deletes an entry nothing refers to (`404 ACCOUNTING_OPTION_NOT_FOUND`, `409 ACCOUNTING_OPTION_IN_USE`). */
      remove: (list: AccountingOptionList, id: Id) =>
        request<void>(`${base}/options/${list}/${id}`, { method: "DELETE" }),
    },
    categories: {
      /** `accounting.read`. All categories in the owner's order, with the choices of the forms; no pages. */
      list: (query: AccountingCategoryQuery = {}, signal?: AbortSignal) =>
        request<AccountingCategoryList>(categories, {
          query: query as Query,
          signal,
        }),
      /** `accounting.categories_create` (`409 ACCOUNTING_CATEGORY_NAME_TAKEN`). */
      create: (input: AccountingCategoryInput) =>
        request<AccountingCategoryResult>(categories, {
          method: "POST",
          body: input,
        }),
      /** `accounting.categories_edit`. Answers every category in the new order. */
      reorder: (input: AccountingCategoryOrderInput) =>
        request<ListResult<AccountingCategory>>(`${categories}/order`, {
          method: "PUT",
          body: input,
        }),
      /** `accounting.categories_edit` (`404 ACCOUNTING_CATEGORY_NOT_FOUND`, `409 ACCOUNTING_CATEGORY_NAME_TAKEN`). */
      update: (id: Id, input: AccountingCategoryUpdate) =>
        request<AccountingCategoryResult>(`${categories}/${id}`, {
          method: "PATCH",
          body: input,
        }),
      /** `accounting.categories_deactivate`. Takes new records again (`404 ACCOUNTING_CATEGORY_NOT_FOUND`). */
      activate: (id: Id) =>
        request<AccountingCategoryResult>(`${categories}/${id}/activate`, {
          method: "POST",
        }),
      /** `accounting.categories_deactivate`. Takes no new records; its records stay (`404 ACCOUNTING_CATEGORY_NOT_FOUND`). */
      deactivate: (id: Id) =>
        request<AccountingCategoryResult>(`${categories}/${id}/deactivate`, {
          method: "POST",
        }),
      /** `accounting.categories_delete`. Only one that was never used and is not the system's (`404 ACCOUNTING_CATEGORY_NOT_FOUND`, `409 ACCOUNTING_CATEGORY_IN_USE`). */
      remove: (id: Id) =>
        request<void>(`${categories}/${id}`, { method: "DELETE" }),
      subcategories: {
        /** `accounting.categories_create` (`404 ACCOUNTING_CATEGORY_NOT_FOUND`, `409 ACCOUNTING_CATEGORY_NAME_TAKEN`). */
        create: (categoryId: Id, input: AccountingSubcategoryInput) =>
          request<AccountingCategoryResult>(
            `${categories}/${categoryId}/subcategories`,
            { method: "POST", body: input },
          ),
        /** `accounting.categories_edit` (`404 ACCOUNTING_CATEGORY_NOT_FOUND`, `404 ACCOUNTING_SUBCATEGORY_NOT_FOUND`, `409 ACCOUNTING_CATEGORY_NAME_TAKEN`). */
        update: (
          categoryId: Id,
          subcategoryId: Id,
          input: AccountingSubcategoryUpdate,
        ) =>
          request<AccountingCategoryResult>(
            `${categories}/${categoryId}/subcategories/${subcategoryId}`,
            { method: "PATCH", body: input },
          ),
        /** `accounting.categories_deactivate` (`404 ACCOUNTING_CATEGORY_NOT_FOUND`, `404 ACCOUNTING_SUBCATEGORY_NOT_FOUND`). */
        activate: (categoryId: Id, subcategoryId: Id) =>
          request<AccountingCategoryResult>(
            `${categories}/${categoryId}/subcategories/${subcategoryId}/activate`,
            { method: "POST" },
          ),
        /** `accounting.categories_deactivate` (`404 ACCOUNTING_CATEGORY_NOT_FOUND`, `404 ACCOUNTING_SUBCATEGORY_NOT_FOUND`). */
        deactivate: (categoryId: Id, subcategoryId: Id) =>
          request<AccountingCategoryResult>(
            `${categories}/${categoryId}/subcategories/${subcategoryId}/deactivate`,
            { method: "POST" },
          ),
        /** `accounting.categories_delete`. Answers the category without it (`404 ACCOUNTING_CATEGORY_NOT_FOUND`, `404 ACCOUNTING_SUBCATEGORY_NOT_FOUND`, `409 ACCOUNTING_CATEGORY_IN_USE`). */
        remove: (categoryId: Id, subcategoryId: Id) =>
          request<AccountingCategoryResult>(
            `${categories}/${categoryId}/subcategories/${subcategoryId}`,
            { method: "DELETE" },
          ),
      },
    },
  };
}
