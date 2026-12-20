// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  useWholesaleProduct,
  wholesaleImages,
} from "@/features/wholesale/queries";
import type {
  PageResult,
  ProductSummary,
  WholesaleProductSummary,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { png } from "@/test/png";
import { renderPanel, testNavigation } from "@/test/render";
import { installUpload } from "@/test/upload";
import { framingNote } from "./image-framing";
import { ImageManager } from "./image-manager";
import type { SizeReader } from "./image-rules";
import { ProductNewView } from "./product-new-view";
import { useProduct, variantImages } from "./queries";

// The API brings the pictures of a pack size to one size (8, "Images"). The
// gallery offers "Keep as uploaded" at the upload and in "Replace the file",
// and says so on a picture that was kept or could not be trimmed.

let api: TestApi;
let products: ProductSummary[];

vi.setConfig({ testTimeout: 30_000 });

type User = ReturnType<typeof renderPanel>["user"];

function product(name: string): ProductSummary {
  const found = products.find((entry) => entry.name.en === name);
  if (!found) throw new Error(`No product "${name}" in the demo data`);
  return found;
}

function size(name: string, label: string) {
  const found = product(name).variants.find(
    (entry) => entry.packSize.label === label,
  );
  if (!found) throw new Error(`No pack size "${label}" of "${name}"`);
  return found;
}

/** A pack size of a product as the mock stores it, with its pictures. */
function pack(productId: string, variantId: string) {
  const found = api.mock
    .db()
    .products.find((entry) => entry.id === productId)
    ?.variants.find((entry) => entry.id === variantId);
  if (!found) throw new Error(`No pack size ${variantId} in the mock`);
  return found;
}

/** The requests that change something, as "METHOD path?query". */
const writes = () =>
  api.calls
    .filter((call) => call.method !== "GET")
    .map((call) => `${call.method} ${call.path}`);

/** A picture the API takes: a PNG of 640 × 480. */
const samplePicture = (name: string) =>
  new File([new Uint8Array(png(640, 480))], name, { type: "image/png" });
const readSize: SizeReader = async () => ({ width: 640, height: 480 });

/** The gallery of one pack size, as the row of the pack size shows it. */
function Pictures({ id, label = "1 kg" }: { id: string; label?: string }) {
  const loaded = useProduct(id).data;
  const variant = loaded?.variants.find(
    (entry) => entry.packSize.label === label,
  );
  return loaded && variant ? (
    <ImageManager
      product={loaded}
      target={variantImages(loaded.id, variant)}
      readSize={readSize}
      inline
    />
  ) : null;
}

async function openMenu(user: User, name: string, entry: string) {
  await user.click(
    await screen.findByRole("button", { name: `Actions for ${name}` }),
  );
  await user.click(await screen.findByRole("menuitem", { name: entry }));
}

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  products = (
    await api.request<PageResult<ProductSummary>>(
      "GET",
      "/v1/admin/products?limit=100&sort=sku",
    )
  ).items;
  api.calls.length = 0;
});

describe("the words for how a picture was framed", () => {
  it("has a note for a kept and an untrimmed picture and none otherwise", () => {
    expect(framingNote("kept")?.text).toBe("Kept as uploaded");
    expect(framingNote("unchanged")).toMatchObject({
      text: "Not trimmed: no plain white ground",
      hint: "The shop shows this picture with its own margins.",
    });
    expect(framingNote("normalised")).toBeNull();
    expect(framingNote(null)).toBeNull();
    expect(framingNote(undefined)).toBeNull();
  });
});

