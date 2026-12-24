// @vitest-environment jsdom
import { screen, waitFor, within, configure } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  FooterResult,
  Settings,
  SocialLink,
  SocialNetwork,
} from "@/lib/api/types";
import { installTestApi, type TestApi } from "@/test/api";
import { renderPanel } from "@/test/render";
import { CompanySection } from "./company-section";
import {
  NETWORK_LABEL,
  contactDefaults,
  contactSchema,
  freeNetworks,
  inOrder,
  linkSchema,
  networkNames,
  toContactInput,
  withLink,
  withoutLink,
} from "./footer-schema";
import { FooterSection } from "./footer-section";
import { SettingsFrame } from "./settings-frame";

// The machine may be busy with other work: a slow answer is not a wrong one.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });

const FOOTER = "/v1/admin/settings/footer";
const ONLY_ACTIVE = "Only active links are shown on the website.";

let api: TestApi;
/** The links of the demo data, as the API has them before a test. */
let links: SocialLink[];

beforeEach(async () => {
  api = installTestApi();
  await api.signIn();
  links = api.mock
    .db()
    .settings.footer.socialLinks.map((link) => ({ ...link }));
});

const writes = () => api.calls.filter((call) => call.method !== "GET");
const stored = () => api.mock.db().settings;
const link = (network: SocialNetwork) =>
  links.find((entry) => entry.network === network)!;

type User = ReturnType<typeof renderPanel>["user"];

function renderFooter(permissions?: string[], section?: ReactElement) {
  return renderPanel(
    <SettingsFrame>{section ?? <FooterSection />}</SettingsFrame>,
    { path: "/settings/footer", permissions },
  );
}

const rows = async () =>
  within(
    await screen.findByRole("list", {
      name: "Social media links in display order",
    }),
  ).getAllByRole("listitem");

async function actionsFor(user: User, name: string, action: string) {
  await user.click(
    await screen.findByRole("button", { name: `Actions for ${name}` }),
  );
  await user.click(await screen.findByRole("menuitem", { name: action }));
}

function field<T extends HTMLElement = HTMLInputElement>(name: string): T {
  const found = document.querySelector<T>(`[name="${name}"]`);
  if (!found) throw new Error(`No field "${name}" on the page`);
  return found;
}

