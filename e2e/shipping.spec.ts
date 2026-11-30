import { expect, signIn, test } from "./support";

// Box-based shipping in a real browser (34): the rules with their
// calculator, the switch that asks first, a weight typed in the list, the
// boxes of an order, and a reader who changes nothing.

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

  // The owner's ten examples under the rules of the form.
  const examples = page.getByRole("table", {
    name: "Example orders under the rules in the form",
  });
  await expect(examples.getByRole("row")).toHaveCount(11);
  await expect(examples.getByRole("row", { name: /€117\.00/ })).toContainText(
    "Free",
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

test("a weight is typed in the list, saved, and the pack size counts as weighed", async ({
  page,
}) => {
  await signIn(page, "owner", "/catalogue/shipping-weights?state=missing");
  const table = page.getByRole("table", {
    name: "Shipping weights of the pack sizes",
  });
  const states = page.getByRole("group", {
    name: "Pack sizes by shipping weight",
  });
  await expect(
    states.getByRole("button", { name: /^Without weight/ }),
  ).toHaveAttribute("aria-pressed", "true");

  const field = table.getByRole("textbox", {
    name: "Shipping weight of Toor Dal 1 kg in kilograms",
  });
  await expect(field).toHaveValue("");
  await field.fill("1,06");
  await expect(table.getByText("Changed")).toBeVisible();
  await page.getByRole("button", { name: "Save 1 change" }).click();
  await expect(page.getByText("Shipping weights saved")).toBeVisible();
  // It has a weight now: it leaves the list of the pack sizes without one.
  await expect(field).toHaveCount(0);

  await states.getByRole("button", { name: /^With weight/ }).click();
  await expect(
    table.getByRole("textbox", {
      name: "Shipping weight of Toor Dal 1 kg in kilograms",
    }),
  ).toHaveValue("1.06");
});

test("an order placed by the box shows its boxes in the delivery card", async ({
  page,
}) => {
  await signIn(page, "owner", "/orders");
  await page.getByRole("link", { name: "RF-1033" }).click();
  const boxes = page.getByRole("region", { name: "Boxes" });
  await expect(boxes).toContainText("2 boxes");
  await expect(boxes).toContainText("1 free, 1 paid at €4.99");
  await expect(boxes.getByText("Weight partly estimated")).toBeVisible();
  await expect(boxes).toContainText("One box free per €39.00 of goods");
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

test("a viewer reads the rules and the weights and changes nothing", async ({
  page,
}) => {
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

  await page.goto("/catalogue/shipping-weights");
  const table = page.getByRole("table", {
    name: "Shipping weights of the pack sizes",
  });
  await expect(table.getByRole("row").nth(1)).toBeVisible();
  await expect(table.getByRole("textbox")).toHaveCount(0);
  await expect(
    page.getByText("Your role can read the weights, not change them."),
  ).toBeVisible();
});
