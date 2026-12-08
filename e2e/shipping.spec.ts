import { expect, signIn, test } from "./support";

// Box-based shipping in a real browser (34): the rules with their
// calculator, the switch that asks first, the boxes of an order of today
// and of one from before 2026-12-08, and a reader who changes nothing. One
// pack weighs what its pack size says: there is no page "Shipping weights"
// and no weight to enter.

test("the rules are tried with the calculator, then switched on after a question", async ({
  page,
}) => {
  await signIn(page, "owner", "/settings/shipping");
  const toggle = page.getByRole("switch", { name: "Box-based shipping" });
  await expect(toggle).not.toBeChecked();
  await expect(page.getByLabel(/^Goods value per free box/)).toHaveValue(
    "39.00",
  );

  // 59 euros in 40 packs of a kilogram: two boxes, one of them free.
  const trial = page.getByRole("region", { name: "Try the rules" });
  await expect(
    trial.getByText("2 boxes · 40 kg · 1 free, 1 paid at €4.99"),
  ).toBeVisible();
  await trial.getByLabel("Value of the goods").fill("78");
  await expect(trial.getByText("2 boxes · 40 kg · 2 free")).toBeVisible();

  // The form has no weight of an empty box and no packaging allowance.
  await expect(page.getByLabel(/^Maximum weight per box/)).toHaveValue("25");
  await expect(page.getByText("Weight of the empty box")).toHaveCount(0);
  await expect(page.getByText("Packaging allowance")).toHaveCount(0);
  await expect(page.getByText("Shipping weights of the catalogue")).toHaveCount(
    0,
  );

  // The owner's examples under the rules of the form: ten of a kilogram a
  // pack, and 4 × 500 g, 3 × 5 kg and 3 × 1 kg in one box.
  const examples = page.getByRole("table", {
    name: "Example orders under the rules in the form",
  });
  await expect(examples.getByRole("row")).toHaveCount(12);
  await expect(examples.getByRole("row", { name: /€117\.00/ })).toContainText(
    "Free",
  );
  await expect(examples.getByRole("row", { name: /€45\.00/ })).toContainText(
    "20 kg",
  );

  await toggle.click();
  await page.getByRole("button", { name: "Save the shipping rules" }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Switch box-based shipping on?");
  await question.getByRole("button", { name: "Save and switch on" }).click();
  await expect(page.getByText("Shipping rules saved")).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Box-based shipping" }),
  ).toBeChecked();
  // The flat fee says that it is not charged meanwhile.
  await page.getByRole("link", { name: "Delivery fee" }).first().click();
  await expect(
    page.getByText("Not charged while box-based shipping is on."),
  ).toBeVisible();
});

test("there is no page of shipping weights any more", async ({ page }) => {
  await signIn(page, "owner", "/catalogue/products");
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: "Products" })).toBeVisible();
  await expect(
    menu.getByRole("link", { name: "Shipping weights" }),
  ).toHaveCount(0);
});

test("an order placed by the box shows its boxes in the delivery card", async ({
  page,
}) => {
  await signIn(page, "owner", "/orders");
  await page.getByRole("link", { name: "RF-1033" }).click();
  const boxes = page.getByRole("region", { name: "Boxes" });
  await expect(boxes).toContainText("2 boxes");
  await expect(boxes).toContainText("1 free, 1 paid at €4.99");
  await expect(boxes).toContainText("One box free per €39.00 of goods");
  // Every pack weighs what its pack size says: nothing is estimated, and
  // no packaging is added.
  await expect(boxes.getByText("Weight partly estimated")).toHaveCount(0);
  await expect(boxes).not.toContainText("packaging");
});

test("an order from before 2026-12-08 keeps its packaging weight", async ({
  page,
}) => {
  await signIn(page, "owner", "/orders");
  await page.getByRole("link", { name: "RF-1032" }).click();
  const boxes = page.getByRole("region", { name: "Boxes" });
  await expect(boxes).toContainText("1 box");
  await expect(boxes).toContainText("0.5 kg packaging");
  await expect(boxes).toContainText("0.5 kg of it the box itself");
  await expect(boxes.getByText("Weight partly estimated")).toBeVisible();
  await expect(boxes).toContainText(
    "A pack size had no shipping weight on record when the order was placed.",
  );
});

test("a free-delivery code is created without a value", async ({ page }) => {
  await signIn(page, "owner", "/catalogue/discounts/new");
  await page.getByLabel(/^Code/).fill("freeship");
  await page.getByLabel(/^Kind/).selectOption("free_delivery");
  await expect(page.getByLabel(/^Percentage/)).toHaveCount(0);
  await expect(
    page.getByText(
      "Nothing comes off the goods: the delivery of the order is free.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Create the code" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: /FREESHIP/ }),
  ).toBeVisible();
  await expect(page.getByText(/^Free delivery · 0 · unlimited/)).toBeVisible();
});

test("a viewer reads the rules and changes nothing", async ({ page }) => {
  await signIn(page, "viewer", "/settings/shipping");
  await expect(
    page.getByRole("switch", { name: "Box-based shipping" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Save the shipping rules" }),
  ).toBeDisabled();
  // The calculator needs the right to read only.
  await expect(
    page
      .getByRole("region", { name: "Try the rules" })
      .getByText("2 boxes · 40 kg · 1 free, 1 paid at €4.99"),
  ).toBeVisible();
});
