// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { OrderView } from "@/features/orders/order-view";
import type { TrustpilotSettings } from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel, testNavigation } from "@/test/render";
import { TrustpilotView } from "./trustpilot-view";

// Customers → Trustpilot (36), against the mock API, in the two states the
// page must work in: before the account is on the server (everything off,
// nothing to switch on, the settings can be prepared) and with it (tested,
// switched on, invitations and figures). The mock stands in for Trustpilot:
// nothing leaves the test.

const PAGE = "/trustpilot";
const INVITATIONS = "Invitations to review on Trustpilot, newest first";

let api: TestApi;
const db = () => api.mock.db();
const writes = () => api.calls.filter((call) => call.method !== "GET");
const paths = () => api.calls.map((call) => call.path);

function invitation(status: string) {
  const found = db().trustpilotInvitations.find(
    (entry) => entry.status === status,
  );
  if (!found) throw new Error(`No ${status} invitation in the demo data`);
  return found;
}

describe("before the account is on the server", () => {
  beforeEach(async () => {
    api = installTestApi();
    await api.signIn();
  });

  it("shows what is set and what is missing, and never asks for a value", async () => {
    renderPanel(<TrustpilotView />, { path: PAGE });
    expect(
      await screen.findByText(
        "The Trustpilot account is not on the server yet",
      ),
    ).toBeInTheDocument();
    await screen.findByText("API key");
    expect(screen.getByText("API secret")).toBeInTheDocument();
    expect(screen.getByText("Business unit")).toBeInTheDocument();
    expect(screen.getByText("Business user")).toBeInTheDocument();
    expect(screen.getAllByText("Not set")).toHaveLength(4);
    expect(screen.queryByText("Set")).not.toBeInTheDocument();
    // The names of the variables, and where they are set.
    expect(
      screen.getByText("TRUSTPILOT_API_KEY, TRUSTPILOT_BUSINESS_UNIT_ID"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "TRUSTPILOT_API_KEY, TRUSTPILOT_API_SECRET, TRUSTPILOT_BUSINESS_UNIT_ID, TRUSTPILOT_BUSINESS_USER_ID",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("These are set on the server, not here."),
    ).toBeInTheDocument();
    // Nothing on the page takes a key or a secret: the one field there is
    // asks for the domain of the shop.
    expect(
      screen.queryByRole("textbox", { name: /key|secret|token/i }),
    ).not.toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(
      screen
        .getAllByRole("textbox")
        .map((field) => field.getAttribute("placeholder")),
    ).toEqual(["radhefoods.de"]);
    expect(
      screen.getByRole("button", { name: "Test connection" }),
    ).toBeDisabled();
    expect(
      screen.getByText(/The connection was never tested/),
    ).toBeInTheDocument();
    expect(paths()).toContain("/v1/admin/trustpilot/status");
  });

  it("keeps the switches off and lets the settings be prepared", async () => {
    const { user } = renderPanel(<TrustpilotView />, {
      path: `${PAGE}?tab=settings`,
    });
    const delay = await screen.findByLabelText("Days after the delivery");
    expect(delay).toHaveValue("3");
    const integration = screen.getByRole("switch", {
      name: "Trustpilot is on",
    });
    expect(integration).not.toBeChecked();
    expect(integration).toBeDisabled();
    expect(
      screen.getByText(
        "Set on the server first: TRUSTPILOT_API_KEY, TRUSTPILOT_BUSINESS_UNIT_ID.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Delivered orders are invited" }),
    ).toBeDisabled();
    // The templates are read from Trustpilot: not asked for without the account.
    expect(paths()).not.toContain("/v1/admin/trustpilot/templates");

    await user.clear(delay);
    await user.type(delay, "5");
    await user.click(screen.getByRole("button", { name: "Save the settings" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const expected: TrustpilotSettings = {
      enabled: false,
      invitations: {
        enabled: false,
        delayDays: 5,
        repeatAfterDays: 30,
        templates: { en: null, de: null },
        senderName: null,
        replyTo: null,
      },
      display: { reviews: true, reviewCount: 6, cacheMinutes: 360 },
    };
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: "/v1/admin/trustpilot/settings",
      body: expected,
    });
    expect(db().trustpilotSettings).toEqual(expected);
    expect(
      await screen.findByText("Trustpilot settings saved"),
    ).toBeInTheDocument();
  });

  it("says that nothing was read, and that nobody was invited", async () => {
    const { unmount } = renderPanel(<TrustpilotView />, {
      path: `${PAGE}?tab=statistics`,
    });
    expect(
      await screen.findByText("Nothing was read from Trustpilot yet."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
    unmount();

    renderPanel(<TrustpilotView />, { path: `${PAGE}?tab=invitations` });
    expect(await screen.findByText("No invitation yet")).toBeInTheDocument();
  });

  it("shows nothing of Trustpilot on an order without an invitation", async () => {
    const order = db().orders.find((entry) => entry.status === "delivered");
    if (!order) throw new Error("No delivered order in the demo data");
    renderPanel(<OrderView />, { params: { id: order.id } });
    await screen.findByRole("heading", {
      level: 1,
      name: new RegExp(order.orderNumber),
    });
    await waitFor(() =>
      expect(paths()).toContain(
        `/v1/admin/trustpilot/invitations?orderNumber=${order.orderNumber}`,
      ),
    );
    expect(screen.queryByText(/Trustpilot invitation/)).not.toBeInTheDocument();
  });
});

describe("with the account on the server", () => {
  beforeEach(async () => {
    api = installTestApi({ trustpilot: true });
    await api.signIn();
  });

  describe("the connection", () => {
    it("tests the account and shows the three parts", async () => {
      const { user } = renderPanel(<TrustpilotView />, { path: PAGE });
      await screen.findByText("API key");
      expect(screen.getAllByText("Set")).toHaveLength(4);
      expect(
        screen.getByText(
          "Everything the figures and the invitations need is set.",
        ),
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Test connection" }));
      await waitFor(() =>
        expect(writes()).toEqual([
          {
            method: "POST",
            path: "/v1/admin/trustpilot/check",
            body: undefined,
          },
        ]),
      );
      expect(
        await screen.findByText("The connection works"),
      ).toBeInTheDocument();
      expect(screen.getByText("Public data")).toBeInTheDocument();
      expect(screen.getByText("Access token")).toBeInTheDocument();
      expect(screen.getByText("Invitation API")).toBeInTheDocument();
      expect(
        screen.getByText(/3 invitation templates for service reviews/),
      ).toBeInTheDocument();
    });

    it("says what Trustpilot answered for a part that failed", async () => {
      db().config.trustpilotError = "401 Unauthorized: Unknown ApiKey";
      const { user } = renderPanel(<TrustpilotView />, { path: PAGE });
      await user.click(
        await screen.findByRole("button", { name: "Test connection" }),
      );
      expect(
        await screen.findAllByText("401 Unauthorized: Unknown ApiKey"),
      ).toHaveLength(2);
      expect(
        screen.getByText("Not tested: no access token."),
      ).toBeInTheDocument();
      expect(
        await screen.findByText("The test found a problem"),
      ).toBeInTheDocument();
      expect(db().trustpilotSnapshot?.check?.invitations.ok).toBe(false);
    });

    it("finds the business unit of the shop's domain", async () => {
      const { user } = renderPanel(<TrustpilotView />, { path: PAGE });
      const domain = await screen.findByLabelText("Domain of the shop");
      await user.type(domain, "https://www.radhefoods.de/");
      await user.click(screen.getByRole("button", { name: "Find" }));
      await waitFor(() =>
        expect(writes()).toEqual([
          {
            method: "POST",
            path: "/v1/admin/trustpilot/lookup",
            body: { domain: "www.radhefoods.de" },
          },
        ]),
      );
      expect(
        await screen.findByText("5f3c2a1b0000ff00059d7e42"),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/It is an address of the profile/),
      ).toBeInTheDocument();

      await user.clear(domain);
      await user.type(domain, "example.org");
      await user.click(screen.getByRole("button", { name: "Find" }));
      expect(
        await screen.findByText("Trustpilot knows no such domain"),
      ).toBeInTheDocument();
    });

    it("refuses what is not a domain before asking", async () => {
      const { user } = renderPanel(<TrustpilotView />, { path: PAGE });
      await user.type(
        await screen.findByLabelText("Domain of the shop"),
        "radhe foods",
      );
      await user.click(screen.getByRole("button", { name: "Find" }));
      expect(
        await screen.findByText("Enter a domain such as radhefoods.de."),
      ).toBeInTheDocument();
      expect(writes()).toHaveLength(0);
    });

    it("offers no action to an admin who may only read", async () => {
      renderPanel(<TrustpilotView />, {
        path: PAGE,
        permissions: ["reviews.read"],
      });
      expect(
        await screen.findByRole("button", { name: "Test connection" }),
      ).toBeDisabled();
      expect(
        screen.queryByText("Find our business unit"),
      ).not.toBeInTheDocument();
    });
  });

  describe("the settings", () => {
    it("save the whole setting, with a template of the account", async () => {
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=settings`,
      });
      const english = await screen.findByLabelText("Template, English");
      // The list is read from Trustpilot, the templates of the language first.
      await within(english).findByRole("option", {
        name: "Radhe Foods: after the delivery (en-GB)",
      });
      expect(paths()).toContain("/v1/admin/trustpilot/templates");
      await user.selectOptions(english, "64d1f3a2b7c8e9000a1b2c3d");
      await user.type(
        screen.getByLabelText(/^Sender name/),
        "Radhe Foods Team",
      );
      const repeat = screen.getByLabelText(
        "Invite the same address again after",
      );
      await user.clear(repeat);
      await user.type(repeat, "0");
      expect(
        screen.getByText("Every delivered order is invited."),
      ).toBeInTheDocument();

      await user.click(
        screen.getByRole("button", { name: "Save the settings" }),
      );
      await waitFor(() => expect(writes()).toHaveLength(1));
      const expected: TrustpilotSettings = {
        enabled: true,
        invitations: {
          enabled: true,
          delayDays: 3,
          repeatAfterDays: 0,
          templates: { en: "64d1f3a2b7c8e9000a1b2c3d", de: null },
          senderName: "Radhe Foods Team",
          replyTo: null,
        },
        display: { reviews: true, reviewCount: 6, cacheMinutes: 360 },
      };
      expect(writes()[0]).toEqual({
        method: "PUT",
        path: "/v1/admin/trustpilot/settings",
        body: expected,
      });
      expect(db().trustpilotSettings).toEqual(expected);
    });

    it("say to test the connection first when invitations go on before a passed test", async () => {
      db().trustpilotSettings.invitations.enabled = false;
      db().trustpilotSnapshot!.check = null;
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=settings`,
      });
      const invitations = await screen.findByRole("switch", {
        name: "Delivered orders are invited",
      });
      expect(invitations).not.toBeChecked();
      await user.click(invitations);
      await user.click(
        screen.getByRole("button", { name: "Save the settings" }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Test the connection first: invitations can be switched on once the test passed.",
      );
      expect(db().trustpilotSettings.invitations.enabled).toBe(false);
    });

    it("switch the invitations off, in view, with the integration", async () => {
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=settings`,
      });
      const invitations = await screen.findByRole("switch", {
        name: "Delivered orders are invited",
      });
      expect(invitations).toBeChecked();
      await user.click(
        screen.getByRole("switch", { name: "Trustpilot is on" }),
      );
      await waitFor(() => expect(invitations).not.toBeChecked());
      expect(invitations).toBeDisabled();
      await user.click(
        screen.getByRole("button", { name: "Save the settings" }),
      );
      await waitFor(() => expect(writes()).toHaveLength(1));
      const body = writes()[0]!.body as TrustpilotSettings;
      expect(body.enabled).toBe(false);
      expect(body.invitations.enabled).toBe(false);
      expect(db().trustpilotSettings.enabled).toBe(false);
    });

    it("are locked for an admin who may only read, without the test invitation", async () => {
      renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=settings`,
        permissions: ["reviews.read"],
      });
      expect(
        await screen.findByLabelText("Days after the delivery"),
      ).toBeDisabled();
      expect(
        screen.getByRole("button", { name: "Save the settings" }),
      ).toBeDisabled();
      expect(screen.queryByText("Test invitation")).not.toBeInTheDocument();
    });
  });

  describe("the test invitation", () => {
    it("says that it is real, and what Trustpilot accepted", async () => {
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=settings`,
      });
      expect(
        await screen.findByText("This sends a real invitation"),
      ).toBeInTheDocument();
      await user.type(screen.getByLabelText(/^Send it to/), "me@radhefoods.de");
      await user.selectOptions(screen.getByLabelText("Language"), "de");
      await user.click(
        screen.getByRole("button", { name: "Send a real invitation" }),
      );
      await waitFor(() =>
        expect(writes()).toEqual([
          {
            method: "POST",
            path: "/v1/admin/trustpilot/invitations/test",
            body: { email: "me@radhefoods.de", locale: "de" },
          },
        ]),
      );
      expect(
        await screen.findByText("Trustpilot accepted it. Check the inbox."),
      ).toBeInTheDocument();
      expect(screen.getByText("de-DE")).toBeInTheDocument();
      // Not kept: it belongs to no order.
      expect(
        db().trustpilotInvitations.some(
          (entry) => entry.email === "me@radhefoods.de",
        ),
      ).toBe(false);
    });

    it("shows what Trustpilot said when it refuses", async () => {
      db().config.trustpilotError =
        "403 Forbidden: the plan does not include the Invitation API";
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=settings`,
      });
      await user.type(
        await screen.findByLabelText(/^Send it to/),
        "me@radhefoods.de",
      );
      await user.click(
        screen.getByRole("button", { name: "Send a real invitation" }),
      );
      expect(
        await screen.findByText(
          "Trustpilot said: 403 Forbidden: the plan does not include the Invitation API",
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Trustpilot accepted it. Check the inbox."),
      ).not.toBeInTheDocument();
    });

    it("needs an address before anything is sent", async () => {
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=settings`,
      });
      await user.click(
        await screen.findByRole("button", { name: "Send a real invitation" }),
      );
      expect(
        await screen.findByText("Enter the address the invitation goes to."),
      ).toBeInTheDocument();
      expect(writes()).toHaveLength(0);
    });
  });

  describe("the statistics", () => {
    it("show the figures and the reviews as Trustpilot has them", async () => {
      renderPanel(<TrustpilotView />, { path: `${PAGE}?tab=statistics` });
      const score = await screen.findByText("TrustScore");
      expect(score.parentElement).toHaveTextContent("4.6");
      expect(
        screen.getByText("Reviews", { selector: "p" }).parentElement,
      ).toHaveTextContent("128");
      expect(paths()).toContain("/v1/admin/trustpilot/statistics");

      // Every review that was read, in Trustpilot's order, whatever its stars.
      const read = db().trustpilotSnapshot!.reviews;
      expect(read.some((review) => review.stars <= 2)).toBe(true);
      const shown = screen
        .getAllByRole("img", { name: /^Rating: \d of 5 stars$/ })
        .map((stars) => stars.getAttribute("aria-label"));
      expect(shown).toEqual(
        read.map((review) => `Rating: ${review.stars} of 5 stars`),
      );
      for (const review of read) {
        expect(screen.getByText(review.text!)).toBeInTheDocument();
      }
      // The reply of the company goes with its review.
      const answered = read.find((review) => review.reply);
      expect(screen.getByText(answered!.reply!.text)).toBeInTheDocument();
      expect(
        screen.getAllByRole("link", { name: /Profile/ })[0],
      ).toHaveAttribute(
        "href",
        "https://uk.trustpilot.com/review/radhefoods.de",
      );
    });

    it("read the figures again, and keep them when Trustpilot fails", async () => {
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=statistics`,
      });
      await screen.findByText("TrustScore");
      await user.click(screen.getByRole("button", { name: "Refresh" }));
      await waitFor(() =>
        expect(writes()).toEqual([
          {
            method: "POST",
            path: "/v1/admin/trustpilot/refresh",
            body: undefined,
          },
        ]),
      );
      expect(
        await screen.findByText("The figures were read from Trustpilot"),
      ).toBeInTheDocument();

      db().config.trustpilotError = "429 Too Many Requests";
      await user.click(screen.getByRole("button", { name: "Refresh" }));
      expect(
        await screen.findByText("Trustpilot said: 429 Too Many Requests"),
      ).toBeInTheDocument();
      // What was read before stays.
      expect(screen.getByText("TrustScore").parentElement).toHaveTextContent(
        "4.6",
      );
    });
  });

  describe("the invitations", () => {
    it("are listed by status, with the counts of the status", async () => {
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=invitations`,
      });
      const all = db().trustpilotInvitations;
      const sent = all.filter((entry) => entry.status === "sent").length;
      const tab = await screen.findByRole("button", {
        name: `Sent: ${sent} invitations`,
      });
      const table = await screen.findByRole("table", { name: INVITATIONS });
      await waitFor(() =>
        expect(within(table).getAllByRole("row")).toHaveLength(all.length + 1),
      );
      expect(paths()).toContain("/v1/admin/trustpilot/invitations?limit=50");

      await user.click(tab);
      await waitFor(() =>
        expect(paths()).toContain(
          "/v1/admin/trustpilot/invitations?status=sent&limit=50",
        ),
      );
      expect(testNavigation.location).toBe(
        `${PAGE}?tab=invitations&status=sent`,
      );
      await waitFor(() =>
        expect(within(table).getAllByRole("row")).toHaveLength(sent + 1),
      );
    });

    it("offer no choice by rating and no action on many at once", async () => {
      renderPanel(<TrustpilotView />, { path: `${PAGE}?tab=invitations` });
      const table = await screen.findByRole("table", { name: INVITATIONS });
      await within(table).findAllByRole("link");
      // Every customer is invited alike: nothing selects by what they think.
      expect(
        screen.queryByRole("button", { name: /rating|stars|pleased|happy/i }),
      ).not.toBeInTheDocument();
      expect(within(table).queryByRole("checkbox")).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /withdraw all|send all/i }),
      ).not.toBeInTheDocument();
    });

    it("show every attempt and send a failed one again", async () => {
      const failed = invitation("failed");
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=invitations&status=failed`,
      });
      const table = await screen.findByRole("table", { name: INVITATIONS });
      await user.click(
        await within(table).findByRole("button", {
          name: `Open the invitation of order ${failed.orderNumber}`,
        }),
      );
      const dialog = await screen.findByRole("dialog");
      expect(testNavigation.location).toContain(`invitation=${failed.id}`);
      await waitFor(() =>
        expect(paths()).toContain(
          `/v1/admin/trustpilot/invitations/${failed.id}`,
        ),
      );
      expect(dialog).toHaveTextContent("Attempt 1: failed (400)");
      expect(dialog).toHaveTextContent(failed.lastError!);
      await user.click(
        within(dialog).getByRole("button", { name: "Send again" }),
      );
      const confirm = await screen.findByRole("alertdialog");
      expect(confirm).toHaveTextContent(failed.orderNumber);
      await user.click(
        within(confirm).getByRole("button", { name: "Send again" }),
      );
      await waitFor(() =>
        expect(writes()).toEqual([
          {
            method: "POST",
            path: `/v1/admin/trustpilot/invitations/${failed.id}/retry`,
            body: undefined,
          },
        ]),
      );
      expect(
        await screen.findByText("The invitation is scheduled again"),
      ).toBeInTheDocument();
      expect(failed).toMatchObject({ status: "scheduled", attempts: 0 });
    });

    it("withdraw one that waits, recorded with the admin", async () => {
      const waiting = invitation("scheduled");
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=invitations&status=scheduled`,
      });
      const table = await screen.findByRole("table", { name: INVITATIONS });
      await user.click(
        await within(table).findByRole("button", {
          name: `Open the invitation of order ${waiting.orderNumber}`,
        }),
      );
      const dialog = await screen.findByRole("dialog");
      await user.click(
        within(dialog).getByRole("button", { name: "Withdraw" }),
      );
      const confirm = await screen.findByRole("alertdialog");
      // The words of the confirmation: a mistake, not a choice of customers.
      expect(confirm).toHaveTextContent("every customer is invited alike");
      await user.click(
        within(confirm).getByRole("button", { name: "Withdraw" }),
      );
      await waitFor(() =>
        expect(writes()).toEqual([
          {
            method: "POST",
            path: `/v1/admin/trustpilot/invitations/${waiting.id}/cancel`,
            body: undefined,
          },
        ]),
      );
      expect(
        await screen.findByText("The invitation is withdrawn"),
      ).toBeInTheDocument();
      expect(waiting).toMatchObject({
        status: "cancelled",
        reason: "by_admin",
      });
      expect(waiting.changedByAdmin).toBeTruthy();
    });

    it("say so when the invitation moved on in the meantime", async () => {
      const failed = invitation("failed");
      const { user } = renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=invitations&status=failed&invitation=${failed.id}`,
      });
      const dialog = await screen.findByRole("dialog");
      await user.click(
        await within(dialog).findByRole("button", { name: "Send again" }),
      );
      const confirm = await screen.findByRole("alertdialog");
      // Another admin sent it again first.
      failed.status = "scheduled";
      await user.click(
        within(confirm).getByRole("button", { name: "Send again" }),
      );
      expect(
        await within(confirm).findByText(
          "Only a failed invitation can be sent again. This one moved on in the meantime.",
        ),
      ).toBeInTheDocument();
    });

    it("can be read, not changed, by an admin who may only read", async () => {
      const failed = invitation("failed");
      renderPanel(<TrustpilotView />, {
        path: `${PAGE}?tab=invitations&status=failed&invitation=${failed.id}`,
        permissions: ["reviews.read"],
      });
      const dialog = await screen.findByRole("dialog");
      expect(
        await within(dialog).findByRole("button", { name: "Send again" }),
      ).toBeDisabled();
    });
  });

  describe("the order page", () => {
    it("names the invitation of the order and leads to it", async () => {
      const sent = invitation("sent");
      renderPanel(<OrderView />, { params: { id: sent.orderId } });
      await screen.findByRole("heading", {
        level: 1,
        name: new RegExp(sent.orderNumber),
      });
      const line = (await screen.findByText(/Trustpilot invitation:/))
        .parentElement!;
      expect(line).toHaveTextContent("Sent");
      expect(
        within(line).getByRole("link", { name: "Open the invitation" }),
      ).toHaveAttribute(
        "href",
        `/trustpilot?tab=invitations&orderNumber=${sent.orderNumber}&invitation=${sent.id}`,
      );
    });

    it("asks nothing of Trustpilot for a role that may not read reviews", async () => {
      const sent = invitation("sent");
      renderPanel(<OrderView />, {
        params: { id: sent.orderId },
        permissions: ["orders.read"],
      });
      await screen.findByRole("heading", {
        level: 1,
        name: new RegExp(sent.orderNumber),
      });
      expect(
        paths().some((path) => path.startsWith("/v1/admin/trustpilot")),
      ).toBe(false);
      expect(
        screen.queryByText(/Trustpilot invitation/),
      ).not.toBeInTheDocument();
    });
  });
});
