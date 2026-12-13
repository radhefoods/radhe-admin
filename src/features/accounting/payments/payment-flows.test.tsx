// @vitest-environment jsdom
import { File as NodeFile } from "node:buffer";
import { configure, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AccountingAccount,
  AccountingAutoMatchResult,
  AccountingDocument,
  AccountingDocumentDetail,
  AccountingImportResult,
  AccountingSuggestion,
  AccountingTaxCalendar,
  AccountingTaxObligation,
  AccountingTransaction,
  AccountingTransactionDetail,
  AccountingTransactionSummary,
  CursorResult,
  ListResult,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { centsToInput } from "@/lib/format/money";
import { statusMeta } from "@/lib/status";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { cents, count } from "../shared/format";
import { MovementDialog } from "./movement-dialog";
import { documentTitle, typeLabel } from "./payments";
import { PaymentsView } from "./payments-view";

// The flows of Payments & Transactions against the mock API: what a person
// does, what the API is sent, and what the screen shows afterwards. Every
// figure on the screen is compared with what the API answers.

// The screen asks for its summary and then for its list: under load on a
// small machine that takes longer than the usual second.
configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 40_000 });

const BASE = "/v1/admin/accounting";
const TRANSACTIONS = `${BASE}/transactions`;
const PAGE = "/accounting/payments";

/** A tax adviser the owner has granted nothing. */
const ADVISER = {
  role: "steuerberater",
  permissions: ["accounting.read", "accounting.export"],
};

type User = ReturnType<typeof renderPanel>["user"];
type RenderOptions = Parameters<typeof renderPanel>[1];

let api: TestApi;
const writes = () => api.calls.filter((call) => call.method !== "GET");

const dialog = () => screen.getByRole("dialog");
const table = () => screen.getByRole("table", { name: "Movements of money" });
const openButtons = () =>
  within(table()).queryAllByRole("button", { name: /^Open the movement of/ });

/** The accounts as the API lists them. */
const accountsOfApi = async () =>
  (await api.request<ListResult<AccountingAccount>>("GET", `${BASE}/accounts`))
    .items;

/** The first account of a type that takes movements. */
async function account(type: AccountingAccount["type"]) {
  const found = (await accountsOfApi()).find(
    (entry) => entry.type === type && entry.active,
  );
  if (!found) throw new Error(`No account of the type ${type}`);
  return found;
}

/**
 * Approved bills nothing is paid of, as the list to choose from asks for
 * them, with more open than `above` cents.
 */
async function unpaidBills(above = 0) {
  const list = await api.request<CursorResult<AccountingDocument>>(
    "GET",
    `${BASE}/documents?status=approved&paymentStatus=unpaid&limit=20`,
  );
  return list.items.filter(
    (entry) =>
      entry.direction === "incoming" && entry.payment.outstanding > above,
  );
}

const documentOfApi = (id: string) =>
  api.request<AccountingDocumentDetail>("GET", `${BASE}/documents/${id}`);

const movementsOfApi = async (query: string) =>
  (
    await api.request<CursorResult<AccountingTransaction>>(
      "GET",
      `${TRANSACTIONS}?${query}`,
    )
  ).items;

const movementOfApi = (id: string) =>
  api.request<AccountingTransactionDetail>("GET", `${TRANSACTIONS}/${id}`);

/** A movement that is still to assign in an open month, with the document the API suggests first. */
async function movementWithSuggestion() {
  const closed = api.mock.db().accounting.closedMonths;
  for (const movement of await movementsOfApi("reconciled=false&limit=100")) {
    if (closed.includes(movement.date.slice(0, 7))) continue;
    const { items } = await api.request<ListResult<AccountingSuggestion>>(
      "GET",
      `${TRANSACTIONS}/${movement.id}/suggestions`,
    );
    const [suggestion] = items;
    if (suggestion) return { movement, suggestion };
  }
  throw new Error("The API suggests a document for no movement");
}

/** What the API answers to a call it refuses: its error as it was sent. */
async function refusal(method: string, path: string, body?: unknown) {
  try {
    await api.request(method, path, body);
  } catch (error) {
    const text = error instanceof Error ? error.message : "";
    const answer = JSON.parse(text.slice(text.indexOf("{"))) as {
      error: { code: string; message: string };
    };
    return answer.error;
  }
  throw new Error(`${method} ${path} was not refused`);
}

