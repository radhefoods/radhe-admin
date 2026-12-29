// Sections 7 (categories) and 8 (products, stock and images).

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  Category,
  CategoryDetail,
  CategoryInput,
  CategoryOrderInput,
  CategoryProductOrderInput,
  CursorResult,
  ExportResult,
  Id,
  ImportBody,
  ImportResult,
  ImportSheetType,
  ImageCopyInput,
  ImagePatch,
  ListResult,
  PageResult,
  PriceCalculationInput,
  PriceCalculationResult,
  PriceChange,
  ProductDetail,
  ProductInput,
  ProductPatch,
  ProductQuery,
  ProductSummary,
  StockChangeInput,
  StockChangeResult,
  StockMovement,
  StockMovementQuery,
  TranslatedOptional,
  VariantInput,
  VariantPatch,
} from "../types";

type Progress = (fraction: number) => void;

/** What goes with the files of a picture of a pack size (8). */
export interface PictureUploadOptions {
  /**
   * Store every file of the request as it came, with its own margins. Left
   * out, the API cuts the margin of a packshot off and puts the product in
   * the middle of a white square.
   */
  keepAsUploaded?: boolean;
}

/** `?keepAsUploaded=true` when it is asked for, and nothing otherwise. */
function keptQuery(options?: PictureUploadOptions): Query | undefined {
  return options?.keepAsUploaded ? { keepAsUploaded: true } : undefined;
}

function oneFile(file: File): FormData {
  const form = new FormData();
  form.append("file", file);
  return form;
}

export function categoriesApi({ request, upload }: SessionTransport) {
  const base = "/v1/admin/categories";
  return {
    /**
     * A flat list in display order: each parent followed by its children.
     * Without the long description: `hasRichDescription` says per language
     * whether there is one.
     */
    list: (signal?: AbortSignal) =>
      request<ListResult<Category>>(base, { signal }),
    /** One category, with its long description (`richDescription`). */
    get: (id: Id, signal?: AbortSignal) =>
      request<{ category: CategoryDetail }>(`${base}/${id}`, { signal }),
    create: (input: CategoryInput) =>
      request<{ category: CategoryDetail }>(base, {
        method: "POST",
        body: input,
      }),
    /**
     * Translated objects are replaced as a whole, except `richDescription`:
     * it changes the languages it names and `null` removes it. The answer
     * carries the long description as it was stored.
     */
    update: (id: Id, input: Partial<CategoryInput>) =>
      request<{ category: CategoryDetail }>(`${base}/${id}`, {
        method: "PATCH",
        body: input,
      }),
    reorder: (input: CategoryOrderInput) =>
      request<void>(`${base}/order`, { method: "PUT", body: input }),
    remove: (id: Id) => request<void>(`${base}/${id}`, { method: "DELETE" }),
    /** The products directly in the category, every status, in display order (7). */
    products: (id: Id, signal?: AbortSignal) =>
      request<ListResult<ProductSummary>>(`${base}/${id}/products`, {
        signal,
      }),
    /** The new order of the products of the category; the answer is the whole list (7). */
    reorderProducts: (id: Id, input: CategoryProductOrderInput) =>
      request<ListResult<ProductSummary>>(`${base}/${id}/products/order`, {
        method: "PUT",
        body: input,
      }),
    putImage: (
      id: Id,
      file: File,
      onProgress?: Progress,
      signal?: AbortSignal,
    ) =>
      upload<{ category: CategoryDetail }>(`${base}/${id}/image`, {
        method: "PUT",
        formData: oneFile(file),
        onProgress,
        signal,
      }),
    patchImage: (id: Id, alt: TranslatedOptional) =>
      request<{ category: CategoryDetail }>(`${base}/${id}/image`, {
        method: "PATCH",
        body: { alt },
      }),
    removeImage: (id: Id) =>
      request<{ category: CategoryDetail }>(`${base}/${id}/image`, {
        method: "DELETE",
      }),
  };
}

