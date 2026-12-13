// @vitest-environment jsdom
import { File as NodeFile } from "node:buffer";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCOUNTING_DOCUMENT_UPLOAD,
  type AccountingAccessRequest,
  type AccountingCategory,
  type AccountingDocument,
  type AccountingDocumentDetail,
  type CursorResult,
  type ListResult,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { statusMeta } from "@/lib/status";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { DocumentReviewView } from "./document-review-view";
import { DocumentsView } from "./documents-view";

// Invoices & Documents as a person uses it: the upload, and the review
// screen of one document with its steps. Every test checks what the API
// was sent and what the screen shows afterwards; what a document says is
// compared with the answer of the API, never with a value written here.

const BASE = "/v1/admin/accounting";
const DOCUMENTS = `${BASE}/documents`;

let api: TestApi;

const writes = () => api.calls.filter((call) => call.method !== "GET");
const dialog = () => screen.getByRole("dialog");

/** The notice with this title: what it says under it included. */
function notice(title: string, inside: HTMLElement = document.body) {
  // The same words may stand elsewhere, as a step of the history.
  const found = within(inside)
    .getAllByText(title)
    .map((element) =>
      element.closest<HTMLElement>('[role="status"], [role="alert"]'),
    )
    .filter((element): element is HTMLElement => element !== null);
  if (found.length !== 1 || !found[0]) {
    throw new Error(`${found.length} notices are titled "${title}"`);
  }
  return found[0];
}

/** Waits until the panel has stopped asking the API. */
async function settled() {
  let last = -1;
  let quiet = 0;
  await waitFor(
    () => {
      if (api.calls.length !== last) {
        last = api.calls.length;
        quiet = 0;
        throw new Error("The panel is still asking the API");
      }
      quiet += 1;
      if (quiet < 3) throw new Error("Waiting for the panel to settle");
    },
    { timeout: 15_000, interval: 60 },
  );
}

const detail = (id: string) =>
  api.request<AccountingDocumentDetail>("GET", `${DOCUMENTS}/${id}`);

/** The first document of the list the API answers for `query` that fits. */
async function documentWhere(
  query: string,
  fits: (document: AccountingDocumentDetail) => boolean,
): Promise<AccountingDocumentDetail> {
  const list = await api.request<CursorResult<AccountingDocument>>(
    "GET",
    `${DOCUMENTS}?limit=100&${query}`,
  );
  for (const row of list.items) {
    const found = await detail(row.id);
    if (fits(found)) return found;
  }
  throw new Error(`No document of "${query}" fits`);
}

const errorsOf = (document: AccountingDocumentDetail) =>
  document.issues.filter((issue) => issue.severity === "error");

/** Opens the review screen of a document, as the owner or as a tax adviser. */
async function review(
  document: AccountingDocumentDetail,
  who: "owner" | "adviser" = "owner",
) {
  api.calls.length = 0;
  const rendered = renderPanel(<DocumentReviewView />, {
    path: routes.accountingDocument(document.id),
    params: { id: document.id },
    ...(who === "adviser"
      ? {
          role: "steuerberater",
          permissions: ["accounting.read", "accounting.export"],
        }
      : {}),
  });
  expect(
    await screen.findByRole("heading", { level: 1, name: document.reference }),
  ).toBeVisible();
  await settled();
  return rendered;
}

// --- The upload ------------------------------------------------------------------

interface SentUpload {
  method: string;
  path: string;
  /** The headers the panel set itself, names in small letters. */
  headers: string[];
  fields: Record<string, string>;
  files: { field: string; name: string; type: string }[];
}

/**
 * Stands in for `XMLHttpRequest`, which jsdom has but cannot send. What
 * the panel hands over is kept as it is (the form of a multipart request)
 * and then sent to the mock API through `fetch`, text fields included.
 */