describe("keeping an upload as it came", () => {
  it("sends no parameter while the box is not ticked", async () => {
    installUpload("works");
    const rice = product("Basmati Rice");
    const ten = size("Basmati Rice", "10 kg");
    const { user } = renderPanel(<Pictures id={rice.id} label="10 kg" />);
    const box = await screen.findByRole("checkbox", {
      name: "Keep as uploaded for 10 kg",
    });
    expect(box).not.toBeChecked();
    expect(
      screen.getByText(
        "Stores the picture with its own margins. Use it when the automatic trim spoils a picture.",
      ),
    ).toBeInTheDocument();

    await user.upload(screen.getByLabelText("Choose pictures for 10 kg"), [
      samplePicture("front.png"),
    ]);
    await waitFor(() =>
      expect(writes()).toEqual([
        `POST /v1/admin/products/${rice.id}/variants/${ten.id}/images`,
      ]),
    );
    const [stored] = pack(rice.id, ten.id).images;
    expect(stored?.framing).toBe("normalised");
    // A normalised picture is a square.
    expect(stored?.sizes.large.width).toBe(stored?.sizes.large.height);
    const list = await screen.findByRole("list", { name: "Pictures of 10 kg" });
    expect(within(list).queryByText(/Kept as uploaded|Not trimmed/)).toBeNull();
  });

  it("sends keepAsUploaded for a ticked upload and is off again afterwards", async () => {
    installUpload("works");
    const rice = product("Basmati Rice");
    const ten = size("Basmati Rice", "10 kg");
    const { user } = renderPanel(<Pictures id={rice.id} label="10 kg" />);
    await user.click(
      await screen.findByRole("checkbox", {
        name: "Keep as uploaded for 10 kg",
      }),
    );
    await user.upload(screen.getByLabelText("Choose pictures for 10 kg"), [
      samplePicture("front.png"),
      samplePicture("back.png"),
    ]);
    await waitFor(() =>
      expect(writes()).toEqual([
        `POST /v1/admin/products/${rice.id}/variants/${ten.id}/images?keepAsUploaded=true`,
      ]),
    );
    const stored = pack(rice.id, ten.id).images;
    expect(stored.map((image) => image.framing)).toEqual(["kept", "kept"]);
    // Stored as it came: 640 × 480 stays wider than tall.
    expect(stored[0]?.sizes.large).toMatchObject({ width: 640, height: 480 });

    const list = await screen.findByRole("list", { name: "Pictures of 10 kg" });
    expect(within(list).getAllByText("Kept as uploaded")).toHaveLength(2);
    await waitFor(() =>
      expect(
        screen.getByRole("checkbox", { name: "Keep as uploaded for 10 kg" }),
      ).not.toBeChecked(),
    );

    // The next upload is trimmed again.
    await user.upload(screen.getByLabelText("Choose pictures for 10 kg"), [
      samplePicture("side.png"),
    ]);
    await waitFor(() =>
      expect(writes().at(-1)).toBe(
        `POST /v1/admin/products/${rice.id}/variants/${ten.id}/images`,
      ),
    );
    await waitFor(() => expect(writes()).toHaveLength(2));
  });

  it("keeps the tick when the upload did not go through", async () => {
    installUpload("fails");
    const rice = product("Basmati Rice");
    const { user } = renderPanel(<Pictures id={rice.id} label="10 kg" />);
    const box = await screen.findByRole("checkbox", {
      name: "Keep as uploaded for 10 kg",
    });
    await user.click(box);
    await user.upload(screen.getByLabelText("Choose pictures for 10 kg"), [
      samplePicture("front.png"),
    ]);
    await screen.findByRole("alert");
    expect(writes()).toEqual([]);
    expect(
      screen.getByRole("checkbox", { name: "Keep as uploaded for 10 kg" }),
    ).toBeChecked();
  });
});