export function productsApi({ request, upload }: SessionTransport) {
  const base = "/v1/admin/products";
  const images = (id: Id, variantId: Id) =>
    `${base}/${id}/variants/${variantId}/images`;
  return {
    list: (query: ProductQuery = {}, signal?: AbortSignal) =>
      request<PageResult<ProductSummary>>(base, {
        query: query as Query,
        signal,
      }),
    get: (id: Id, signal?: AbortSignal) =>
      request<{ product: ProductDetail }>(`${base}/${id}`, { signal }),
    create: (input: ProductInput) =>
      request<{ product: ProductDetail }>(base, {
        method: "POST",
        body: input,
      }),
    update: (id: Id, input: ProductPatch) =>
      request<{ product: ProductDetail }>(`${base}/${id}`, {
        method: "PATCH",
        body: input,
      }),
    remove: (id: Id) => request<void>(`${base}/${id}`, { method: "DELETE" }),
    /** Adds a pack size (8); the answer is the whole product. */
    addVariant: (id: Id, input: VariantInput) =>
      request<{ product: ProductDetail }>(`${base}/${id}/variants`, {
        method: "POST",
        body: input,
      }),
    /** Changes a pack size; send only what changes (8). */
    updateVariant: (id: Id, variantId: Id, input: VariantPatch) =>
      request<{ product: ProductDetail }>(
        `${base}/${id}/variants/${variantId}`,
        { method: "PATCH", body: input },
      ),
    /**
     * What a regular price or a margin would make of a pack size whose
     * price follows the buying price (8). Saves nothing.
     */
    priceCalculation: (
      id: Id,
      variantId: Id,
      input: PriceCalculationInput,
      signal?: AbortSignal,
    ) =>
      request<PriceCalculationResult>(
        `${base}/${id}/variants/${variantId}/price-calculation`,
        { method: "POST", body: input, signal },
      ),
    /** Removes a pack size for good: not the last one, not one an order holds (8). */
    removeVariant: (id: Id, variantId: Id) =>
      request<{ product: ProductDetail }>(
        `${base}/${id}/variants/${variantId}`,
        { method: "DELETE" },
      ),
    /** The prices one pack size had, newest first (8). */
    priceHistory: (id: Id, variantId: Id, signal?: AbortSignal) =>
      request<ListResult<PriceChange>>(
        `${base}/${id}/variants/${variantId}/price-history`,
        { signal },
      ),
    /** Sets the counted number of a pack size, or adds or removes units (8). */
    changeStock: (id: Id, variantId: Id, input: StockChangeInput) =>
      request<StockChangeResult>(`${base}/${id}/variants/${variantId}/stock`, {
        method: "POST",
        body: input,
      }),
    /** The stock history of a pack size, newest first, cursor paged (8). */
    stockMovements: (
      id: Id,
      variantId: Id,
      query: StockMovementQuery = {},
      signal?: AbortSignal,
    ) =>
      request<CursorResult<StockMovement>>(
        `${base}/${id}/variants/${variantId}/stock/movements`,
        { query: query as Query, signal },
      ),
    // The pictures of one pack size (8, doc/VARIANT_IMAGES.md). Every call
    // answers the whole product.
    /**
     * All-or-nothing: if one file is refused, nothing is stored. Each file
     * is brought to one size, or kept as uploaded when the options say so.
     */
    uploadImages: (
      id: Id,
      variantId: Id,
      files: File[],
      onProgress?: Progress,
      signal?: AbortSignal,
      options?: PictureUploadOptions,
    ) => {
      const form = new FormData();
      for (const file of files) form.append("files", file);
      return upload<{ product: ProductDetail }>(images(id, variantId), {
        method: "POST",
        formData: form,
        query: keptQuery(options),
        onProgress,
        signal,
      });
    },
    /** Shows pictures of another pack size here too; no file is stored twice. */
    copyImages: (id: Id, variantId: Id, input: ImageCopyInput) =>
      request<{ product: ProductDetail }>(`${images(id, variantId)}/copy`, {
        method: "POST",
        body: input,
      }),
    reorderImages: (id: Id, variantId: Id, orderedIds: Id[]) =>
      request<{ product: ProductDetail }>(`${images(id, variantId)}/order`, {
        method: "PUT",
        body: { orderedIds },
      }),
    /** The new file is brought to one size like an upload, whatever the old one was. */
    replaceImage: (
      id: Id,
      variantId: Id,
      imageId: Id,
      file: File,
      onProgress?: Progress,
      signal?: AbortSignal,
      options?: PictureUploadOptions,
    ) =>
      upload<{ product: ProductDetail }>(
        `${images(id, variantId)}/${imageId}`,
        {
          method: "PUT",
          formData: oneFile(file),
          query: keptQuery(options),
          onProgress,
          signal,
        },
      ),
    patchImage: (id: Id, variantId: Id, imageId: Id, input: ImagePatch) =>
      request<{ product: ProductDetail }>(
        `${images(id, variantId)}/${imageId}`,
        { method: "PATCH", body: input },
      ),
    removeImage: (id: Id, variantId: Id, imageId: Id) =>
      request<{ product: ProductDetail }>(
        `${images(id, variantId)}/${imageId}`,
        { method: "DELETE" },
      ),
  };
}

/** 8.2: CSV import and Excel export of the catalogue. */
export function catalogSheetsApi({ request }: SessionTransport) {
  const base = "/v1/admin/catalog";
  return {
    /** What an import would do, row by row. Nothing is written. */
    preview: (body: ImportBody, signal?: AbortSignal) =>
      request<ImportResult>(`${base}/import/preview`, {
        method: "POST",
        body,
        signal,
      }),
    /** Writes the rows; stops at the first row that fails while writing. */
    run: (body: ImportBody) =>
      request<ImportResult>(`${base}/import`, { method: "POST", body }),
    /** Every category or product as flat rows in the columns of the import. */
    export: (type: ImportSheetType, signal?: AbortSignal) =>
      request<ExportResult>(`${base}/export`, { query: { type }, signal }),
  };
}