function catchUploads(): SentUpload[] {
  const sent: SentUpload[] = [];
  class FakeUpload {
    upload: { onprogress: ((event: ProgressEvent) => void) | null } = {
      onprogress: null,
    };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    status = 0;
    responseText = "";
    withCredentials = false;
    responseType = "";
    private method = "GET";
    private url = "";
    private headers: Record<string, string> = {};
    private response: Response | null = null;

    open(method: string, url: string) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    getResponseHeader(name: string) {
      return this.response?.headers.get(name) ?? null;
    }
    abort() {
      this.onabort?.();
    }
    send(body: unknown) {
      void (async () => {
        if (!(body instanceof FormData)) {
          throw new Error("The upload was not sent as a form");
        }
        const record: SentUpload = {
          method: this.method,
          path: new URL(this.url).pathname,
          headers: Object.keys(this.headers).map((name) => name.toLowerCase()),
          fields: {},
          files: [],
        };
        const boundary = "----panel-test-upload";
        const encoder = new TextEncoder();
        const parts: Uint8Array[] = [];
        for (const [name, value] of body.entries()) {
          if (typeof value === "string") {
            record.fields[name] = value;
            parts.push(
              encoder.encode(
                `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
              ),
            );
            continue;
          }
          record.files.push({
            field: name,
            name: value.name,
            type: value.type,
          });
          parts.push(
            encoder.encode(
              `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${value.name}"\r\nContent-Type: ${value.type}\r\n\r\n`,
            ),
          );
          parts.push(new Uint8Array(await value.arrayBuffer()));
          parts.push(encoder.encode("\r\n"));
        }
        parts.push(encoder.encode(`--${boundary}--\r\n`));
        const bytes = new Uint8Array(
          parts.reduce((sum, part) => sum + part.length, 0),
        );
        let offset = 0;
        for (const part of parts) {
          bytes.set(part, offset);
          offset += part.length;
        }
        sent.push(record);
        // Node's multipart parser makes its files with the page's `File`
        // (jsdom's here) and then does not recognise them: it gets Node's
        // own class while the mock reads the request.
        const pageFile = globalThis.File;
        globalThis.File = NodeFile as unknown as typeof File;
        let response: Response;
        try {
          response = await fetch(this.url, {
            method: this.method,
            headers: {
              ...this.headers,
              "Content-Type": `multipart/form-data; boundary=${boundary}`,
            },
            body: bytes,
          });
        } finally {
          globalThis.File = pageFile;
        }
        this.response = response;
        this.status = response.status;
        this.responseText = await response.text();
        this.onload?.();
      })();
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeUpload);
  return sent;
}

const pdf = (name: string) =>
  new File([`%PDF-1.4\n% ${name}\n`], name, { type: "application/pdf" });

const xmlInvoice = (name: string) =>
  new File(
    ['<?xml version="1.0" encoding="UTF-8"?>\n<Invoice></Invoice>\n'],
    name,
    { type: "application/xml" },
  );

/** A category an incoming document can be filed under, as the API lists it. */
async function aCategory(): Promise<AccountingCategory> {
  const list = await api.request<ListResult<AccountingCategory>>(
    "GET",
    `${BASE}/categories?activeOnly=true`,
  );
  const found = list.items.find((category) => category.active);
  if (!found) throw new Error("No category is active");
  return found;
}

/** Opens Invoices & Documents and its upload dialog. */
async function openUpload() {
  api.calls.length = 0;
  const rendered = renderPanel(<DocumentsView />, {
    path: routes.accountingDocuments,
  });
  await rendered.user.click(
    await screen.findByRole("button", { name: "Upload documents" }),
  );
  await within(dialog()).findByRole("combobox", { name: /^Category/ });
  await settled();
  return rendered;
}

const filePicker = () =>
  within(dialog()).getByLabelText<HTMLInputElement>(
    "Choose the files to upload",
  );

/** Hands files to the picker as a person's choice does, whatever their type. */
function choose(files: File[]) {
  fireEvent.change(filePicker(), { target: { files } });
}

beforeEach(() => {
  api = installTestApi();
  // jsdom has no object URLs: the file pane of the review screen asks for one.
  Object.assign(URL, {
    createObjectURL: () => "blob:test",
    revokeObjectURL: () => undefined,
  });
});

describe("uploading documents", () => {
  it("takes no file before a category is chosen", async () => {
    await api.signIn("owner");
    const category = await aCategory();
    const sent = catchUploads();
    const { user } = await openUpload();

    expect(
      within(dialog()).getByText(
        "Choose the category first. The files are filed under it.",
      ),
    ).toBeVisible();
    expect(filePicker()).toBeDisabled();
    expect(
      within(dialog()).getByRole("button", { name: "Upload" }),
    ).toBeDisabled();

    await user.selectOptions(
      within(dialog()).getByRole("combobox", { name: /^Category/ }),
      category.id,
    );
    expect(filePicker()).toBeEnabled();
    // A category alone is not an upload either.
    expect(
      within(dialog()).getByRole("button", { name: "Upload" }),
    ).toBeDisabled();
    expect(sent).toEqual([]);
    expect(writes()).toEqual([]);
  });

  it("sends the files as one multipart request and lists each with the way to its review screen", async () => {
    await api.signIn("owner");
    const category = await aCategory();
    const sent = catchUploads();
    const { user } = await openUpload();

    await user.selectOptions(
      within(dialog()).getByRole("combobox", { name: /^Category/ }),
      category.id,
    );
    choose([pdf("rechnung-a.pdf"), xmlInvoice("rechnung-b.xml")]);
    await user.click(
      within(dialog()).getByRole("button", { name: "Upload 2 files" }),
    );

    const result = await within(dialog()).findByRole("list", {
      name: "The uploaded documents",
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      method: "POST",
      path: DOCUMENTS,
      fields: { categoryId: category.id },
      files: [
        { field: "files", name: "rechnung-a.pdf" },
        { field: "files", name: "rechnung-b.xml" },
      ],
    });
    // The browser writes the type of a form with its boundary: the panel must not.
    expect(sent[0]?.headers).not.toContain("content-type");
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${DOCUMENTS}`,
    ]);

    // What the API stored: the two newest documents, each under the category.
    const stored = await api.request<CursorResult<AccountingDocument>>(
      "GET",
      `${DOCUMENTS}?limit=100`,
    );
    for (const name of ["rechnung-a.pdf", "rechnung-b.xml"]) {
      const document = stored.items.find((row) => row.file?.name === name);
      if (!document) throw new Error(`${name} was not stored`);
      expect(document.category?.id).toBe(category.id);
      const row = within(result).getByText(name).closest("li") as HTMLElement;
      expect(within(row).getByText(document.reference)).toBeVisible();
      expect(
        within(row).getByRole("link", {
          name: `Review: ${document.reference}`,
        }),
      ).toHaveAttribute("href", routes.accountingDocument(document.id));
    }
    expect(within(result).getAllByRole("listitem")).toHaveLength(2);
  });

  it("says before sending that a file has a wrong type or is one too many", async () => {
    await api.signIn("owner");
    const category = await aCategory();
    const sent = catchUploads();
    const { user } = await openUpload();
    const most = ACCOUNTING_DOCUMENT_UPLOAD.maxFiles;

    await user.selectOptions(
      within(dialog()).getByRole("combobox", { name: /^Category/ }),
      category.id,
    );
    choose([new File(["Notizen"], "notizen.txt", { type: "text/plain" })]);
    const wrongType = notice("One file was not taken", dialog());
    expect(wrongType).toHaveTextContent(/notizen\.txt: Not one of PDF/);
    expect(
      within(dialog()).getByRole("button", { name: "Upload" }),
    ).toBeDisabled();

    choose(
      Array.from({ length: most + 1 }, (_, index) =>
        pdf(`rechnung-${index + 1}.pdf`),
      ),
    );
    const tooMany = notice("One file was not taken", dialog());
    expect(tooMany).toHaveTextContent(
      `rechnung-${most + 1}.pdf: One upload takes ${most} files. Upload this one afterwards.`,
    );
    expect(
      within(
        within(dialog()).getByRole("list", { name: "The files to upload" }),
      ).getAllByRole("listitem"),
    ).toHaveLength(most);
    expect(
      within(dialog()).getByRole("button", { name: `Upload ${most} files` }),
    ).toBeEnabled();
    expect(sent).toEqual([]);
    expect(writes()).toEqual([]);
  });
});

// --- The review screen -----------------------------------------------------------

const pageHeader = () =>
  screen.getByRole("heading", { level: 1 }).closest("header") as HTMLElement;
const form = () =>
  screen.getByRole("form", { name: "The fields of the document" });
/** The badge of the status in the header: a button may carry the same words. */
const statusBadge = (status: AccountingDocumentDetail["status"]) =>
  within(pageHeader()).getByText(
    statusMeta("accountingDocument", status).label,
    { ignore: "button" },
  );

/** The fields of the form a reader can name, by the path the API uses. */
const FIELD_OF_PATH: Record<string, RegExp> = {
  dueDate: /^Due date/,
  invoiceDate: /^Invoice date/,
  invoiceNumber: /^Invoice number/,
  "party.iban": /^IBAN/,
  "party.vatId": /^VAT ID/,
};

/** The control of a field the reader named, and the row of its label. */
function fieldOf(path: string) {
  const label = FIELD_OF_PATH[path];
  if (!label) throw new Error(`The test does not know the field "${path}"`);
  const control = within(form()).getByLabelText<HTMLInputElement>(label);
  const row = control.labels?.[0]?.parentElement;
  if (!row) throw new Error(`The field "${path}" has no label`);
  return { control, row };
}

const waitsForReview = (document: AccountingDocumentDetail) =>
  errorsOf(document).length === 0 && document.duplicateOf === null;

describe("reviewing a document", () => {
  it("marks what the reader of an XML invoice was unsure of and what it did not find", async () => {
    await api.signIn("owner");
    const found = await documentWhere(
      "status=pending_review",
      (document) =>
        document.extraction?.method === "xrechnung" &&
        document.extraction.uncertain.length > 0 &&
        document.extraction.missing.length > 0,
    );
    await review(found);

    expect(notice("Read from the XML invoice (XRechnung)")).toHaveTextContent(
      "They are marked in the form until they are corrected.",
    );
    for (const path of found.extraction?.uncertain ?? []) {
      const { control, row } = fieldOf(path);
      expect(within(row).getByText("Check")).toBeVisible();
      expect(control).toHaveAccessibleDescription(
        expect.stringContaining("The reader was not sure of this."),
      );
    }
    for (const path of found.extraction?.missing ?? []) {
      const { control, row } = fieldOf(path);
      expect(within(row).getByText("Not found")).toBeVisible();
      expect(control).toHaveValue("");
      expect(control).toHaveAccessibleDescription(
        expect.stringContaining("The reader did not find this."),
      );
    }
    // Nothing else is marked.
    expect(within(form()).getAllByText("Check")).toHaveLength(
      found.extraction?.uncertain.length ?? 0,
    );
    expect(within(form()).getAllByText("Not found")).toHaveLength(
      found.extraction?.missing.length ?? 0,
    );
  });

  it("says to type the fields in when a PDF could not be read", async () => {
    await api.signIn("owner");
    const found = await documentWhere(
      "status=pending_review",
      (document) =>
        document.file?.mimeType === "application/pdf" &&
        document.extraction !== null &&
        document.extraction.status !== "done",
    );
    await review(found);

    expect(notice("Type the fields in")).toHaveTextContent(
      "Nothing is filled in for you: type every field from the file beside the form.",
    );
    expect(
      await screen.findByTitle(`The file ${found.file?.name ?? ""}`),
    ).toBeVisible();
    expect(within(form()).queryByText("Check")).not.toBeInTheDocument();
    expect(within(form()).queryByText("Not found")).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("saves what was typed into the fields with PATCH", async () => {
    await api.signIn("owner");
    const found = await documentWhere(
      "status=pending_review",
      (document) =>
        document.extraction !== null &&
        document.extraction.status !== "done" &&
        document.data.party.name === null &&
        document.data.invoiceNumber === null,
    );
    const { user, unhandled } = await review(found);
    const save = within(form()).getByRole("button", {
      name: "Save the fields",
    });
    expect(save).toBeDisabled();

    await user.type(within(form()).getByLabelText(/^Name/), "Mühle Sonnenhof");
    await user.type(
      within(form()).getByLabelText(/^Invoice number/),
      "MS-2041",
    );
    await user.click(save);

    expect(await screen.findByText("Document saved")).toBeVisible();
    const sent = writes();
    expect(sent.map((call) => `${call.method} ${call.path}`)).toEqual([
      `PATCH ${DOCUMENTS}/${found.id}`,
    ]);
    expect(sent[0]?.body).toMatchObject({
      data: {
        party: { name: "Mühle Sonnenhof" },
        invoiceNumber: "MS-2041",
      },
    });

    const saved = await detail(found.id);
    expect(saved.data.party.name).toBe("Mühle Sonnenhof");
    expect(saved.data.invoiceNumber).toBe("MS-2041");
    await settled();
    expect(within(form()).getByLabelText(/^Name/)).toHaveValue(
      saved.data.party.name,
    );
    expect(within(form()).getByLabelText(/^Invoice number/)).toHaveValue(
      saved.data.invoiceNumber,
    );
    expect(save).toBeDisabled();
    expect(unhandled).toEqual([]);
  });
});

describe("the steps of a document", () => {
  it("blocks Approve while the checks find an error and sends nothing", async () => {
    await api.signIn("owner");
    const found = await documentWhere(
      "status=pending_review",
      (document) => errorsOf(document).length > 0,
    );
    await review(found);

    const approve = within(pageHeader()).getByRole("button", {
      name: "Approve",
    });
    expect(approve).toBeDisabled();
    // Why it is blocked is said to everyone, not only on hover.
    expect(approve.closest('[role="group"]')).toHaveAccessibleName(
      /of the checks stands? in the way\. Correct and save first\./,
    );
    expect(
      screen.getByRole("heading", {
        name: /the document cannot be approved until they are corrected/,
      }),
    ).toBeVisible();
    for (const issue of errorsOf(found)) {
      expect(screen.getAllByText(issue.message).length).toBeGreaterThan(0);
    }

    fireEvent.click(approve);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
    expect((await detail(found.id)).status).toBe(found.status);
  });

  it("approves a document the checks find nothing wrong with and shows it as approved", async () => {
    await api.signIn("owner");
    const found = await documentWhere("status=pending_review", waitsForReview);
    const { user, unhandled } = await review(found);

    await user.click(
      within(pageHeader()).getByRole("button", { name: "Approve" }),
    );
    expect(
      within(dialog()).getByRole("heading", {
        name: `Approve ${found.reference}?`,
      }),
    ).toBeVisible();
    await user.click(within(dialog()).getByRole("button", { name: "Approve" }));

    expect(
      await screen.findByText(`${found.reference} approved`),
    ).toBeVisible();
    const sent = writes();
    expect(sent.map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${DOCUMENTS}/${found.id}/approve`,
    ]);
    expect(sent[0]?.body).toEqual({});

    expect((await detail(found.id)).status).toBe("approved");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(statusBadge("approved")).toBeVisible();
    expect(
      within(pageHeader()).queryByRole("button", { name: "Approve" }),
    ).not.toBeInTheDocument();
    expect(
      within(pageHeader()).getByRole("button", { name: "Reopen" }),
    ).toBeEnabled();
    expect(unhandled).toEqual([]);
  });

  it("approves a likely duplicate only as Approve anyway, with acceptDuplicate", async () => {
    await api.signIn("owner");
    const found = await documentWhere(
      "status=pending_review",
      (document) =>
        document.duplicateOf !== null && errorsOf(document).length === 0,
    );
    const other = found.duplicateOf;
    if (!other) throw new Error("The document is no duplicate");
    const { user, unhandled } = await review(found);

    expect(
      within(pageHeader()).getByText("Looks like a duplicate"),
    ).toBeVisible();
    expect(
      within(notice("An older document looks the same")).getByRole("link", {
        name: other.reference,
      }),
    ).toHaveAttribute("href", routes.accountingDocument(other.id));

    await user.click(
      within(pageHeader()).getByRole("button", { name: "Approve" }),
    );
    expect(
      within(dialog()).getByRole("heading", {
        name: "This looks like a duplicate. Approve anyway?",
      }),
    ).toBeVisible();
    expect(
      within(dialog()).getByRole("link", { name: other.reference }),
    ).toBeVisible();
    await user.click(
      within(dialog()).getByRole("button", { name: "Approve anyway" }),
    );

    expect(
      await screen.findByText(`${found.reference} approved`),
    ).toBeVisible();
    const sent = writes();
    expect(sent.map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${DOCUMENTS}/${found.id}/approve`,
    ]);
    expect(sent[0]?.body).toEqual({ acceptDuplicate: true });
    expect((await detail(found.id)).status).toBe("approved");
    await waitFor(() => expect(statusBadge("approved")).toBeVisible());
    expect(unhandled).toEqual([]);
  });

  it("sends a document back for correction with the note of what is wrong", async () => {
    await api.signIn("owner");
    const found = await documentWhere("status=pending_review", waitsForReview);
    const { user, unhandled } = await review(found);
    const note = "Die Lieferadresse fehlt, bitte neu anfordern.";

    await user.click(
      within(pageHeader()).getByRole("button", { name: "Needs correction" }),
    );
    const send = within(dialog()).getByRole("button", { name: "Send back" });
    // Sending back without saying what is wrong is not offered.
    expect(send).toBeDisabled();
    await user.type(
      within(dialog()).getByLabelText(/^What needs correcting/),
      note,
    );
    await user.click(send);

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    const sent = writes();
    expect(sent.map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${DOCUMENTS}/${found.id}/needs-correction`,
    ]);
    expect(sent[0]?.body).toEqual({ note });

    const after = await detail(found.id);
    expect(after.status).toBe("needs_correction");
    expect(statusBadge("needs_correction")).toBeVisible();
    expect(notice("Sent back for correction")).toHaveTextContent(note);
    expect(unhandled).toEqual([]);
  });

  it("reopens an approved document with the reason", async () => {
    await api.signIn("owner");
    const pending = await documentWhere(
      "status=pending_review",
      waitsForReview,
    );
    const found = await api.request<AccountingDocumentDetail>(
      "POST",
      `${DOCUMENTS}/${pending.id}/approve`,
      {},
    );
    expect(found.status).toBe("approved");
    const { user, unhandled } = await review(found);
    const note = "Die Menge wird korrigiert.";

    await user.click(
      within(pageHeader()).getByRole("button", { name: "Reopen" }),
    );
    expect(
      within(dialog()).getByRole("heading", {
        name: `Reopen ${found.reference}?`,
      }),
    ).toBeVisible();
    await user.type(
      within(dialog()).getByLabelText(/^Why it is reopened/),
      note,
    );
    await user.click(within(dialog()).getByRole("button", { name: "Reopen" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    const sent = writes();
    expect(sent.map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${DOCUMENTS}/${found.id}/reopen`,
    ]);
    expect(sent[0]?.body).toEqual({ note });

    const after = await detail(found.id);
    expect(after.status).toBe("pending_review");
    expect(statusBadge("pending_review")).toBeVisible();
    expect(
      within(pageHeader()).getByRole("button", { name: "Approve" }),
    ).toBeEnabled();
    expect(unhandled).toEqual([]);
  });
});

describe("comments and requests", () => {
  it("shows the open request of a tax adviser and resolves it", async () => {
    await api.signIn("owner");
    const found = await documentWhere("", (document) =>
      document.comments.some(
        (comment) => comment.kind === "request" && comment.resolvedAt === null,
      ),
    );
    const open = found.comments.filter(
      (comment) => comment.kind === "request" && comment.resolvedAt === null,
    );
    const request = open[0];
    if (!request) throw new Error("The document has no open request");
    const { user, unhandled } = await review(found);

    expect(screen.getAllByText("Open request")).toHaveLength(open.length);
    const entry = screen.getByText(request.text).closest("li") as HTMLElement;
    expect(within(entry).getByText("Open request")).toBeVisible();
    await user.click(within(entry).getByRole("button", { name: /^Resolve/ }));

    await waitFor(() =>
      expect(
        within(
          screen.getByText(request.text).closest("li") as HTMLElement,
        ).queryByText("Open request"),
      ).not.toBeInTheDocument(),
    );
    const sent = writes();
    expect(sent.map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${DOCUMENTS}/${found.id}/comments/${request.id}/resolve`,
    ]);

    const after = await detail(found.id);
    expect(
      after.comments.find((comment) => comment.id === request.id)?.resolvedAt,
    ).not.toBeNull();
    expect(after.openRequests).toBe(found.openRequests - 1);
    const resolved = screen
      .getByText(request.text)
      .closest("li") as HTMLElement;
    expect(within(resolved).getByText(/^Resolved /)).toBeVisible();
    expect(
      within(resolved).queryByRole("button", { name: /^Resolve/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryAllByText("Open request")).toHaveLength(
      after.openRequests,
    );
    expect(unhandled).toEqual([]);
  });

  it("lets a tax adviser who may comment add a request that stays open", async () => {
    await api.signIn("adviserGranted");
    const found = await documentWhere(
      "status=pending_review",
      (document) => document.comments.length === 0,
    );
    const { user, unhandled } = await review(found, "adviser");
    const text = "Bitte den Lieferschein zur Rechnung nachreichen.";

    await user.type(
      screen.getByLabelText(/^Write a comment or a request/),
      text,
    );
    await user.selectOptions(
      screen.getByRole("combobox", { name: /^What it is/ }),
      "request",
    );
    await user.click(screen.getByRole("button", { name: "Add the request" }));

    const entry = (await screen.findByText(text)).closest("li") as HTMLElement;
    expect(within(entry).getByText("Open request")).toBeVisible();
    const sent = writes();
    expect(sent.map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${DOCUMENTS}/${found.id}/comments`,
    ]);
    expect(sent[0]?.body).toEqual({ text, kind: "request" });

    const after = await detail(found.id);
    expect(after.comments.map((comment) => comment.text)).toEqual([text]);
    expect(after.comments[0]).toMatchObject({
      kind: "request",
      resolvedAt: null,
    });
    expect(after.openRequests).toBe(found.openRequests + 1);
    expect(unhandled).toEqual([]);
  });
});

describe("a tax adviser without grants", () => {
  it("sees Request permission in place of Approve and asks the owner for it", async () => {
    await api.signIn("adviser");
    const found = await documentWhere("status=pending_review", waitsForReview);
    const { user, unhandled } = await review(found, "adviser");
    const reason = "Um die Rechnungen des Monats freizugeben.";

    // No button that changes the books is shown at all.
    expect(document.querySelectorAll("[data-permission]")).toHaveLength(0);
    expect(
      within(pageHeader()).queryByRole("button", { name: "Approve" }),
    ).not.toBeInTheDocument();
    await user.click(
      within(pageHeader()).getByRole("button", {
        name: "Request permission: Approve documents",
      }),
    );

    expect(
      within(dialog()).getByRole("heading", { name: "Request permission" }),
    ).toBeVisible();
    // What was asked for is chosen already, and nothing else.
    const chosen = within(dialog()).getAllByRole("checkbox", { checked: true });
    expect(chosen).toHaveLength(1);
    expect(chosen[0]).toBe(
      within(dialog()).getByRole("checkbox", { name: /^Approve documents/ }),
    );
    await user.type(
      within(dialog()).getByLabelText(/^Why you need it/),
      reason,
    );
    await user.click(
      within(dialog()).getByRole("button", { name: "Ask the owner" }),
    );

    expect(await screen.findByText("The owner was asked")).toBeVisible();
    const sent = writes();
    expect(sent.map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${BASE}/access/requests`,
    ]);
    expect(sent[0]?.body).toEqual({
      permissions: ["accounting.approve"],
      reason,
    });

    const asked = await api.request<CursorResult<AccountingAccessRequest>>(
      "GET",
      `${BASE}/access/requests?status=pending`,
    );
    expect(asked.items[0]).toMatchObject({
      permissions: ["accounting.approve"],
      reason,
      status: "pending",
    });
    // Asking changes nothing on the document.
    expect((await detail(found.id)).status).toBe(found.status);
    expect(unhandled).toEqual([]);
  });
});