/**
 * Keeps what the API answers to every change the panel sends, so that a
 * figure the panel prints from such an answer can be compared with it.
 */
function catchAnswers() {
  const answers: { path: string; body: unknown }[] = [];
  const inner = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await inner(input, init);
      if (init?.method && init.method !== "GET") {
        const text = await response.clone().text();
        answers.push({
          path: new URL(input instanceof Request ? input.url : String(input))
            .pathname,
          body: text ? (JSON.parse(text) as unknown) : undefined,
        });
      }
      return response;
    },
  );
  return function answerOf<T>(path: string): T {
    const found = answers.find((answer) => answer.path === path);
    if (!found) throw new Error(`The panel did not call ${path}`);
    return found.body as T;
  };
}

/**
 * Stands in for `XMLHttpRequest` as `src/test/upload.ts` does, and sends
 * the text fields of the form as well: a statement goes with its account.
 * Answers what each upload carried.
 */
function installStatementUpload() {
  const sent: Record<string, string>[] = [];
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
    private method = "POST";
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
    send(body: FormData) {
      void (async () => {
        const boundary = "----panel-test-statement";
        const encoder = new TextEncoder();
        const parts: Uint8Array[] = [];
        const fields: Record<string, string> = {};
        for (const [name, value] of body.entries()) {
          const head = `--${boundary}\r\nContent-Disposition: form-data; name="${name}"`;
          if (typeof value === "string") {
            fields[name] = value;
            parts.push(encoder.encode(`${head}\r\n\r\n${value}\r\n`));
            continue;
          }
          fields[name] = value.name;
          parts.push(
            encoder.encode(
              `${head}; filename="${value.name}"\r\nContent-Type: ${value.type}\r\n\r\n`,
            ),
          );
          parts.push(new Uint8Array(await value.arrayBuffer()));
          parts.push(encoder.encode("\r\n"));
        }
        parts.push(encoder.encode(`--${boundary}--\r\n`));
        sent.push(fields);
        const bytes = new Uint8Array(
          parts.reduce((length, part) => length + part.length, 0),
        );
        let offset = 0;
        for (const part of parts) {
          bytes.set(part, offset);
          offset += part.length;
        }
        // The mock reads the file with Node's own `File` (see src/test/upload.ts).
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

/** Opens the screen and waits for the list of movements. */
async function open(query = "", options: RenderOptions = {}) {
  const rendered = renderPanel(<PaymentsView />, {
    ...options,
    path: `${PAGE}${query}`,
  });
  await screen.findByRole("heading", {
    level: 1,
    name: "Payments & Transactions",
  });
  // An empty list is said in words, without a table.
  await waitFor(() => {
    if (screen.queryByText("No movement here")) return;
    expect(table()).toHaveAttribute("aria-busy", "false");
  });
  return rendered;
}

/**
 * Opens the screen with the list searched by the text of one movement, and
 * answers how to open that movement: by its place in what the API lists.
 */
async function openListOf(
  movement: AccountingTransaction,
  options: RenderOptions = {},
) {
  const term = movement.reference ?? movement.counterparty;
  if (!term) throw new Error("The movement has no text to search by");
  const search = encodeURIComponent(term);
  const listed = await movementsOfApi(`search=${search}&limit=50`);
  const at = listed.findIndex((entry) => entry.id === movement.id);
  const rendered = await open(`?allDates=true&q=${search}`, options);
  await waitFor(() => expect(openButtons()).toHaveLength(listed.length));
  return {
    ...rendered,
    async openIt() {
      await rendered.user.click(openButtons()[at] as HTMLElement);
      await within(dialog()).findByText("What it pays");
    },
  };
}

/** The form to record a movement, opened from the head of the screen. */
async function recordMovement(user: User) {
  await user.click(screen.getByRole("button", { name: "Record a movement" }));
  await within(dialog()).findByLabelText(/^Account/);
  return within(dialog());
}

/** Adds a document from the list to choose from, and answers its amount field. */
async function addDocument(user: User, bill: AccountingDocument) {
  const form = within(dialog());
  if (!form.queryByRole("searchbox")) {
    await user.click(form.getByRole("button", { name: "Add a document" }));
  }
  await user.click(
    await form.findByRole("button", { name: `Add ${bill.reference}` }),
  );
  return form.getByLabelText(`Amount for ${documentTitle(bill)}`);
}

/** Types into a field in place of what stands there. */
async function retype(user: User, field: HTMLElement, value: string) {
  await user.clear(field);
  await user.type(field, value);
}

/** The label the panel prints for a payment status of the API. */
const paymentLabel = (document: AccountingDocumentDetail) =>
  statusMeta("accountingPayment", document.payment.status).label;

/** The row of a document in "What it pays" of the open movement. */
async function paidRow(document: AccountingDocumentDetail) {
  const link = await within(dialog()).findByRole("link", {
    name: documentTitle(document),
  });
  return within(link.closest("li") as HTMLElement);
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn("owner");
});

describe("recording a movement", () => {
  it("pays one bill with the amounts as typed, and shows the bill as the API states it afterwards", async () => {
    const [bill] = await unpaidBills();
    if (!bill) throw new Error("No unpaid bill");
    const bank = await account("bank");
    const typed = centsToInput(bill.payment.outstanding);
    // The list shows what pays this bill: nothing yet.
    const { user } = await open(`?allDates=true&documentId=${bill.id}`);
    expect(screen.getByText("No movement here")).toBeInTheDocument();

    const form = await recordMovement(user);
    await user.selectOptions(form.getByLabelText(/^Account/), bank.id);
    await user.selectOptions(form.getByLabelText(/^Direction/), "out");
    await user.type(form.getByLabelText(/^Amount\*?$/), typed);
    const share = await addDocument(user, bill);
    // The field starts with what the API states as open on the bill.
    expect(share).toHaveValue(typed);
    await retype(user, share, typed);
    api.calls.length = 0;
    await user.click(form.getByRole("button", { name: "Record the movement" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: TRANSACTIONS,
      body: {
        accountId: bank.id,
        date: berlinDay(),
        amount: -bill.payment.outstanding,
        type: "payment",
        allocations: [
          { documentId: bill.id, amount: bill.payment.outstanding },
        ],
      },
    });
    expect(
      await screen.findByText("The movement is recorded"),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // The list is read again: the movement that pays the bill is there.
    const [paying] = await movementsOfApi(`documentId=${bill.id}`);
    if (!paying) throw new Error("The API lists no movement for the bill");
    await waitFor(() => expect(openButtons()).toHaveLength(1));
    expect(within(table()).getByText(cents(paying.amount))).toBeInTheDocument();
    await user.click(openButtons()[0] as HTMLElement);

    const after = await documentOfApi(bill.id);
    const movement = await movementOfApi(paying.id);
    const paid = await paidRow(after);
    expect(paid.getByText(paymentLabel(after))).toBeInTheDocument();
    expect(
      paid.getByText(cents(movement.allocations[0]?.amount)),
    ).toBeInTheDocument();
    expect(
      within(dialog()).getByText(
        `Of the movement, still to assign: ${cents(movement.unassigned)}`,
      ),
    ).toBeInTheDocument();
    expect(after.payment.status).not.toBe(bill.payment.status);
  });

  it("pays two bills with one movement, each with its own amount", async () => {
    const [first, second] = await unpaidBills(1000);
    if (!first || !second) throw new Error("No two unpaid bills above €10");
    const cash = await account("cash");
    const { user } = await open(`?allDates=true&documentId=${first.id}`);

    const form = await recordMovement(user);
    await user.selectOptions(form.getByLabelText(/^Account/), cash.id);
    await user.selectOptions(form.getByLabelText(/^Direction/), "out");
    await user.type(form.getByLabelText(/^Amount\*?$/), "20.00");
    await retype(user, await addDocument(user, first), "5.00");
    await retype(user, await addDocument(user, second), "7.50");
    api.calls.length = 0;
    await user.click(form.getByRole("button", { name: "Record the movement" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: TRANSACTIONS,
      body: {
        accountId: cash.id,
        date: berlinDay(),
        amount: -2000,
        type: "payment",
        allocations: [
          { documentId: first.id, amount: 500 },
          { documentId: second.id, amount: 750 },
        ],
      },
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // One movement, and both bills as the API states them now.
    const paying = await movementsOfApi(`documentId=${second.id}`);
    expect(paying).toHaveLength(1);
    await waitFor(() => expect(openButtons()).toHaveLength(1));
    await user.click(openButtons()[0] as HTMLElement);
    const movement = await movementOfApi(paying[0]?.id ?? "");
    for (const bill of [first, second]) {
      const after = await documentOfApi(bill.id);
      const paid = await paidRow(after);
      expect(paid.getByText(paymentLabel(after))).toBeInTheDocument();
      expect(
        paid.getByText(
          cents(
            movement.allocations.find((entry) => entry.documentId === bill.id)
              ?.amount,
          ),
        ),
      ).toBeInTheDocument();
      expect(after.payment.status).not.toBe(bill.payment.status);
    }
    expect(
      within(dialog()).getByText(
        `Of the movement, still to assign: ${cents(movement.unassigned)}`,
      ),
    ).toBeInTheDocument();
  });

  it("records a tax payment for a tax obligation when it is opened for one", async () => {
    const calendar = await api.request<AccountingTaxCalendar>(
      "GET",
      `${BASE}/tax-calendar`,
    );
    const obligation = calendar.items.find(
      (entry): entry is AccountingTaxObligation & { outstanding: number } =>
        entry.outstanding !== null && entry.outstanding > 0,
    );
    if (!obligation) throw new Error("No tax obligation with something open");
    const bank = await account("bank");
    const typed = centsToInput(obligation.outstanding);
    let closed = 0;
    const { user } = renderPanel(
      <MovementDialog
        preset={{ type: "tax", obligationId: obligation.id }}
        onClose={() => {
          closed += 1;
        }}
      />,
      { path: "/accounting/tax-calendar" },
    );
    const form = within(await screen.findByRole("dialog"));
    expect(
      form.getByRole("heading", { name: "Record a tax payment" }),
    ).toBeInTheDocument();
    await form.findByLabelText(/^Account/);
    // The obligation is in the list already, the type is set.
    expect(form.getByLabelText(/^What it is/)).toHaveValue("tax");
    const share = form.getByLabelText(`Amount for ${obligation.title}`);
    expect(share).toHaveValue(typed);

    await user.selectOptions(form.getByLabelText(/^Account/), bank.id);
    await user.selectOptions(form.getByLabelText(/^Direction/), "out");
    await user.type(form.getByLabelText(/^Amount\*?$/), typed);
    api.calls.length = 0;
    await user.click(
      await form.findByRole("button", { name: "Record the movement" }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: TRANSACTIONS,
      body: {
        accountId: bank.id,
        date: berlinDay(),
        amount: -obligation.outstanding,
        type: "tax",
        allocations: [
          { obligationId: obligation.id, amount: obligation.outstanding },
        ],
      },
    });
    await waitFor(() => expect(closed).toBe(1));
    const paying = await movementsOfApi(`obligationId=${obligation.id}`);
    expect(paying.map((entry) => entry.type)).toContain("tax");
  });

  it("shows the message of the API when the allocations come to more than the movement, and closes nothing", async () => {
    const [bill] = await unpaidBills(100);
    if (!bill) throw new Error("No unpaid bill above one euro");
    const bank = await account("bank");
    const { user, unhandled } = await open("?allDates=true");
    const form = await recordMovement(user);
    await user.selectOptions(form.getByLabelText(/^Account/), bank.id);
    await user.selectOptions(form.getByLabelText(/^Direction/), "out");
    // One euro goes out; the whole bill is to be paid with it.
    await user.type(form.getByLabelText(/^Amount\*?$/), "1.00");
    const share = await addDocument(user, bill);
    api.calls.length = 0;
    await user.click(form.getByRole("button", { name: "Record the movement" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const sent = writes()[0];
    expect(sent?.body).toMatchObject({
      amount: -100,
      allocations: [{ documentId: bill.id, amount: bill.payment.outstanding }],
    });
    const answer = await refusal("POST", TRANSACTIONS, sent?.body);
    expect(answer.code).toBe("ACCOUNTING_ALLOCATION_INVALID");
    const alert = await form.findByRole("alert");
    expect(alert).toHaveTextContent(answer.message);

    // Nothing is closed and nothing is lost: the form stays as it was typed.
    expect(
      form.getByRole("heading", { name: "Record a movement" }),
    ).toBeInTheDocument();
    expect(form.getByLabelText(/^Amount\*?$/)).toHaveValue("1.00");
    expect(share).toHaveValue(centsToInput(bill.payment.outstanding));
    expect(await movementsOfApi(`documentId=${bill.id}`)).toEqual([]);
    expect((await documentOfApi(bill.id)).payment).toEqual(bill.payment);
    expect(unhandled).toEqual([]);
  });

  it("records a transfer between two accounts as one call, and shows both halves and the balances of the API", async () => {
    const bank = await account("bank");
    const cash = await account("cash");
    const purpose = "Cash for the market stall";
    const { user } = await open(
      `?allDates=true&q=${encodeURIComponent(purpose)}`,
    );
    expect(screen.getByText("No movement here")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Record a movement" }));
    await user.click(
      within(dialog()).getByRole("button", {
        name: "A transfer between accounts",
      }),
    );
    const form = within(dialog());
    await user.selectOptions(
      await form.findByLabelText(/^From account/),
      bank.id,
    );
    await user.selectOptions(form.getByLabelText(/^To account/), cash.id);
    await user.type(form.getByLabelText(/^Amount/), "150.00");
    await user.type(form.getByLabelText(/^Purpose/), purpose);
    api.calls.length = 0;
    await user.click(form.getByRole("button", { name: "Record the transfer" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: `${TRANSACTIONS}/transfer`,
      body: {
        fromAccountId: bank.id,
        toAccountId: cash.id,
        amount: 15000,
        date: berlinDay(),
        reference: purpose,
      },
    });
    expect(
      await screen.findByText("The transfer is recorded"),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Two movements, one out and one in, as the API lists them.
    const halves = await movementsOfApi(
      `search=${encodeURIComponent(purpose)}`,
    );
    expect(halves.map((entry) => entry.account.id).sort()).toEqual(
      [bank.id, cash.id].sort(),
    );
    await waitFor(() => expect(openButtons()).toHaveLength(halves.length));
    for (const half of halves) {
      const row = within(table())
        .getByText(cents(half.amount))
        .closest("tr") as HTMLElement;
      expect(row).toHaveTextContent(half.account.name ?? "");
      expect(row).toHaveTextContent(typeLabel(half.type));
    }
    // The balances are the ones the API states after the transfer.
    const balances = within(
      screen.getByRole("table", { name: "The accounts with their balances" }),
    );
    for (const after of await accountsOfApi()) {
      if (after.id !== bank.id && after.id !== cash.id) continue;
      await waitFor(() =>
        expect(
          balances
            .getByRole("button", {
              name: `Show the movements of ${after.name}`,
            })
            .closest("tr"),
        ).toHaveTextContent(cents(after.balance)),
      );
    }
  });
});

describe("what a movement pays", () => {
  it("takes a suggestion of the API into the list and saves it as the allocations of the movement", async () => {
    const { movement, suggestion } = await movementWithSuggestion();
    const { user, openIt } = await openListOf(movement);
    await openIt();
    const view = within(dialog());

    await user.click(
      await view.findByRole("button", {
        name: `Use ${suggestion.document.reference}`,
      }),
    );
    // The suggestion is in the list with the amount the API suggests; nothing is sent yet.
    expect(
      view.getByLabelText(`Amount for ${documentTitle(suggestion.document)}`),
    ).toHaveValue(centsToInput(suggestion.amount));
    expect(writes()).toEqual([]);
    await user.click(view.getByRole("button", { name: "Save what it pays" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: `${TRANSACTIONS}/${movement.id}/allocations`,
      body: {
        allocations: [
          { documentId: suggestion.document.id, amount: suggestion.amount },
        ],
      },
    });
    expect(
      await screen.findByText("What the movement pays is saved"),
    ).toBeInTheDocument();

    // The movement and the document as the API states them now.
    const after = await movementOfApi(movement.id);
    const paidDocument = await documentOfApi(suggestion.document.id);
    const paid = await paidRow(paidDocument);
    expect(paid.getByText(paymentLabel(paidDocument))).toBeInTheDocument();
    expect(
      paid.getByText(cents(after.allocations[0]?.amount)),
    ).toBeInTheDocument();
    expect(
      view.getByText(
        `Of the movement, still to assign: ${cents(after.unassigned)}`,
      ),
    ).toBeInTheDocument();
    expect(
      view.getByText(after.reconciled ? "Assigned" : "To assign"),
    ).toBeInTheDocument();
    expect(after.allocations).toHaveLength(1);
  });

  it("says that the month is closed when a movement of a closed month is changed, and changes nothing", async () => {
    const closed = api.mock.db().accounting.closedMonths;
    const old = (await movementsOfApi("type=unassigned&limit=100")).find(
      (entry) => closed.includes(entry.date.slice(0, 7)),
    );
    if (!old) throw new Error("No movement to assign in a closed month");
    const { user, unhandled, openIt } = await openListOf(old);
    await openIt();
    const view = within(dialog());

    await user.click(view.getByRole("button", { name: "Change the details" }));
    await user.selectOptions(view.getByLabelText(/^What it is/), "other");
    await user.click(view.getByRole("button", { name: "Save the movement" }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "PATCH",
      path: `${TRANSACTIONS}/${old.id}`,
      body: { type: "other" },
    });
    const alert = await view.findByRole("alert");
    expect(alert).toHaveTextContent("The month is closed");
    // The month is the one the API names in its refusal.
    expect(alert).toHaveTextContent(
      `${old.date.slice(0, 7)} is closed and takes no change.`,
    );
    // The form stays open with what was chosen; the movement is as it was.
    expect(view.getByLabelText(/^What it is/)).toHaveValue("other");
    expect(screen.queryByText("The movement is saved")).toBeNull();
    expect((await movementOfApi(old.id)).type).toBe(old.type);
    expect(unhandled).toEqual([]);
  });
});

describe("the statement of the bank", () => {
  it("imports a CSV for an account, shows the result of the API, and filters the list to that import", async () => {
    const sent = installStatementUpload();
    const answerOf = catchAnswers();
    const bank = await account("bank");
    const [closedMonth] = api.mock.db().accounting.closedMonths;
    if (!closedMonth) throw new Error("No month is closed");
    const today = berlinDay();
    const lines = [
      { day: today, cells: "-12,34;Hofladen Test;Kisten für den Markt" },
      { day: today, cells: "45,00;Marktkunde;Barverkauf am Stand" },
      { day: `${closedMonth}-15`, cells: "-9,99;Alt GmbH;Eine alte Buchung" },
    ];
    const csv = [
      "Buchungstag;Betrag;Name;Verwendungszweck",
      ...lines.map((line) => `${line.day};${line.cells}`),
    ].join("\r\n");

    const { user } = await open();
    await user.click(
      screen.getByRole("button", { name: "Import a statement" }),
    );
    const form = within(dialog());
    await user.selectOptions(
      form.getByLabelText(/^Account of the statement/),
      bank.id,
    );
    await user.upload(
      form.getByLabelText("Choose the statement to import"),
      new File([csv], "statement.csv", { type: "text/csv" }),
    );
    api.calls.length = 0;
    await user.click(
      form.getByRole("button", { name: "Import the statement" }),
    );

    expect(await form.findByText("The statement is read")).toBeInTheDocument();
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${TRANSACTIONS}/import`,
    ]);
    expect(sent).toEqual([{ file: "statement.csv", accountId: bank.id }]);

    // Every figure of the result is the one the API answered.
    const result = answerOf<AccountingImportResult>(`${TRANSACTIONS}/import`);
    expect(result.lines).toBe(lines.length);
    expect(result.inClosedMonths).toBe(
      lines.filter((line) => line.day.startsWith(closedMonth)).length,
    );
    const fact = (label: string) => form.getByText(label).nextElementSibling;
    expect(fact("Lines in the file")).toHaveTextContent(count(result.lines));
    expect(fact("Imported as movements")).toHaveTextContent(
      count(result.imported),
    );
    expect(fact("Imported before, left out")).toHaveTextContent(
      count(result.duplicates),
    );
    expect(fact("Dated in a closed month, not imported")).toHaveTextContent(
      count(result.inClosedMonths),
    );
    expect(fact("Assigned to their document at once")).toHaveTextContent(
      count(result.matched),
    );

    await user.click(
      form.getByRole("button", { name: "Show the movements of this import" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const address = new URL(testNavigation.location, "http://panel.test");
    expect(address.pathname).toBe(PAGE);
    expect(address.searchParams.get("importId")).toBe(result.importId);
    expect(address.searchParams.get("allDates")).toBe("true");
    // The list holds the movements of this import, as the API lists them.
    const imported = await movementsOfApi(`importId=${result.importId}`);
    await waitFor(() => expect(openButtons()).toHaveLength(imported.length));
    for (const entry of imported) {
      expect(
        within(table()).getByText(entry.counterparty ?? ""),
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole("button", {
        name: "Remove the filter Import: one bank statement",
      }),
    ).toBeInTheDocument();
  });

  it("asks before matching automatically and shows how many movements the API assigned", async () => {
    const answerOf = catchAnswers();
    const { user } = await open();
    await user.click(
      screen.getByRole("button", { name: "Match automatically" }),
    );
    const question = within(await screen.findByRole("alertdialog"));
    expect(question.getByText("Match automatically?")).toBeInTheDocument();
    expect(writes()).toEqual([]);
    await user.click(
      question.getByRole("button", { name: "Match automatically" }),
    );

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: `${TRANSACTIONS}/auto-match`,
      body: undefined,
    });
    const notice = (await screen.findByText("Matched automatically"))
      .parentElement as HTMLElement;
    const result = answerOf<AccountingAutoMatchResult>(
      `${TRANSACTIONS}/auto-match`,
    );
    expect(result.matched).toBeGreaterThan(0);
    expect(notice).toHaveTextContent(
      `Movements assigned to their document: ${count(result.matched)}.`,
    );
    // What is still to assign is read again from the API.
    const summary = await api.request<AccountingTransactionSummary>(
      "GET",
      `${TRANSACTIONS}/summary?range=month`,
    );
    await waitFor(() =>
      expect(
        screen.getByText("Still to assign").parentElement,
      ).toHaveTextContent(cents(summary.unreconciled.amount)),
    );
  });
});

describe("a tax adviser without grants", () => {
  it("reads the screen and a movement without a button that changes anything, and can ask the owner", async () => {
    await api.signIn("adviser");
    const { movement, suggestion } = await movementWithSuggestion();
    const { user, unhandled, openIt } = await openListOf(movement, ADVISER);

    // In the head: the request in place of the two actions, nothing for the quiet one.
    for (const name of [
      "Record a movement",
      "Import a statement",
      "Match automatically",
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(
      screen.getByRole("button", { name: "Request permission: Payments" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Request permission: Reconcile" }),
    ).toBeInTheDocument();

    // A movement can be read, with its suggestions, and nothing more.
    await openIt();
    const view = within(dialog());
    expect(
      await view.findByRole("link", {
        name: documentTitle(suggestion.document),
      }),
    ).toBeInTheDocument();
    for (const name of [
      /^Use /,
      "Change what it pays",
      "Change the details",
      "Delete",
      /Request permission/,
    ]) {
      expect(view.queryByRole("button", { name })).toBeNull();
    }
    expect(document.querySelectorAll("[data-permission]")).toHaveLength(0);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writes()).toEqual([]);

    // Asking the owner for what recording a movement needs.
    await user.click(
      screen.getByRole("button", { name: "Request permission: Payments" }),
    );
    const request = within(await screen.findByRole("dialog"));
    expect(request.getByRole("checkbox", { name: /^Payments/ })).toBeChecked();
    expect(
      request.getByRole("checkbox", { name: /^Reconcile/ }),
    ).not.toBeChecked();
    await user.click(request.getByRole("button", { name: "Ask the owner" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      method: "POST",
      path: `${BASE}/access/requests`,
      body: { permissions: ["accounting.payments"] },
    });
    expect(await screen.findByText("The owner was asked")).toBeInTheDocument();
    expect(unhandled).toEqual([]);
  });
});
