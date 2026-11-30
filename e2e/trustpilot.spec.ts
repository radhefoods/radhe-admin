import { expect, mock, signIn, test } from "./support";

// Trustpilot in a real browser, in its two states: before the account is on
// the server (what to set there, nothing to switch on), and with it (the
// connection tested, the settings saved, the figures, the invitations). The
// mock stands in for Trustpilot: nothing leaves the machine.

const PAGE = "/trustpilot";

test("without the account the page says what to set on the server", async ({
  page,
}) => {
  await signIn(page, "owner", PAGE);
  await expect(
    page.getByRole("heading", { level: 1, name: "Trustpilot" }),
  ).toBeVisible();
  await expect(
    page.getByText("The Trustpilot account is not on the server yet"),
  ).toBeVisible();
  await expect(page.getByText("Not set")).toHaveCount(4);
  await expect(
    page.getByText("These are set on the server, not here."),
  ).toBeVisible();
  // Nowhere to type a key or a secret.
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Test connection" }),
  ).toBeDisabled();

  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(
    page.getByRole("switch", { name: "Trustpilot is on" }),
  ).toBeDisabled();
  await page.getByRole("tab", { name: "Statistics" }).click();
  await expect(
    page.getByText("Nothing was read from Trustpilot yet."),
  ).toBeVisible();
});

test("the connection is tested and the business unit found", async ({
  page,
  request,
}) => {
  await mock(request, "reset", { trustpilot: true });
  await signIn(page, "owner", PAGE);
  await expect(page.getByText("Set", { exact: true })).toHaveCount(4);
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByText("The connection works")).toBeVisible();

  await page.getByLabel("Domain of the shop").fill("radhefoods.de");
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page.getByText("Business unit id")).toBeVisible();
  await page.getByLabel("Domain of the shop").fill("example.org");
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page.getByText("Trustpilot knows no such domain")).toBeVisible();
});

test("the settings are saved as one document", async ({ page, request }) => {
  await mock(request, "reset", { trustpilot: true });
  await signIn(page, "owner", `${PAGE}?tab=settings`);
  const delay = page.getByLabel("Days after the delivery");
  await expect(delay).toHaveValue("3");
  await delay.fill("5");
  await page.getByLabel(/^Sender name/).fill("Radhe Foods Team");
  await page.getByRole("button", { name: "Save the settings" }).click();
  await expect(page.getByText("Trustpilot settings saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Days after the delivery")).toHaveValue("5");
  await expect(page.getByLabel(/^Sender name/)).toHaveValue("Radhe Foods Team");
});

test("the test invitation says that it is real", async ({ page, request }) => {
  await mock(request, "reset", { trustpilot: true });
  await signIn(page, "owner", `${PAGE}?tab=settings`);
  await expect(page.getByText("This sends a real invitation")).toBeVisible();
  await page.getByLabel(/^Send it to/).fill("me@radhefoods.de");
  await page.getByRole("button", { name: "Send a real invitation" }).click();
  await expect(
    page.getByText("Trustpilot accepted it. Check the inbox."),
  ).toBeVisible();
});

test("the statistics show the figures and are read again", async ({
  page,
  request,
}) => {
  await mock(request, "reset", { trustpilot: true });
  await signIn(page, "owner", `${PAGE}?tab=statistics`);
  await expect(page.getByText("TrustScore")).toBeVisible();
  await expect(page.getByText("The newest reviews")).toBeVisible();
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(
    page.getByText("The figures were read from Trustpilot"),
  ).toBeVisible();
});

test("a failed invitation is sent again and one that waits is withdrawn", async ({
  page,
  request,
}) => {
  await mock(request, "reset", { trustpilot: true });
  await signIn(page, "owner", `${PAGE}?tab=invitations`);
  const table = page.getByRole("table", { name: /^Invitations to review/ });

  await page.getByRole("button", { name: /^Failed: / }).click();
  await table
    .getByRole("row")
    .nth(1)
    .getByRole("button", { name: /^Open the invitation of order/ })
    .click();
  const detail = page.getByRole("dialog");
  await expect(detail).toContainText("Attempt 1");
  await detail.getByRole("button", { name: "Send again" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Send again" })
    .click();
  await expect(
    page.getByText("The invitation is scheduled again"),
  ).toBeVisible();

  await page.getByRole("button", { name: /^Scheduled: / }).click();
  await table
    .getByRole("row")
    .nth(1)
    .getByRole("button", { name: /^Open the invitation of order/ })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Withdraw" })
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Withdraw" })
    .click();
  await expect(page.getByText("The invitation is withdrawn")).toBeVisible();
});

test("the order page leads to the invitation of the order", async ({
  page,
  request,
}) => {
  await mock(request, "reset", { trustpilot: true });
  await signIn(page, "owner", `${PAGE}?tab=invitations`);
  await page.getByRole("button", { name: /^Sent: / }).click();
  const table = page.getByRole("table", { name: /^Invitations to review/ });
  // The first link of a row is its order.
  await table.getByRole("row").nth(1).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f]{24}$/);
  await expect(page.getByText("Trustpilot invitation:")).toBeVisible();
  await page.getByRole("link", { name: "Open the invitation" }).click();
  await expect(page).toHaveURL(/\/trustpilot\?tab=invitations&orderNumber=/);
  await expect(page.getByRole("dialog")).toContainText("Invitation");
});

test("a viewer reads Trustpilot and changes nothing", async ({
  page,
  request,
}) => {
  await mock(request, "reset", { trustpilot: true });
  await signIn(page, "viewer", PAGE);
  await expect(
    page.getByRole("button", { name: "Test connection" }),
  ).toBeDisabled();
  await expect(page.getByText("Find our business unit")).toHaveCount(0);
  await page.goto(`${PAGE}?tab=settings`);
  await expect(page.getByLabel("Days after the delivery")).toBeDisabled();
  await expect(page.getByText("Test invitation")).toHaveCount(0);
});
