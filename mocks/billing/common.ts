// What every part of billing (40) shares: the audit log, the lock of a filed
// VAT return, the archive of files, and how a file is sent.

import { createHash } from "node:crypto";
import type {
  BillingFile,
  BillingFilePurpose,
} from "../../src/lib/api/types/index.ts";
import type { AdminRecord, Db } from "../db.ts";
import { fail, newId } from "../http.ts";
import { berlinDay, iso } from "../time.ts";
import type { BillingFileRecord } from "./store.ts";

/** What a handler knows about its request. */
export interface Scope {
  db: Db;
  admin: AdminRecord;
  now: number;
}

export const todayOf = (now: number) => berlinDay(now);

// --- Audit ---------------------------------------------------------------------

/** Notes a change. Every change of billing leaves one record. */
export function audit(
  scope: Scope,
  action: string,
  target: {
    type: string;
    id: string;
    label?: string | null;
    details?: Record<string, unknown> | null;
  },
): void {
  scope.db.billing.audit.push({
    id: newId(scope.now),
    at: iso(scope.now),
    adminId: scope.admin.id,
    adminEmail: scope.admin.email,
    action,
    entityType: target.type,
    entityId: target.id,
    label: target.label ?? null,
    details: target.details ?? null,
  });
}

// --- The lock of a filed VAT return -----------------------------------------------

/** The last closed day: the end of the newest filed period, or null. */
export function lockedUntil(db: Db): string | null {
  let newest: string | null = null;
  for (const period of db.billing.periods) {
    if (!newest || period.to > newest) newest = period.to;
  }
  return newest;
}

/** Refuses a day that lies in a filed period. */
export function assertOpen(
  db: Db,
  day: string,
  field: "date" | "issueDate" = "date",
): void {
  const locked = lockedUntil(db);
  if (locked && day <= locked) {
    throw fail(
      409,
      "BILLING_PERIOD_LOCKED",
      `The VAT return up to ${locked} is filed: nothing dated up to that day can be entered or changed. Use a day in the open period.`,
      { lockedUntil: locked, field },
    );
  }
}

// --- The archive --------------------------------------------------------------------

/** What the content of an upload is, by its first bytes: the browser's claim is not trusted. */
export function detectContentType(bytes: Uint8Array): string | null {
  if (bytes.length < 5) return null;
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to));
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((byte, index) => bytes[index] === byte)) return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  const head = new TextDecoder()
    .decode(bytes.subarray(0, 200))
    .replace(/^\uFEFF/, "")
    .trimStart();
  if (head.startsWith("<?xml") || /^<[A-Za-z]/.test(head)) {
    return "application/xml";
  }
  return null;
}

/**
 * Keeps a file. `years` is how long it must be kept, counted from the end
 * of the year it arrives in (§ 147 AO).
 */
export function storeFile(
  db: Db,
  now: number,
  content: { bytes: Uint8Array; name: string; contentType: string },
  purpose: BillingFilePurpose,
  years: number,
  owner: { type: "entry" | "document"; id: string } | null = null,
): BillingFileRecord {
  const year = Number(berlinDay(now).slice(0, 4));
  const file: BillingFileRecord = {
    id: newId(now),
    name: content.name.slice(0, 200) || "file",
    contentType: content.contentType,
    size: content.bytes.length,
    sha256: createHash("sha256").update(content.bytes).digest("hex"),
    purpose,
    retainUntil: `${year + years}-12-31`,
    createdAt: iso(now),
    bytes: content.bytes,
    ownerType: owner?.type ?? null,
    ownerId: owner?.id ?? null,
  };
  db.billing.files.push(file);
  return file;
}

export function fileView(file: BillingFileRecord): BillingFile {
  return {
    id: file.id,
    name: file.name,
    contentType: file.contentType,
    size: file.size,
    sha256: file.sha256,
    purpose: file.purpose,
    retainUntil: file.retainUntil,
    createdAt: file.createdAt,
  };
}

/** The files of a record, the oldest first. */
export function filesOf(
  db: Db,
  type: "entry" | "document",
  id: string,
): BillingFile[] {
  return db.billing.files
    .filter((file) => file.ownerType === type && file.ownerId === id)
    .map(fileView);
}

/** The file of the form field `file`, or `BILLING_FILE_INVALID`. */
export async function uploadedFile(
  request: Request,
): Promise<{ bytes: Uint8Array; name: string }> {
  const missing = () =>
    fail(
      400,
      "BILLING_FILE_INVALID",
      'Send the file in the form field "file".',
    );
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw missing();
  }
  const entry = form.get("file");
  if (!(entry instanceof File) || entry.size === 0) throw missing();
  return {
    bytes: new Uint8Array(await entry.arrayBuffer()),
    name: entry.name,
  };
}

/** A file as the API sends it: the name in both spellings of the header. */
export function sendFile(
  bytes: Uint8Array | string,
  name: string,
  contentType: string,
  disposition: "inline" | "attachment",
): Response {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
