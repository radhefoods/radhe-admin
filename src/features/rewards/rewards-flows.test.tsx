// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { CustomerView } from "@/features/customers/customer-view";
import { OrderView } from "@/features/orders/order-view";
import { DataTable } from "@/components/data/data-table";
import type {
  RewardCoins,
  RewardTransaction,
  RewardsSettingsInput,
} from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { creditColumns } from "./account-detail";
import { RewardAccountView } from "./reward-account-view";
import { RewardsView } from "./rewards-view";
import { coinsText } from "./rules";
import { TransactionCard } from "./transaction-columns";

let api: TestApi;
const db = () => api.mock.db();
const writes = () => api.calls.filter((call) => call.method !== "GET");
const paths = () => api.calls.map((call) => call.path);

function customerName(customerId: string): string {
  const customer = db().customers.find((entry) => entry.id === customerId);
  if (!customer) throw new Error("The account has no customer");
  return `${customer.firstName} ${customer.lastName}`;
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
});

describe("the overview", () => {
  it("shows the accounts and the coins outstanding", async () => {
    renderPanel(<RewardsView />, { path: "/rewards" });
    const accounts = db().rewardAccounts;
    const outstanding = accounts.reduce(
      (sum, account) => sum + account.available,
      0,
    );
    const tile = await screen.findByText("Coins outstanding");
    expect(tile.parentElement).toHaveTextContent(
      outstanding.toLocaleString("en"),
    );
    expect(
      screen.getByText("Accounts", { selector: "p" }).parentElement,
    ).toHaveTextContent(String(accounts.length));
    expect(paths()).toContain("/v1/admin/rewards/summary");
  });

  it("shows the coins that are credited and not redeemable yet", async () => {
    renderPanel(<RewardsView />, { path: "/rewards" });
    const tile = await screen.findByText("Pending coins");
    const pending = db().rewardAccounts.reduce(
      (sum, account) => sum + account.pending,
      0,
    );
    expect(pending).toBeGreaterThan(0);
    expect(tile.parentElement).toHaveTextContent(pending.toLocaleString("en"));
  });
});

