// A file the API answers (section 40, billing): the bytes and the name the
// `Content-Disposition` header gives it. The panel saves it under that name
// and never makes one up when the API sent one.

export interface ApiFile {
  blob: Blob;
  /** The name of `Content-Disposition`; `null` when the header names none. */
  filename: string | null;
  /** The media type the API names; empty when it names none. */
  type: string;
}

/**
 * The file name of a `Content-Disposition` header. `filename*` (RFC 5987,
 * UTF-8, percent-encoded) wins over the plain `filename`. A name never
 * carries a folder: what is left of a path is its last part.
 */
export function filenameOf(header: string | null): string | null {
  if (!header) return null;
  let name: string | null = null;
  const extended = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (extended) {
    try {
      name = decodeURIComponent((extended[1] ?? "").trim());
    } catch {
      name = null;
    }
  }
  if (name === null) {
    const plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/.exec(header);
    if (plain) name = (plain[1] ?? plain[2] ?? "").replace(/\\(.)/g, "$1");
  }
  if (name === null) return null;
  const last = name.split(/[\\/]/).pop()?.trim() ?? "";
  return last === "" ? null : last;
}

/** Reads a 2xx answer as a file. */
export async function fileFrom(response: Response): Promise<ApiFile> {
  const blob = await response.blob();
  return {
    blob,
    filename: filenameOf(response.headers.get("content-disposition")),
    type: response.headers.get("content-type") ?? blob.type,
  };
}

/** Hands a file to the browser to save, under the given name. */
export function saveFile(file: ApiFile, fallbackName: string): void {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename ?? fallbackName;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  // The download has its own copy once it started.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