describe("the social media links", () => {
  it("lists every link in display order with its site, address and switch", async () => {
    renderFooter();
    const items = await rows();
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining("Instagram"),
      expect.stringContaining("Facebook"),
      expect.stringContaining("X (Twitter)"),
      expect.stringContaining("Reddit"),
    ]);
    expect(
      within(items[0]!).getByRole("link", {
        name: /^https:\/\/www\.instagram\.com\/radhefoods\.de\//,
      }),
    ).toHaveAttribute("href", link("instagram").url);
    expect(
      within(items[2]!).getByRole("switch", { name: "X (Twitter) is active" }),
    ).toBeChecked();
    const card = screen.getByRole("region", { name: "Social media links" });
    expect(card).toHaveTextContent(ONLY_ACTIVE);
    expect(card).toHaveTextContent("4 links, 4 active.");
    // YouTube has no link from the start: it is the one to add.
    expect(screen.getByRole("button", { name: "Add link" })).toBeEnabled();
    expect(writes()).toEqual([]);
  });

  it("adds YouTube as the fifth link, and then has no site left to add", async () => {
    const { user } = renderFooter();
    await rows();
    await user.click(screen.getByRole("button", { name: "Add link" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      [...field<HTMLSelectElement>("network").options].map(
        (option) => option.text,
      ),
    ).toEqual(["YouTube"]);
    await user.type(field("url"), "https://www.youtube.com/@radhefoods");
    await user.click(
      within(dialog).getByRole("button", { name: "Add the link" }),
    );
    const youtube = {
      network: "youtube",
      url: "https://www.youtube.com/@radhefoods",
      isActive: true,
    };
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: FOOTER,
          body: { socialLinks: [...links, youtube] },
        },
      ]),
    );
    expect(await screen.findByText("YouTube link added")).toBeInTheDocument();
    const items = await rows();
    expect(items).toHaveLength(5);
    expect(items[4]).toHaveTextContent("YouTube");
    expect(
      within(items[4]!).getByRole("switch", { name: "YouTube is active" }),
    ).toBeChecked();
    expect(stored().footer.socialLinks).toEqual([...links, youtube]);
    expect(
      screen.getByRole("region", { name: "Social media links" }),
    ).toHaveTextContent("5 links, 5 active.");

    // Every site has its link: there is none to add.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Add link" })).toBeDisabled(),
    );
    expect(
      screen.getByLabelText(
        "Every site has its link already. Edit one, or remove it first.",
      ),
    ).toBeInTheDocument();
  });

  it("switches a link off and on with the whole list", async () => {
    const { user } = renderFooter();
    await rows();
    await user.click(
      screen.getByRole("switch", { name: "X (Twitter) is active" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: FOOTER,
          body: {
            socialLinks: links.map((entry) =>
              entry.network === "x" ? { ...entry, isActive: false } : entry,
            ),
          },
        },
      ]),
    );
    expect(
      await screen.findByText("X (Twitter) link switched off"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "X (Twitter) is active" }),
      ).not.toBeChecked(),
    );
    expect((await rows())[2]).toHaveTextContent("Not active");
    expect(
      screen.getByRole("region", { name: "Social media links" }),
    ).toHaveTextContent("4 links, 3 active.");
    // Nothing else of the footer or the company was sent or changed.
    expect(stored().footer.openingDays).toEqual({
      en: "Monday to Friday",
      de: "Montag bis Freitag",
    });

    api.calls.length = 0;
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "X (Twitter) is active" }),
      ).toBeEnabled(),
    );
    await user.click(
      screen.getByRole("switch", { name: "X (Twitter) is active" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        { method: "PUT", path: FOOTER, body: { socialLinks: links } },
      ]),
    );
  });

  it("moves a link and sends the whole list in the new order", async () => {
    const { user } = renderFooter();
    await rows();
    await actionsFor(user, "Instagram", "Move down");
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: FOOTER,
          body: {
            socialLinks: [
              link("facebook"),
              link("instagram"),
              link("x"),
              link("reddit"),
            ],
          },
        },
      ]),
    );
    const items = await rows();
    expect(items[0]).toHaveTextContent("Facebook");
    expect(items[1]).toHaveTextContent("Instagram");
    expect(stored().footer.socialLinks.map((entry) => entry.network)).toEqual([
      "facebook",
      "instagram",
      "x",
      "reddit",
    ]);
    // The handles take the keyboard, as the sections of the homepage do.
    expect(
      screen.getByRole("button", { name: "Move Facebook, place 1 of 4" }),
    ).toBeInTheDocument();
  });

  it("removes a link only after a confirmation, and offers its site again", async () => {
    const { user } = renderFooter();
    await rows();
    await actionsFor(user, "Reddit", "Remove");
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent("Remove the Reddit link?");
    expect(confirm).toHaveTextContent(link("reddit").url);
    expect(writes()).toEqual([]);
    await user.click(
      within(confirm).getByRole("button", { name: "Remove the link" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: FOOTER,
          body: {
            socialLinks: [link("instagram"), link("facebook"), link("x")],
          },
        },
      ]),
    );
    await waitFor(async () => expect(await rows()).toHaveLength(3));

    // "Add link" offers the sites that are not in the list, and no other.
    api.calls.length = 0;
    const add = screen.getByRole("button", { name: "Add link" });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    const dialog = await screen.findByRole("dialog");
    expect(
      [...field<HTMLSelectElement>("network").options].map(
        (option) => option.text,
      ),
    ).toEqual(["Reddit", "YouTube"]);
    expect(field<HTMLSelectElement>("network")).toHaveValue("reddit");
    expect(
      within(dialog).getByRole("switch", { name: "Active" }),
    ).toBeChecked();
    await user.type(field("url"), "https://www.reddit.com/r/radhefoods/");
    await user.click(
      within(dialog).getByRole("button", { name: "Add the link" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: FOOTER,
          body: {
            socialLinks: [
              link("instagram"),
              link("facebook"),
              link("x"),
              {
                network: "reddit",
                url: "https://www.reddit.com/r/radhefoods/",
                isActive: true,
              },
            ],
          },
        },
      ]),
    );
    expect(await screen.findByText("Reddit link added")).toBeInTheDocument();
    expect((await rows())[3]).toHaveTextContent(
      "https://www.reddit.com/r/radhefoods/",
    );
  });

  it("keeps a link when the admin decides against removing it", async () => {
    const { user } = renderFooter();
    await rows();
    await actionsFor(user, "Facebook", "Remove");
    const confirm = await screen.findByRole("alertdialog");
    await user.click(within(confirm).getByRole("button", { name: "Keep it" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(await rows()).toHaveLength(4);
    expect(writes()).toEqual([]);
  });

  it("changes the address of a link, and refuses one that is not https before sending", async () => {
    const { user } = renderFooter();
    await rows();
    await actionsFor(user, "Facebook", "Edit");
    const dialog = await screen.findByRole("dialog");
    // The site of a link is fixed: one link per site.
    expect(document.querySelector('[name="network"]')).toBeNull();
    expect(field("url")).toHaveValue(link("facebook").url);

    const save = within(dialog).getByRole("button", { name: "Save the link" });
    for (const address of [
      "http://www.facebook.com/radhefoods",
      "www.facebook.com/radhefoods",
      "https://www.facebook.com/radhe foods",
    ]) {
      await user.clear(field("url"));
      await user.type(field("url"), address);
      await user.click(save);
      expect(
        await within(dialog).findByText(
          "The address must begin with https:// and have no spaces.",
        ),
      ).toBeInTheDocument();
    }
    await user.clear(field("url"));
    await user.click(save);
    expect(
      await within(dialog).findByText("Enter the address of the profile."),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.type(field("url"), "https://www.facebook.com/radhefoods");
    await user.click(within(dialog).getByRole("switch", { name: "Active" }));
    await user.click(save);
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: FOOTER,
          body: {
            socialLinks: links.map((entry) =>
              entry.network === "facebook"
                ? {
                    network: "facebook",
                    url: "https://www.facebook.com/radhefoods",
                    isActive: false,
                  }
                : entry,
            ),
          },
        },
      ]),
    );
    expect(await screen.findByText("Facebook link saved")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Its place in the order is kept.
    expect((await rows())[1]).toHaveTextContent(
      "https://www.facebook.com/radhefoods",
    );
  });

  it("puts the list back and says so when the API refuses it", async () => {
    // An address the API no longer takes, stored before the rule existed.
    stored().footer.socialLinks[0]!.url = "http://old.example/radhefoods";
    const { user } = renderFooter();
    await rows();
    await user.click(screen.getByRole("switch", { name: "Reddit is active" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(
      await screen.findByText(
        "Some values are not valid. Check the marked fields.",
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "Reddit is active" }),
      ).toBeChecked(),
    );
    expect(stored().footer.socialLinks[3]!.isActive).toBe(true);
  });

  it("shows the API's refusal of another link under the form, not at the address of this one", async () => {
    stored().footer.socialLinks[0]!.url = "http://old.example/radhefoods";
    const { user } = renderFooter();
    await rows();
    await actionsFor(user, "Reddit", "Edit");
    const dialog = await screen.findByRole("dialog");
    await user.clear(field("url"));
    await user.type(field("url"), "https://www.reddit.com/r/radhefoods/");
    await user.click(
      within(dialog).getByRole("button", { name: "Save the link" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "socialLinks.0.url",
    );
    expect(field("url")).not.toBeInvalid();
    // The dialog stays open with what was typed.
    expect(field("url")).toHaveValue("https://www.reddit.com/r/radhefoods/");
  });

  it("says that the footer shows no buttons while there is no link", async () => {
    stored().footer.socialLinks = [];
    renderFooter();
    expect(
      await screen.findByText(
        "No link yet. The footer of the shop shows no row of buttons.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add link" })).toBeEnabled();
  });
});

describe("the company and contact information", () => {
  it("fills the fields from the company details and the footer, with the note", async () => {
    renderFooter();
    await rows();
    expect(field("company.name")).toHaveValue("Radhe Foods");
    expect(field("company.email")).toHaveValue("billing@radhefoods.de");
    expect(field("company.phone")).toHaveValue("+49 69 1234567");
    expect(screen.getByRole("textbox", { name: "Address line 1" })).toHaveValue(
      "Hanauer Landstraße 120",
    );
    expect(screen.getByRole("textbox", { name: "Address line 2" })).toHaveValue(
      "60314 Frankfurt am Main",
    );
    expect(field("openingDays.en")).toHaveValue("Monday to Friday");
    expect(field("openingDays.de")).toHaveValue("Montag bis Freitag");
    expect(field("openingHours.en")).toHaveValue("9:00 to 17:00");
    expect(field("openingHours.de")).toHaveValue("9:00 bis 17:00 Uhr");
    expect(
      screen.getByText(
        "These are your company details. They are also printed on new invoices and shown in emails.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/street, postcode and city, without\s+the country/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Save the contact information" }),
    ).toBeDisabled();
  });

  it("saves the four company fields and the opening times, and nothing else", async () => {
    const { user } = renderFooter();
    await rows();
    await user.clear(field("company.name"));
    await user.type(field("company.name"), "Radhe Foods GmbH");
    await user.clear(field("company.phone"));
    await user.clear(field("openingDays.en"));
    await user.type(field("openingDays.en"), "Monday to Saturday");
    await user.clear(field("openingDays.de"));
    await user.clear(field("openingHours.en"));
    await user.clear(field("openingHours.de"));
    await user.click(
      screen.getByRole("button", { name: "Save the contact information" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: FOOTER,
          // An emptied phone number and emptied opening hours are `null`;
          // German is left out while there is none. No `socialLinks`.
          body: {
            company: {
              name: "Radhe Foods GmbH",
              email: "billing@radhefoods.de",
              phone: null,
              addressLines: [
                "Hanauer Landstraße 120",
                "60314 Frankfurt am Main",
              ],
            },
            openingDays: { en: "Monday to Saturday" },
            openingHours: null,
          },
        },
      ]),
    );
    expect(
      await screen.findByText("Company and contact information saved"),
    ).toBeInTheDocument();
    // The four fields are the company details; its other fields stay.
    expect(stored().company).toMatchObject({
      name: "Radhe Foods GmbH",
      email: "billing@radhefoods.de",
      addressLines: ["Hanauer Landstraße 120", "60314 Frankfurt am Main"],
      website: "https://www.radhefoods.de",
      vatId: "DE123456789",
      invoiceFooter: "Thank you for shopping with Radhe Foods.",
    });
    expect(stored().company).not.toHaveProperty("phone");
    expect(stored().footer).toEqual({
      socialLinks: links,
      openingDays: { en: "Monday to Saturday", de: null },
      openingHours: null,
    });
    // The form stands on what the API answered.
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save the contact information" }),
      ).toBeDisabled(),
    );
    expect(field("openingDays.de")).toHaveValue("");
  });

  it("shows the saved values on the Company tab: one record, two pages", async () => {
    const { user } = renderFooter(
      undefined,
      <>
        <FooterSection />
        <CompanySection />
      </>,
    );
    await rows();
    // The Company form names its fields without a prefix.
    expect(field("name")).toHaveValue("Radhe Foods");
    await user.clear(field("company.name"));
    await user.type(field("company.name"), "Radhe Foods GmbH");
    await user.clear(field("company.phone"));
    await user.type(field("company.phone"), "+49 155 12345678");
    await user.click(
      screen.getByRole("button", { name: "Save the contact information" }),
    );
    await waitFor(() => expect(field("name")).toHaveValue("Radhe Foods GmbH"));
    expect(field("phone")).toHaveValue("+49 155 12345678");
    expect(field("vatId")).toHaveValue("DE123456789");
  });

  it("names what is missing for invoices from the answer of the save", async () => {
    stored().company = {
      name: "Radhe Foods",
      addressLines: [],
      email: "",
      missingForInvoices: [],
    };
    const { user } = renderFooter();
    expect(
      await screen.findByText("Invoices cannot be issued yet"),
    ).toBeInTheDocument();
    await user.type(
      screen.getByRole("textbox", { name: "Address line 1" }),
      "Hauptstraße 1",
    );
    await user.type(
      screen.getByRole("textbox", { name: "Address line 2" }),
      "67655 Kaiserslautern",
    );
    await user.type(field("company.email"), "info@radhefoods.de");
    await user.click(
      screen.getByRole("button", { name: "Save the contact information" }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toMatchObject({
      company: {
        name: "Radhe Foods",
        email: "info@radhefoods.de",
        phone: null,
        addressLines: ["Hauptstraße 1", "67655 Kaiserslautern"],
      },
    });
    // The address and the email are there now; the VAT id is not this page's.
    await waitFor(() =>
      expect(
        screen
          .getByText("Invoices cannot be issued yet")
          .closest("[role='status']"),
      ).toHaveTextContent("Still missing: a VAT id or a tax number."),
    );
  });

  it("refuses an empty name, no address, a wrong email and German without English, before sending", async () => {
    const { user } = renderFooter();
    await rows();
    await user.clear(field("company.name"));
    await user.clear(field("company.email"));
    await user.type(field("company.email"), "billing");
    await user.clear(screen.getByRole("textbox", { name: "Address line 1" }));
    await user.clear(screen.getByRole("textbox", { name: "Address line 2" }));
    await user.clear(field("openingHours.en"));
    await user.click(
      screen.getByRole("button", { name: "Save the contact information" }),
    );
    expect(
      await screen.findByText("Enter the name of the company."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("This is not an email address."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Enter at least one line of the address."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Enter the opening hours in English too, or empty both.",
      ),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("puts a refusal of the API at its field", async () => {
    const { user } = renderFooter();
    await rows();
    // The API refuses the second address line of this request.
    const real = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === "PUT"
          ? Promise.resolve(
              new Response(
                JSON.stringify({
                  error: {
                    code: "VALIDATION_FAILED",
                    message: "The request contains invalid data.",
                    details: [
                      {
                        field: "company.addressLines.1",
                        problems: ["this line names the country"],
                      },
                      {
                        field: "openingDays.en",
                        problems: ["en must be shorter than 121 characters"],
                      },
                    ],
                  },
                  requestId: "req_test",
                }),
                {
                  status: 400,
                  headers: { "content-type": "application/json" },
                },
              ),
            )
          : real(input, init),
      ),
    );
    await user.type(field("company.phone"), "0");
    await user.click(
      screen.getByRole("button", { name: "Save the contact information" }),
    );
    expect(
      await screen.findByText("This line names the country"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Address line 2" }),
    ).toBeInvalid();
    expect(
      screen.getByText("En must be shorter than 121 characters"),
    ).toBeInTheDocument();
    expect(field("openingDays.en")).toBeInvalid();
    // What was typed stays for the next try.
    expect(field("company.phone")).toHaveValue("+49 69 12345670");
  });
});

describe("the footer settings without the right to change them", () => {
  it("shows both cards, locked", async () => {
    await api.signIn("viewer");
    renderFooter(["settings.read"]);
    const items = await rows();
    expect(items).toHaveLength(4);
    expect(
      screen.getByRole("switch", { name: "Instagram is active" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: /^Actions for/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Move .*, place/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add link" })).toBeDisabled();

    expect(field("company.name")).toBeDisabled();
    expect(field("openingDays.en")).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: /^Remove address line/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Save the contact information" }),
    ).toBeDisabled();
    expect(
      screen.getAllByText(/Your role can read the settings, not change them\./)
        .length,
    ).toBeGreaterThan(0);
    expect(writes()).toEqual([]);
  });

  it("does not ask the API without the right to read the settings", () => {
    renderFooter(["orders.read"]);
    expect(
      screen.getByText("Your role does not open this page"),
    ).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});

describe("the rules of the footer", () => {
  it("adds, replaces, removes and orders the links of a list", () => {
    const [instagram, facebook, x, reddit] = links as [
      SocialLink,
      SocialLink,
      SocialLink,
      SocialLink,
    ];
    expect(freeNetworks(links)).toEqual(["youtube"]);
    const three = withoutLink(links, "facebook");
    expect(three).toEqual([instagram, x, reddit]);
    expect(freeNetworks(three)).toEqual(["facebook", "youtube"]);
    const youtube: SocialLink = {
      network: "youtube",
      url: "https://www.youtube.com/@radhefoods",
      isActive: true,
    };
    expect(freeNetworks(withLink(links, youtube))).toEqual([]);
    expect(NETWORK_LABEL.youtube).toBe("YouTube");
    expect(networkNames()).toBe(
      "Instagram, Facebook, X (Twitter), Reddit and YouTube",
    );
    // A new link goes last; one of a site in the list keeps its place.
    expect(withLink(three, facebook)).toEqual([instagram, x, reddit, facebook]);
    const off = { ...x, isActive: false };
    expect(withLink(links, off)).toEqual([instagram, facebook, off, reddit]);
    expect(inOrder(links, ["reddit", "x", "facebook", "instagram"])).toEqual([
      reddit,
      x,
      facebook,
      instagram,
    ]);
  });

  it("takes an https address of at most 2000 characters", () => {
    const check = (url: string) =>
      linkSchema.safeParse({ network: "x", url, isActive: true }).success;
    expect(check("https://x.com/radhefoods_de")).toBe(true);
    expect(check("  https://x.com/radhefoods_de  ")).toBe(true);
    expect(check(`https://x.com/${"a".repeat(1986)}`)).toBe(true);
    expect(check(`https://x.com/${"a".repeat(1987)}`)).toBe(false);
    expect(check("http://x.com/radhefoods_de")).toBe(false);
    expect(check("https://")).toBe(false);
    expect(check("")).toBe(false);
    expect(
      linkSchema.safeParse({
        network: "tiktok",
        url: "https://www.tiktok.com/@radhefoods",
        isActive: true,
      }).success,
    ).toBe(false);
  });

  it("sends empty opening texts as null and a German text only when there is one", () => {
    const settings = stored();
    const defaults = contactDefaults(settings.company, {
      ...settings.footer,
      openingDays: { en: "Monday to Friday", de: null },
      openingHours: null,
    });
    expect(defaults.openingDays).toEqual({ en: "Monday to Friday", de: "" });
    expect(defaults.openingHours).toEqual({ en: "", de: "" });
    expect(toContactInput(contactSchema.parse(defaults))).toEqual({
      company: {
        name: "Radhe Foods",
        email: "billing@radhefoods.de",
        phone: "+49 69 1234567",
        addressLines: ["Hanauer Landstraße 120", "60314 Frankfurt am Main"],
      },
      openingDays: { en: "Monday to Friday" },
      openingHours: null,
    });
    expect(
      toContactInput(
        contactSchema.parse({
          ...defaults,
          openingHours: { en: " 9:00 to 17:00 ", de: "9:00 bis 17:00 Uhr" },
        }),
      ).openingHours,
    ).toEqual({ en: "9:00 to 17:00", de: "9:00 bis 17:00 Uhr" });
    expect(
      contactSchema.safeParse({
        ...defaults,
        openingDays: { en: "x".repeat(121), de: "" },
      }).success,
    ).toBe(false);
  });
});

describe("the mock of the footer call", () => {
  const refusal = async (body: unknown) => {
    try {
      await api.request("PUT", FOOTER, body);
    } catch (error) {
      return String(error);
    }
    throw new Error("The call was not refused");
  };

  it("answers the footer with the settings, and its default is what the website showed", async () => {
    const settings = await api.request<Settings>("GET", "/v1/admin/settings");
    expect(settings.footer).toEqual({
      socialLinks: [
        {
          network: "instagram",
          url: "https://www.instagram.com/radhefoods.de/",
          isActive: true,
        },
        {
          network: "facebook",
          url: "https://www.facebook.com/profile.php?id=61594678580069",
          isActive: true,
        },
        { network: "x", url: "https://x.com/radhefoods_de", isActive: true },
        {
          network: "reddit",
          url: "https://www.reddit.com/user/radhefoods/",
          isActive: true,
        },
      ],
      openingDays: { en: "Monday to Friday", de: "Montag bis Freitag" },
      openingHours: { en: "9:00 to 17:00", de: "9:00 bis 17:00 Uhr" },
    });
  });

  it("keeps a part that is left out, and answers the footer with the whole company record", async () => {
    const answer = await api.request<FooterResult>("PUT", FOOTER, {
      openingHours: null,
    });
    expect(answer.footer.socialLinks).toEqual(links);
    expect(answer.footer.openingDays).toEqual({
      en: "Monday to Friday",
      de: "Montag bis Freitag",
    });
    expect(answer.footer.openingHours).toBeNull();
    expect(answer.company).toMatchObject({
      name: "Radhe Foods",
      vatId: "DE123456789",
      missingForInvoices: [],
    });

    // A link without `isActive` is switched on; a list replaces the list.
    const next = await api.request<FooterResult>("PUT", FOOTER, {
      socialLinks: [
        { network: "reddit", url: " https://www.reddit.com/r/x/ " },
      ],
    });
    expect(next.footer.socialLinks).toEqual([
      { network: "reddit", url: "https://www.reddit.com/r/x/", isActive: true },
    ]);
    expect(next.footer.openingHours).toBeNull();

    // YouTube is a fifth site, in the place the list gives it.
    const five = await api.request<FooterResult>("PUT", FOOTER, {
      socialLinks: [
        { network: "youtube", url: "https://www.youtube.com/@radhefoods" },
        ...links,
      ],
    });
    expect(five.footer.socialLinks.map((entry) => entry.network)).toEqual([
      "youtube",
      "instagram",
      "facebook",
      "x",
      "reddit",
    ]);

    // The company part writes the company details and removes an absent phone.
    const company = await api.request<FooterResult>("PUT", FOOTER, {
      company: {
        name: "Radhe Foods GmbH",
        email: "info@radhefoods.de",
        addressLines: ["Hauptstraße 1", "67655 Kaiserslautern"],
      },
    });
    expect(company.company).toMatchObject({
      name: "Radhe Foods GmbH",
      email: "info@radhefoods.de",
      addressLines: ["Hauptstraße 1", "67655 Kaiserslautern"],
      website: "https://www.radhefoods.de",
    });
    expect(company.company).not.toHaveProperty("phone");
    const settings = await api.request<Settings>("GET", "/v1/admin/settings");
    expect(settings.company.name).toBe("Radhe Foods GmbH");
  });

  it("refuses what the API refuses", async () => {
    const instagram = link("instagram");
    for (const body of [
      { socialLinks: [instagram, instagram] },
      { socialLinks: [{ ...instagram, network: "tiktok" }] },
      { socialLinks: [{ ...instagram, url: "http://www.instagram.com/x" }] },
      { socialLinks: [{ network: "instagram", isActive: true }] },
      { openingDays: { en: "", de: "Montag" } },
      { openingDays: { en: "x".repeat(121) } },
      { company: { email: "info@radhefoods.de", addressLines: ["Street 1"] } },
      { company: { name: "Radhe Foods", addressLines: ["Street 1"] } },
      {
        company: {
          name: "Radhe Foods",
          email: "info@radhefoods.de",
          addressLines: [],
        },
      },
      {
        company: {
          name: "R",
          email: "a@b.de",
          addressLines: ["x"],
          vatId: "DE1",
        },
      },
      { links: [] },
    ]) {
      expect(await refusal(body)).toContain("VALIDATION_FAILED");
    }
    expect(stored().footer.socialLinks).toEqual(links);

    await api.signIn("viewer");
    expect(await refusal({ openingHours: null })).toContain(
      "ADMIN_PERMISSION_DENIED",
    );
  });
});