describe("a new file for a picture", () => {
  it("asks in a dialog, sends keepAsUploaded when ticked, and starts unticked the next time", async () => {
    installUpload("works");
    const rice = product("Basmati Rice");
    const one = size("Basmati Rice", "1 kg");
    const before = pack(rice.id, one.id).images[1];
    if (!before) throw new Error("The demo pack size has no second picture");
    const { id, url } = before;
    const { user } = renderPanel(<Pictures id={rice.id} />);

    await openMenu(user, "picture 2 of 1 kg", "Replace the file");
    const dialog = await screen.findByRole("dialog", {
      name: "Replace picture 2 of 1 kg",
    });
    const confirm = within(dialog).getByRole("button", {
      name: "Replace the picture",
    });
    expect(confirm).toBeDisabled();
    expect(dialog).toHaveTextContent("None chosen yet");
    const box = within(dialog).getByRole("checkbox", {
      name: "Keep as uploaded",
    });
    expect(box).not.toBeChecked();

    await user.upload(
      within(dialog).getByLabelText(
        "Choose the new file for the picture of 1 kg",
      ),
      samplePicture("original.png"),
    );
    expect(dialog).toHaveTextContent("original.png");
    // Nothing goes before the admin says so.
    expect(writes()).toEqual([]);
    await user.click(box);
    await user.click(confirm);

    await waitFor(() =>
      expect(writes()).toEqual([
        `PUT /v1/admin/products/${rice.id}/variants/${one.id}/images/${id}?keepAsUploaded=true`,
      ]),
    );
    const after = pack(rice.id, one.id).images[1];
    expect(after?.id).toBe(id);
    expect(after?.url).not.toBe(url);
    expect(after?.framing).toBe("kept");
    const list = screen.getByRole("list", { name: "Pictures of 1 kg" });
    expect(await within(list).findByText("Kept as uploaded")).toBeVisible();

    // Asked for per file: the next dialog starts without the tick and the file.
    await openMenu(user, "picture 2 of 1 kg", "Replace the file");
    const again = await screen.findByRole("dialog", {
      name: "Replace picture 2 of 1 kg",
    });
    expect(
      within(again).getByRole("checkbox", { name: "Keep as uploaded" }),
    ).not.toBeChecked();
    expect(again).toHaveTextContent("None chosen yet");
  });

  it("sends no parameter when the box is left alone: the new file is trimmed", async () => {
    installUpload("works");
    const rice = product("Basmati Rice");
    const one = size("Basmati Rice", "1 kg");
    const first = pack(rice.id, one.id).images[0];
    if (!first) throw new Error("The demo pack size has no picture");
    // The old file was kept as uploaded; that says nothing about the new one.
    first.framing = "kept";
    const { user } = renderPanel(<Pictures id={rice.id} />);

    await openMenu(user, "picture 1 of 1 kg", "Replace the file");
    const dialog = await screen.findByRole("dialog");
    await user.upload(
      within(dialog).getByLabelText(
        "Choose the new file for the picture of 1 kg",
      ),
      samplePicture("new.png"),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Replace the picture" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        `PUT /v1/admin/products/${rice.id}/variants/${one.id}/images/${first.id}`,
      ]),
    );
    expect(pack(rice.id, one.id).images[0]?.framing).toBe("normalised");
    await waitFor(() =>
      expect(screen.queryByText("Kept as uploaded")).not.toBeInTheDocument(),
    );
  });

  it("sends nothing when the dialog is cancelled", async () => {
    const rice = product("Basmati Rice");
    const { user } = renderPanel(<Pictures id={rice.id} />);
    await openMenu(user, "picture 1 of 1 kg", "Replace the file");
    const dialog = await screen.findByRole("dialog");
    await user.upload(
      within(dialog).getByLabelText(
        "Choose the new file for the picture of 1 kg",
      ),
      samplePicture("new.png"),
    );
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(writes()).toEqual([]);
  });
});

describe("the note on a picture", () => {
  it("says that a picture was kept, or could not be trimmed", async () => {
    const rice = product("Basmati Rice");
    const stored = pack(rice.id, size("Basmati Rice", "1 kg").id).images;
    if (!stored[0] || !stored[1]) throw new Error("Two pictures are needed");
    stored[0].framing = "unchanged";
    stored[1].framing = "kept";
    const { user } = renderPanel(<Pictures id={rice.id} />);
    const list = await screen.findByRole("list", { name: "Pictures of 1 kg" });
    const [first, second] = within(list).getAllByRole("listitem");
    if (!first || !second) throw new Error("Two tiles are needed");

    expect(
      within(first).getByText("Not trimmed: no plain white ground"),
    ).toBeInTheDocument();
    expect(
      within(first).getByTitle(
        "Not trimmed: no plain white ground. The shop shows this picture with its own margins.",
      ),
    ).toBeInTheDocument();
    expect(within(second).getByText("Kept as uploaded")).toBeInTheDocument();

    // The details of the picture say it in full.
    await openMenu(user, "picture 1 of 1 kg", "Describe (alt text)");
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Margins");
    expect(dialog).toHaveTextContent("Not trimmed: no plain white ground");
    expect(dialog).toHaveTextContent(
      "The shop shows this picture with its own margins.",
    );
  });

  it("says nothing on a normalised picture and on one stored before", async () => {
    const rice = product("Basmati Rice");
    const stored = pack(rice.id, size("Basmati Rice", "1 kg").id).images;
    if (!stored[0] || !stored[1]) throw new Error("Two pictures are needed");
    stored[0].framing = "normalised";
    stored[1].framing = null;
    const { user } = renderPanel(<Pictures id={rice.id} />);
    const list = await screen.findByRole("list", { name: "Pictures of 1 kg" });
    expect(within(list).queryByText(/Kept as uploaded|Not trimmed/)).toBeNull();

    await openMenu(user, "picture 1 of 1 kg", "Describe (alt text)");
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Largest size");
    expect(dialog).not.toHaveTextContent("Margins");
  });

  it("shows the note to a role that cannot change pictures", async () => {
    const rice = product("Basmati Rice");
    const stored = pack(rice.id, size("Basmati Rice", "1 kg").id).images;
    if (!stored[0]) throw new Error("A picture is needed");
    stored[0].framing = "unchanged";
    renderPanel(<Pictures id={rice.id} />, { permissions: ["catalog.read"] });
    const list = await screen.findByRole("list", { name: "Pictures of 1 kg" });
    expect(
      within(list).getByText("Not trimmed: no plain white ground"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: /Keep as uploaded/ }),
    ).not.toBeInTheDocument();
  });
});

