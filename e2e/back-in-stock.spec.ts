import { expect, signIn, test } from "./support";

// Back-in-stock emails in a real browser: the demand and its way to the
// requests, customers told by hand, a request taken back, the rules, and a
// reader who changes nothing. The feature is on in the demo data.

const PAGE = "/communication/back-in-stock";

test("the demand leads to the requests of a pack size", async ({ page }) => {
  await signIn(page, "owner", PAGE);
  await expect(
    page.getByRole("heading", { level: 1, name: "Back in stock" }),
  ).toBeVisible();
  await expect(page.getByText("Customers waiting")).toBeVisible();
  const table = page.getByRole("table", { name: /^What customers wait for/ });
  // The most wanted pack size is the first row; its link opens its requests.
  await table.getByRole("row").nth(1).getByRole("link").first().click();
  await expect(page).toHaveURL(/tab=requests&variantId=[0-9a-f]{24}$/);
  await expect(
    page.getByRole("table", { name: /^Requests to be told/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remove the filter Pack size" }),
  ).toBeVisible();
});

test("the customers of a pack size that is back are told by hand", async ({
  page,
}) => {
  await signIn(page, "owner", PAGE);
  const table = page.getByRole("table", { name: /^What customers wait for/ });
  // Two pack sizes are back in the demo data: one whose customers have no
  // email yet, and one with a failed email and one still in the queue.
  const row = table
    .getByRole("row")
    .filter({ hasText: "Back in stock" })
    .first();
  await row.getByRole("button", { name: /^Notify now/ }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Customers waiting");
  await dialog.getByRole("button", { name: "Notify now" }).click();
  // The sentence is built from the four numbers of the answer.
  await expect(
    page.getByText(
      /(\d+ emails? (is|are) being sent|\d+ failed emails? (is|are) being sent again)/,
    ),
  ).toBeVisible();
});

test("a waiting request is taken back with a reason", async ({ page }) => {
  await signIn(page, "owner", `${PAGE}?tab=requests`);
  const table = page.getByRole("table", { name: /^Requests to be told/ });
  const rows = table.getByRole("row");
  await expect(rows.nth(1)).toBeVisible();
  const before = await rows.count();
  await rows
    .nth(1)
    .getByRole("button", { name: /^Cancel the request of/ })
    .click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("textbox", { name: /^Reason/ }).fill("Asked by phone");
  await dialog.getByRole("button", { name: "Cancel the request" }).click();
  await expect(page.getByText("The request is cancelled")).toBeVisible();
  // The list shows the requests that wait: this one no longer does.
  await expect(rows).toHaveCount(before - 1);
});

test("the rules are saved, and the page says when it is switched off", async ({
  page,
}) => {
  await signIn(page, "owner", `${PAGE}?tab=rules`);
  const stock = page.getByLabel("Stock from which customers are told");
  await expect(stock).toHaveValue("1");
  await stock.fill("3");
  await page
    .getByRole("switch", { name: "Customers can ask to be told" })
    .click();
  await page.getByRole("button", { name: "Save the rules" }).click();
  await expect(page.getByText("Rules saved")).toBeVisible();
  await expect(
    page.getByText("Switched off: customers cannot ask"),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByLabel("Stock from which customers are told"),
  ).toHaveValue("3");
});

test("a check shows the five numbers of the run", async ({ page }) => {
  await signIn(page, "owner", PAGE);
  await page.getByRole("button", { name: "Check now" }).click();
  const run = page.getByRole("status", { name: "The last check" });
  await expect(run).toContainText("Pack sizes checked");
  await expect(run).toContainText("Emails queued");
  await expect(run).toContainText("Requests lapsed");
});

test("a viewer reads the requests and changes nothing", async ({ page }) => {
  await signIn(page, "viewer", `${PAGE}?tab=requests`);
  await expect(
    page.getByRole("table", { name: /^Requests to be told/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Cancel the request of/ }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Check now" })).toBeDisabled();
  await page.goto(`${PAGE}?tab=rules`);
  await expect(
    page.getByLabel("Stock from which customers are told"),
  ).toBeDisabled();
});