describe("the rules", () => {
  it("saves the whole document after one change", async () => {
    const { user } = renderPanel(<RewardsView />, {
      path: "/rewards?tab=settings",
    });
    const field = await screen.findByLabelText("Coins for signing up");
    expect(field).toHaveValue("100");
    await user.clear(field);
    await user.type(field, "150");
    await user.click(screen.getByRole("button", { name: "Save the rules" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const [call] = writes();
    expect(call!.method).toBe("PUT");
    expect(call!.path).toBe("/v1/admin/rewards/settings");
    const body = call!.body as RewardsSettingsInput;
    expect(body.enabled).toBe(true);
    expect(body.earning.welcome).toEqual({ enabled: true, coins: 150 });
    // The reward goes as a percentage; the two fields the API does not
    // read any more are not sent.
    expect(body.earning.order).toEqual({ enabled: true, percent: 100 });
    expect(body.redemption).not.toHaveProperty("percentPerCoin");
    expect(body.redemption.maxDiscount).toBe(500);
    expect(body.redemption.minCoins).toBeNull();
    expect(body.earning.campaign.startsAt).toBeNull();
    expect(body.expiry).toEqual({ enabled: true, validityDays: 365 });
    expect(db().rewardsSettings.earning.welcome.coins).toBe(150);
    expect(
      await screen.findByText("Rules of the program saved"),
    ).toBeInTheDocument();
  });

  it("sets the reward as a percentage of the payment, with a live example", async () => {
    const { user } = renderPanel(<RewardsView />, {
      path: "/rewards?tab=settings",
    });
    expect(
      await screen.findByRole("switch", { name: "Paid orders earn coins" }),
    ).toBeChecked();
    const field = screen.getByLabelText("Reward percentage");
    expect(field).toHaveValue("100");
    expect(
      screen.getByText(/100 %: a payment of €100\.00 earns 100 coins/),
    ).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, "50");
    expect(
      screen.getByText(/50 %: a payment of €100\.00 earns 50 coins/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Coins per euro")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save the rules" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const body = writes()[0]!.body as RewardsSettingsInput;
    expect(body.earning.order).toEqual({ enabled: true, percent: 50 });
    // The API keeps the reward as coins per euro and answers both.
    expect(db().rewardsSettings.earning.order).toEqual({
      enabled: true,
      coinsPerEuro: 0.5,
      percent: 50,
    });
    await waitFor(() =>
      expect(screen.getByLabelText("Reward percentage")).toHaveValue("50"),
    );
  });

  it("says what a coin is worth in place of the percent per coin", async () => {
    renderPanel(<RewardsView />, { path: "/rewards?tab=settings" });
    await screen.findByLabelText("Coins for signing up");
    expect(screen.getByText("100 coins = €1.00")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Coins of an order can be redeemed 15 days after the payment.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Percent per coin")).not.toBeInTheDocument();
  });

  it("sets the validity of coins in days and keeps what it does not send", async () => {
    const { user } = renderPanel(<RewardsView />, {
      path: "/rewards?tab=settings",
    });
    expect(
      await screen.findByRole("switch", { name: "Coins expire" }),
    ).toBeChecked();
    const field = screen.getByLabelText("Validity period (days)");
    expect(field).toHaveValue("365");
    expect(
      screen.getByText(/A change applies to future orders only\./),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Months without a movement"),
    ).not.toBeInTheDocument();

    await user.clear(field);
    await user.type(field, "4000");
    await user.click(screen.getByRole("button", { name: "Save the rules" }));
    expect(await screen.findByText("Between 1 and 3,650.")).toBeInTheDocument();
    expect(writes()).toHaveLength(0);

    await user.clear(field);
    await user.type(field, "180");
    await user.click(screen.getByRole("button", { name: "Save the rules" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const body = writes()[0]!.body as RewardsSettingsInput;
    expect(body.expiry).toEqual({ enabled: true, validityDays: 180 });
    expect(db().rewardsSettings.expiry).toEqual({
      enabled: true,
      inactivityMonths: 12,
      validityDays: 180,
    });
    expect(db().rewardsSettings.redemption.percentPerCoin).toBe(0.01);
  });

  it("refuses a campaign that ends before it starts, on the end field", async () => {
    const { user } = renderPanel(<RewardsView />, {
      path: "/rewards?tab=settings",
    });
    await user.click(await screen.findByRole("switch", { name: "Campaign" }));
    fireEvent.change(screen.getByLabelText(/^Starts/), {
      target: { value: "2026-12-24T10:00" },
    });
    fireEvent.change(screen.getByLabelText(/^Ends/), {
      target: { value: "2026-12-20T10:00" },
    });
    await user.click(screen.getByRole("button", { name: "Save the rules" }));
    expect(
      await screen.findByText("The campaign must end after it starts."),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it("locks the rules for a reader", async () => {
    renderPanel(<RewardsView />, {
      path: "/rewards?tab=settings",
      permissions: ["rewards.read"],
    });
    expect(await screen.findByLabelText("Coins for signing up")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Save the rules" }),
    ).toBeDisabled();
  });
});

describe("the accounts", () => {
  it("lists who has coins and filters by balance", async () => {
    const { user } = renderPanel(<RewardsView />, {
      path: "/rewards?tab=accounts",
    });
    const table = await screen.findByRole("table", {
      name: "Coin accounts, newest first",
    });
    // The first page of the list: newest first, as the API sorts it.
    const account = [...db().rewardAccounts]
      .sort((a, b) =>
        a.createdAt === b.createdAt
          ? a.id < b.id
            ? 1
            : -1
          : a.createdAt < b.createdAt
            ? 1
            : -1,
      )
      .slice(0, 50)
      .find((entry) => entry.available > 0);
    if (!account) throw new Error("No account with coins in the demo data");
    const row = (
      await within(table).findByRole("link", {
        name: customerName(account.customerId),
      })
    ).closest("tr")!;
    expect(row).toHaveTextContent(account.available.toLocaleString("en"));

    await user.click(screen.getByRole("button", { name: /^Balance/ }));
    await user.click(
      await screen.findByRole("menuitem", { name: "With coins" }),
    );
    await waitFor(() =>
      expect(paths()).toContain(
        "/v1/admin/rewards/accounts?withBalance=true&limit=50",
      ),
    );
    expect(testNavigation.location).toBe(
      "/rewards?tab=accounts&withBalance=true",
    );
  });

  it("has a column for the pending coins", async () => {
    renderPanel(<RewardsView />, { path: "/rewards?tab=accounts" });
    const table = await screen.findByRole("table", {
      name: "Coin accounts, newest first",
    });
    // An account of the first page: newest first, as the API sorts it.
    const account = [...db().rewardAccounts]
      .sort((a, b) =>
        a.createdAt === b.createdAt
          ? a.id < b.id
            ? 1
            : -1
          : a.createdAt < b.createdAt
            ? 1
            : -1,
      )
      .slice(0, 50)
      .find((entry) => entry.pending > 0);
    if (!account) throw new Error("No account with pending coins");
    const column = within(table)
      .getAllByRole("columnheader")
      .findIndex((header) => header.textContent === "Pending");
    expect(column).toBeGreaterThan(-1);
    const row = (
      await within(table).findByRole("link", {
        name: customerName(account.customerId),
      })
    ).closest("tr")!;
    expect(within(row).getAllByRole("cell")[column]).toHaveTextContent(
      account.pending.toLocaleString("en"),
    );
  });

  it("shows the available and the pending coins of an account with their values", async () => {
    const found = db().rewardAccounts.find(
      (entry) => entry.pending > 0 && entry.available > 0,
    );
    if (!found) throw new Error("No account with pending and available coins");
    const name = customerName(found.customerId);
    renderPanel(<RewardAccountView />, {
      path: `/rewards/accounts/${found.customerId}`,
      params: { customerId: found.customerId },
    });
    await screen.findByRole("heading", { level: 1, name: `Coins of ${name}` });
    const pending = (await screen.findByText("Pending")).parentElement;
    // The account as the API answered it: opening it brings it up to date.
    const account = db().rewardAccounts.find(
      (entry) => entry.customerId === found.customerId,
    )!;
    expect(pending).toHaveTextContent(account.pending.toLocaleString("en"));
    expect(pending).toHaveTextContent(formatMoney(account.pendingAmount));
    expect(pending).toHaveTextContent("next redeemable");
    const available = screen.getByText("Available").parentElement;
    expect(available).toHaveTextContent(account.available.toLocaleString("en"));
    expect(available).toHaveTextContent(
      `${formatMoney(account.availableAmount)}, spendable at checkout`,
    );

    // The next expiry in place of the sentence about an idle balance.
    expect(account.expiringCoins).toBeGreaterThan(0);
    expect(
      screen.getByText(
        new RegExp(
          `${coinsText(account.expiringCoins)} ${account.expiringCoins === 1 ? "expires" : "expire"} on`,
        ),
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Without a movement/)).not.toBeInTheDocument();
  });

  it("lists the coins of an account by credit, the pending ones first", async () => {
    const found = db().rewardAccounts.find(
      (entry) => entry.pending > 0 && entry.available > 0,
    );
    if (!found) throw new Error("No account with pending and available coins");
    const name = customerName(found.customerId);
    renderPanel(<RewardAccountView />, {
      path: `/rewards/accounts/${found.customerId}`,
      params: { customerId: found.customerId },
    });
    const table = await screen.findByRole("table", {
      name: `Coins of ${name} by credit`,
    });
    expect(
      screen.getByRole("heading", { name: "Coins by credit" }),
    ).toBeInTheDocument();
    const account = db().rewardAccounts.find(
      (entry) => entry.customerId === found.customerId,
    )!;
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(account.coins.length);

    const first = account.coins[0]!;
    expect(first.state).toBe("pending");
    expect(rows[0]).toHaveTextContent(`Order paid · ${first.orderNumber}`);
    expect(rows[0]).toHaveTextContent(first.coins.toLocaleString("en"));
    expect(rows[0]).toHaveTextContent(formatMoney(first.amount));
    expect(rows[0]).not.toHaveTextContent("Now");

    const last = account.coins.length - 1;
    expect(account.coins[last]!.state).toBe("available");
    expect(rows[last]).toHaveTextContent("Now");
  });

  it("shows coins from before 2026-12-30 as one credit without dates", async () => {
    const coins: RewardCoins[] = [
      { coins: 240, amount: 240, state: "available" },
      {
        id: "6772a1b2c3d4e5f601020304",
        type: "welcome",
        orderNumber: null,
        coins: 100,
        amount: 100,
        creditedAt: "2026-12-30T09:00:00.000Z",
        availableAt: null,
        expiresAt: null,
        state: "available",
      },
    ];
    renderPanel(
      <DataTable
        caption="Coins by credit"
        columns={creditColumns}
        data={coins}
        getRowId={(entry) => entry.id ?? "earlier"}
        empty={null}
      />,
    );
    const rows = within(
      await screen.findByRole("table", { name: "Coins by credit" }),
    )
      .getAllByRole("row")
      .slice(1);
    expect(rows[0]).toHaveTextContent("Earlier coins");
    expect(rows[0]).toHaveTextContent("Credited before 30 December 2026");
    expect(rows[0]).toHaveTextContent("240");
    expect(rows[0]).toHaveTextContent("€2.40");
    expect(rows[0]).toHaveTextContent("Now");
    expect(rows[0]).toHaveTextContent("No expiry");
    expect(rows[1]).toHaveTextContent("Welcome");
    expect(rows[1]).toHaveTextContent("No expiry");
  });

  it("adjusts the coins by hand with a reason and a note", async () => {
    const account = db().rewardAccounts.find((entry) => entry.available >= 50);
    if (!account) throw new Error("No account with 50 coins in the demo data");
    const before = account.balance;
    const name = customerName(account.customerId);
    const { user } = renderPanel(<RewardAccountView />, {
      path: `/rewards/accounts/${account.customerId}`,
      params: { customerId: account.customerId },
    });
    await screen.findByRole("heading", { level: 1, name: `Coins of ${name}` });
    await user.click(screen.getByRole("button", { name: "Adjust coins" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("radio", { name: /Take coins away/ }),
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: /^Coins/ }),
      "20",
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: /^Reason/ }),
      "misuse",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: /^Note/ }),
      "Two accounts for one person.",
    );
    expect(dialog).toHaveTextContent(
      `${(before - 20).toLocaleString("en")} coins`,
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Take 20 coins away" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "POST",
          path: `/v1/admin/rewards/accounts/${account.customerId}/adjust`,
          body: {
            coins: -20,
            reason: "misuse",
            note: "Two accounts for one person.",
          },
        },
      ]),
    );
    const stored = db().rewardAccounts.find(
      (entry) => entry.customerId === account.customerId,
    );
    expect(stored?.balance).toBe(before - 20);
    await waitFor(() =>
      expect(screen.getAllByText("Adjusted by hand").length).toBeGreaterThan(0),
    );
    expect(screen.getAllByText("−20").length).toBeGreaterThan(0);
  });

  it("keeps the adjustment away from a reader", async () => {
    const account = db().rewardAccounts[0];
    if (!account) throw new Error("No account in the demo data");
    renderPanel(<RewardAccountView />, {
      path: `/rewards/accounts/${account.customerId}`,
      params: { customerId: account.customerId },
      permissions: ["rewards.read", "customers.read"],
    });
    await screen.findByRole("heading", { level: 1, name: /^Coins of / });
    expect(screen.getByRole("button", { name: "Adjust coins" })).toBeDisabled();
  });
});

describe("the ledger", () => {
  it("filters by type with the API's parameter and counts the rows", async () => {
    const { user } = renderPanel(<RewardsView />, {
      path: "/rewards?tab=ledger",
    });
    await screen.findByRole("table", { name: "Coin ledger, newest first" });
    await user.click(screen.getByRole("button", { name: /^Type/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Redeemed" }));
    await waitFor(() =>
      expect(paths()).toContain(
        "/v1/admin/rewards/transactions?type=redeem&limit=50",
      ),
    );
    const redeemed = db().rewardTransactions.filter(
      (row) => row.type === "redeem",
    );
    expect(redeemed.length).toBeGreaterThan(0);
    expect(
      await screen.findByText(
        `${redeemed.length} ${redeemed.length === 1 ? "movement" : "movements"}, that is all`,
      ),
    ).toBeInTheDocument();
    expect(testNavigation.location).toBe("/rewards?tab=ledger&type=redeem");
  });

  it("finds the movements of an order by its number", async () => {
    const row = db().rewardTransactions.find((entry) => entry.orderNumber);
    if (!row?.orderNumber) throw new Error("No movement of an order");
    renderPanel(<RewardsView />, {
      path: `/rewards?tab=ledger&orderNumber=${row.orderNumber.slice(3)}`,
    });
    await waitFor(() =>
      expect(paths()).toContain(
        `/v1/admin/rewards/transactions?orderNumber=${row.orderNumber}&limit=50`,
      ),
    );
    const table = await screen.findByRole("table", {
      name: "Coin ledger, newest first",
    });
    expect(
      (await within(table).findAllByRole("link", { name: row.orderNumber }))
        .length,
    ).toBeGreaterThan(0);
  });

  it("names a paid order and shows what is left of its coins, with their dates", async () => {
    const credit = db().rewardTransactions.find(
      (entry) =>
        entry.type === "order" &&
        entry.pending &&
        entry.expiresAt !== null &&
        entry.orderNumber,
    );
    if (!credit?.orderNumber) throw new Error("No pending coins of an order");
    renderPanel(<RewardsView />, {
      path: `/rewards?tab=ledger&orderNumber=${credit.orderNumber.slice(3)}`,
    });
    const table = await screen.findByRole("table", {
      name: "Coin ledger, newest first",
    });
    expect(
      within(table).getByRole("columnheader", { name: "Coins left" }),
    ).toBeInTheDocument();
    const row = (await within(table).findByText("Order paid")).closest("tr")!;
    expect(row).toHaveTextContent(`+${credit.coins.toLocaleString("en")}`);
    expect(row).toHaveTextContent(/Pending until .+ · Expires /);
    const left = within(row)
      .getAllByRole("cell")
      .find((cell) => cell.textContent.includes("Pending until"));
    expect(left).toHaveTextContent(
      new RegExp(`^${(credit.remaining ?? 0).toLocaleString("en")}Pending`),
    );
    expect(screen.queryByText("Order delivered")).not.toBeInTheDocument();
  });

  it("says nothing about coins left on a row that gave none", async () => {
    const base = db().rewardTransactions.find(
      (entry) => entry.type === "welcome",
    );
    if (!base) throw new Error("No welcome coins in the demo data");
    const rows: RewardTransaction[] = [
      // Coins that left the account.
      { ...base, id: "a", type: "redeem", coins: -40, state: "spent" },
      // A credit from before 2026-12-30: no dates, nothing left to say.
      { ...base, id: "b", remaining: null, expiresAt: null, pending: false },
    ];
    for (const row of rows) {
      const { unmount } = renderPanel(<TransactionCard row={row} />);
      expect(screen.queryByText(/left/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Expires/)).not.toBeInTheDocument();
      unmount();
    }
    renderPanel(<TransactionCard row={{ ...base, remaining: 60 }} />);
    expect(screen.getByText(/60 left/)).toBeInTheDocument();
    expect(screen.getByText(/Expires/)).toBeInTheDocument();
  });
});

describe("the customer page", () => {
  it("has a Coins tab with the account and its history", async () => {
    const account = db().rewardAccounts.find((entry) => entry.available > 0);
    if (!account) throw new Error("No account with coins in the demo data");
    const name = customerName(account.customerId);
    const { user } = renderPanel(<CustomerView />, {
      path: `/customers/${account.customerId}`,
      params: { id: account.customerId },
    });
    await screen.findByRole("heading", { level: 1, name });
    await user.click(screen.getByRole("tab", { name: "Coins" }));
    await waitFor(() =>
      expect(paths()).toContain(
        `/v1/admin/rewards/accounts/${account.customerId}`,
      ),
    );
    expect(
      (await screen.findByText("Available")).parentElement,
    ).toHaveTextContent(account.available.toLocaleString("en"));
    expect(
      screen.getByRole("table", { name: `Coin movements of ${name}` }),
    ).toBeInTheDocument();
    expect(testNavigation.location).toBe(
      `/customers/${account.customerId}?tab=coins`,
    );
  });

  it("hides the Coins tab from an admin who may not read coins", async () => {
    const account = db().rewardAccounts[0];
    if (!account) throw new Error("No account in the demo data");
    renderPanel(<CustomerView />, {
      path: `/customers/${account.customerId}`,
      params: { id: account.customerId },
      permissions: ["customers.read", "orders.read"],
    });
    await screen.findByRole("heading", {
      level: 1,
      name: customerName(account.customerId),
    });
    expect(screen.getByRole("tab", { name: "Referrals" })).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "Coins" }),
    ).not.toBeInTheDocument();
  });
});

describe("the order page", () => {
  it("shows the coins redeemed with their state, per line and in the totals", async () => {
    const order = db().orders.find(
      (entry) =>
        entry.rewards?.state === "used" &&
        entry.finalTotals.total === entry.totals.total,
    );
    if (!order?.rewards) throw new Error("No paid order with coins");
    renderPanel(<OrderView />, { params: { id: order.id } });
    await screen.findByRole("heading", {
      level: 1,
      name: new RegExp(order.orderNumber),
    });
    const block = screen.getByRole("region", { name: "Coins redeemed" });
    expect(block).toHaveTextContent(String(order.rewards.coins));
    expect(block).toHaveTextContent(formatMoney(-order.rewards.amount));
    // What a coin was worth: fixed since 2026-12-30.
    expect(order.rewards.centsPerCoin).toBe(1);
    expect(block).toHaveTextContent(
      `(${formatMoney(-order.rewards.amount)}) · 100 coins = €1.00`,
    );
    expect(block).not.toHaveTextContent("per coin");
    expect(within(block).getByText("Spent")).toBeInTheDocument();

    const bill = screen.getByLabelText("Total");
    expect(bill).toHaveTextContent("Coins redeemed");
    expect(bill).toHaveTextContent(formatMoney(-order.totals.rewards));

    const line = order.items.find((item) => (item.rewardAmount ?? 0) > 0);
    if (!line?.rewardAmount) throw new Error("No line with a coin share");
    const items = within(
      screen.getByRole("table", { name: `Items of ${order.orderNumber}` }),
    );
    expect(items.getByText(line.sku).closest("tr")).toHaveTextContent(
      `${formatMoney(-line.rewardAmount)} coins`,
    );
  });

  it("shows the percentage per coin on an order from before 2026-12-30, and nothing without either", async () => {
    const order = db().orders.find((entry) => entry.rewards?.state === "used");
    if (!order?.rewards) throw new Error("No paid order with coins");
    order.rewards = {
      ...order.rewards,
      centsPerCoin: null,
      percentPerCoin: 0.01,
    };
    const older = renderPanel(<OrderView />, { params: { id: order.id } });
    await screen.findByRole("heading", {
      level: 1,
      name: new RegExp(order.orderNumber),
    });
    const block = screen.getByRole("region", { name: "Coins redeemed" });
    expect(block).toHaveTextContent(
      `(${formatMoney(-order.rewards.amount)}) · 0.01 % per coin`,
    );
    expect(block).not.toHaveTextContent("100 coins =");
    older.unmount();

    order.rewards = { ...order.rewards, percentPerCoin: null };
    renderPanel(<OrderView />, { params: { id: order.id } });
    await screen.findByRole("heading", {
      level: 1,
      name: new RegExp(order.orderNumber),
    });
    const bare = screen.getByRole("region", { name: "Coins redeemed" });
    expect(bare).toHaveTextContent(
      `(${formatMoney(-order.rewards.amount)})Spent`,
    );
    expect(bare).not.toHaveTextContent("per coin");
    expect(bare).not.toHaveTextContent("100 coins =");
  });

  it("says nothing about coins on an order without any", async () => {
    const order = db().orders.find(
      (entry) =>
        !entry.rewards &&
        entry.status === "delivered" &&
        entry.finalTotals.total === entry.totals.total,
    );
    if (!order) throw new Error("No delivered order without coins");
    renderPanel(<OrderView />, { params: { id: order.id } });
    await screen.findByRole("heading", {
      level: 1,
      name: new RegExp(order.orderNumber),
    });
    expect(
      screen.queryByRole("region", { name: "Coins redeemed" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Total")).not.toHaveTextContent(
      "Coins redeemed",
    );
  });
});