describe("the pictures of a product that does not exist yet", () => {
  const field = (name: string) => {
    const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
    if (!found) throw new Error(`No field "${name}" on the page`);
    return found;
  };

  it("passes the tick of each pack-size row on to the upload of that pack size", async () => {
    installUpload("works");
    const { user } = renderPanel(<ProductNewView readSize={readSize} />, {
      path: "/catalogue/products/new",
    });
    await screen.findByText("Create product", { selector: "button" });
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    await user.type(field("name.en"), "Horse Gram");
    const select = document.querySelector<HTMLSelectElement>(
      '[name="categoryId"]',
    );
    const option = select?.options[1];
    if (!select || !option) throw new Error("No category to choose");
    await user.selectOptions(select, option.value);
    await user.type(field("variants.0.packSize.value"), "500");
    await user.type(field("variants.0.regularPrice"), "3.49");
    await user.type(field("vatRate"), "7");
    await user.click(screen.getByRole("button", { name: "Add a pack size" }));
    await user.type(field("variants.1.packSize.value"), "100");
    await user.type(field("variants.1.regularPrice"), "0.99");

    const large = screen.getByRole("checkbox", {
      name: "Keep as uploaded for 500 g",
    });
    expect(large).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Keep as uploaded for 100 g" }),
    ).not.toBeChecked();
    await user.click(large);
    await user.upload(
      screen.getByLabelText("Choose pictures for 500 g"),
      samplePicture("large.png"),
    );
    await user.upload(
      screen.getByLabelText("Choose pictures for 100 g"),
      samplePicture("small.png"),
    );
    expect(writes()).toEqual([]);

    await user.click(
      screen.getByText("Create product", { selector: "button" }),
    );
    const created = await waitFor(() => {
      const match = /^\/catalogue\/products\/([0-9a-f]{24})$/.exec(
        testNavigation.history.at(-1) ?? "",
      );
      if (!match?.[1]) throw new Error("Not on a product page yet");
      return match[1];
    });
    const bySize = (label: string) => {
      const found = api.mock
        .db()
        .products.find((entry) => entry.id === created)
        ?.variants.find((entry) => entry.packSize.label === label);
      if (!found) throw new Error(`No pack size ${label}`);
      return found;
    };
    await waitFor(() =>
      expect(writes()).toEqual([
        "POST /v1/admin/products",
        `POST /v1/admin/products/${created}/variants/${bySize("500 g").id}/images?keepAsUploaded=true`,
        `POST /v1/admin/products/${created}/variants/${bySize("100 g").id}/images`,
      ]),
    );
    expect(bySize("500 g").images.map((image) => image.framing)).toEqual([
      "kept",
    ]);
    expect(bySize("100 g").images.map((image) => image.framing)).toEqual([
      "normalised",
    ]);
  });
});

describe("the gallery of a wholesale product", () => {
  function WholesalePictures({ id }: { id: string }) {
    const loaded = useWholesaleProduct(id).data;
    return loaded ? (
      <ImageManager
        product={loaded}
        target={wholesaleImages(loaded.id)}
        readSize={readSize}
      />
    ) : null;
  }

  it("has no box, no dialog and no note: its pictures are stored as uploaded", async () => {
    installUpload("works");
    const wholesale = (
      await api.request<PageResult<WholesaleProductSummary>>(
        "GET",
        "/v1/admin/wholesale/products?limit=100&sort=name",
      )
    ).items;
    const stored = api.mock
      .db()
      .wholesaleProducts.find((entry) => entry.images.length > 0);
    if (!stored) throw new Error("No wholesale product with a picture");
    expect(wholesale.some((entry) => entry.id === stored.id)).toBe(true);
    const imageId = stored.images[0]?.id;
    api.calls.length = 0;

    const { user } = renderPanel(<WholesalePictures id={stored.id} />);
    await screen.findByRole("button", { name: "Actions for picture 1" });
    expect(
      screen.queryByRole("checkbox", { name: /Keep as uploaded/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Kept as uploaded|Not trimmed/)).toBeNull();

    // "Replace the file" opens the file chooser at once, as before.
    await openMenu(user, "picture 1", "Replace the file");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.upload(
      screen.getByLabelText("Choose the new file for the picture"),
      samplePicture("new.png"),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        `PUT /v1/admin/wholesale/products/${stored.id}/images/${imageId}`,
      ]),
    );
    expect(stored.images[0]).not.toHaveProperty("framing");
  });
});
