"use client";

import {
  ArrowDown,
  ArrowUp,
  Ellipsis,
  PencilLine,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useFieldArray } from "react-hook-form";
import { ActionButton } from "@/components/domain/permission";
import {
  BilingualField,
  SwitchField,
  UnsavedGuard,
} from "@/components/form/fields";
import {
  FormError,
  SelectField,
  TextField,
  fieldMessage,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import { Alert, Card, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import {
  FOOTER_RULES,
  type CompanySettings,
  type FooterSettings,
  type SocialLink,
  type SocialNetwork,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";
import { moveItem } from "@/features/catalogue/category-tree";
import {
  DragHandle,
  SortableList,
  useSortableEntry,
} from "@/features/catalogue/sortable";
import { MAX_ADDRESS_LINES } from "./company-section";
import {
  CONTACT_ALIASES,
  NETWORK_LABEL,
  contactDefaults,
  contactSchema,
  freeNetworks,
  inOrder,
  linkSchema,
  toContactInput,
  withLink,
  withoutLink,
  type LinkFormValues,
} from "./footer-schema";
import {
  useFollowSaved,
  useSaveFooterContact,
  useSaveSocialLinks,
} from "./queries";
import { SettingsFormCard } from "./settings-card";
import { useCurrentSettings } from "./settings-frame";

// The footer of the shop (docs/reference/backend/footer.md): the social
// media links, saved as a whole list with every change, and the company
// and contact information, saved with its button. Reading needs
// `settings.read`, every change `settings.manage`.

/** The sentence of the brief: what the shop does with a link that is off. */
const ONLY_ACTIVE = "Only active links are shown on the website.";

// --- Social media links -----------------------------------------------------------

/** What the link dialog is open for: a new link, or the one of a site. */
type LinkEdit = { mode: "new" } | { mode: "edit"; network: SocialNetwork };

/**
 * The API names a link by its place: `socialLinks.2.url`. Only the place
 * of the link in the dialog belongs to its fields; a refusal of another
 * link of the list is shown under the form.
 */
function linkAliases(place: number): Record<string, string> {
  return Object.fromEntries(
    (["network", "url", "isActive"] as const).map((field) => [
      `socialLinks.${place}.${field}`,
      field,
    ]),
  );
}

function LinkForm({
  link,
  links,
  onClose,
}: {
  /** The link being changed; `null` for a new one. */
  link: SocialLink | null;
  /** The list as it stands: the request carries all of it. */
  links: readonly SocialLink[];
  onClose: () => void;
}) {
  const save = useSaveSocialLinks();
  const free = freeNetworks(links);
  const defaults: LinkFormValues = link ?? {
    network: free[0] ?? "instagram",
    url: "",
    isActive: true,
  };
  const form = useZodForm(linkSchema, { defaultValues: defaults });
  // A changed link keeps its place; a new one goes last.
  const place = link
    ? links.findIndex((entry) => entry.network === link.network)
    : links.length;
  const aliases = useMemo(() => linkAliases(place), [place]);
  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values) => {
      await save.mutateAsync(withLink(links, values));
      const name = NETWORK_LABEL[values.network];
      notify.success(
        link ? `${name} link saved` : `${name} link added`,
        values.isActive ? undefined : `It is not active: ${ONLY_ACTIVE}`,
      );
      onClose();
    },
    { aliases },
  );
  const name = link ? NETWORK_LABEL[link.network] : null;

  return (
    <form
      onSubmit={(event) => {
        event.stopPropagation();
        void onSubmit(event);
      }}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogHeader
        title={name ? `${name} link` : "Add link"}
        description={
          name
            ? "The address of the profile, and whether the shop shows its button."
            : "A profile of the shop on another site. It is added last in the order."
        }
      />
      <DialogBody className="flex flex-col gap-4">
        {link ? (
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-13 font-medium text-ink">Site</span>
            <span className="flex h-ctl items-center text-sm text-ink">
              {name}
            </span>
          </div>
        ) : (
          <SelectField
            form={form}
            name="network"
            label="Site"
            required
            hint="Each site has one link. The sites that have one already are not offered."
          >
            {free.map((network) => (
              <option key={network} value={network}>
                {NETWORK_LABEL[network]}
              </option>
            ))}
          </SelectField>
        )}
        <TextField
          form={form}
          name="url"
          label="Address"
          required
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          maxLength={FOOTER_RULES.urlMaxLength}
          placeholder="https://"
          hint="The full address of the profile, beginning with https://."
        />
        <SwitchField
          form={form}
          name="isActive"
          label="Active"
          hint={ONLY_ACTIVE}
        />
        <FormError state={state} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" size="lg" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="lg" loading={pending}>
          {link ? "Save the link" : "Add the link"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function LinkDialog({
  edit,
  links,
  onClose,
}: {
  /** `null` closes the dialog. */
  edit: LinkEdit | null;
  links: readonly SocialLink[];
  onClose: () => void;
}) {
  // The form stays while the dialog fades out.
  const [shown, setShown] = useState<LinkEdit | null>(edit);
  if (edit && edit !== shown) setShown(edit);
  const link =
    shown?.mode === "edit"
      ? (links.find((entry) => entry.network === shown.network) ?? null)
      : null;

  return (
    <Dialog
      open={edit !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="md">
        {shown?.mode === "new" ? (
          <LinkForm key="new" link={null} links={links} onClose={onClose} />
        ) : link ? (
          <LinkForm
            key={link.network}
            link={link}
            links={links}
            onClose={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface LinkActions {
  manage: boolean;
  /** A save is on its way: the next change waits for its answer. */
  busy: boolean;
  edit: (link: SocialLink) => void;
  setActive: (link: SocialLink, active: boolean) => void;
  remove: (link: SocialLink) => void;
  reorder: (networks: string[]) => void;
}

const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_auto_2rem] items-center gap-x-3 sm:grid-cols-[minmax(0,1fr)_7rem_2rem]";

function LinkRow({
  link,
  index,
  ids,
  actions,
}: {
  link: SocialLink;
  index: number;
  ids: string[];
  actions: LinkActions;
}) {
  const { setNode, style, dragging, setHandle, handleProps } = useSortableEntry(
    link.network,
  );
  const { manage, busy } = actions;
  const name = NETWORK_LABEL[link.network];

  return (
    <li
      ref={setNode}
      style={style}
      className={cn(
        "border-t border-line first:border-t-0",
        dragging && "relative z-10 rounded-md bg-surface shadow-pop",
      )}
    >
      <div className={cn(COLUMNS, "py-2 pr-2 pl-1.5")}>
        <div className="flex min-w-0 items-center gap-2">
          <DragHandle
            setHandle={setHandle}
            handleProps={handleProps}
            label={`Move ${name}, place ${index + 1} of ${ids.length}`}
            disabled={!manage || ids.length < 2 || busy}
          />
          <div className="flex min-w-0 flex-col">
            <span
              className={cn(
                "text-sm font-semibold",
                link.isActive ? "text-ink" : "text-ink-muted",
              )}
            >
              {name}
            </span>
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer noopener"
              className="truncate rounded-xs text-13 text-link hover:underline"
            >
              {link.url}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        </div>

        <label className="flex items-center gap-2 text-13 text-ink-muted">
          <Switch
            checked={link.isActive}
            disabled={!manage || busy}
            aria-label={`${name} is active`}
            onCheckedChange={(active) => actions.setActive(link, active)}
          />
          <span className="hidden sm:inline" aria-hidden="true">
            {link.isActive ? "Active" : "Not active"}
          </span>
        </label>

        {manage ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Actions for ${name}`}
                disabled={busy}
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => actions.edit(link)}>
                <PencilLine />
                Edit
              </DropdownMenuItem>
              {ids.length > 1 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={index === 0}
                    onSelect={() =>
                      actions.reorder(moveItem(ids, index, index - 1))
                    }
                  >
                    <ArrowUp />
                    Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={index === ids.length - 1}
                    onSelect={() =>
                      actions.reorder(moveItem(ids, index, index + 1))
                    }
                  >
                    <ArrowDown />
                    Move down
                  </DropdownMenuItem>
                </>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem danger onSelect={() => actions.remove(link)}>
                <Trash2 />
                Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span />
        )}
      </div>
    </li>
  );
}

/**
 * The profiles of the shop on other sites, in the order of the buttons in
 * its footer. Adding, changing, removing, moving and switching a link all
 * send the whole list (`PUT /settings/footer` with `{ socialLinks }`).
 */
function SocialLinksCard({ links }: { links: SocialLink[] }) {
  const manage = useCan()("settings.manage");
  const save = useSaveSocialLinks();
  const [edit, setEdit] = useState<LinkEdit | null>(null);
  const [removing, setRemoving] = useState<SocialLink | null>(null);
  const ids = links.map((link) => link.network as string);
  const free = freeNetworks(links);
  const active = links.filter((link) => link.isActive).length;

  /** Sends the whole list; a refusal is said once, and the list is put back. */
  async function send(next: SocialLink[], done?: () => void): Promise<void> {
    try {
      await save.mutateAsync(next);
      done?.();
    } catch (error) {
      notify.error(error);
    }
  }

  const actions: LinkActions = {
    manage,
    busy: save.isPending,
    edit: (link) => setEdit({ mode: "edit", network: link.network }),
    setActive: (link, isActive) =>
      void send(withLink(links, { ...link, isActive }), () =>
        notify.success(
          `${NETWORK_LABEL[link.network]} link ${isActive ? "switched on" : "switched off"}`,
          isActive
            ? "The website shows its button."
            : "The website no longer shows its button.",
        ),
      ),
    remove: setRemoving,
    reorder: (networks) => void send(inOrder(links, networks)),
  };

  return (
    <>
      <Card aria-label="Social media links">
        <CardHeader
          title="Social media links"
          description={`The profiles of the shop on other sites, in the order of the buttons in its footer. ${ONLY_ACTIVE}`}
          actions={
            <ActionButton
              permission="settings.manage"
              icon={<Plus />}
              blocked={
                free.length === 0
                  ? "Every site has its link already. Edit one, or remove it first."
                  : null
              }
              onClick={() => setEdit({ mode: "new" })}
            >
              Add link
            </ActionButton>
          }
        />
        {links.length === 0 ? (
          <p className="px-4 py-6 text-center text-13 text-ink-muted sm:px-5">
            No link yet. The footer of the shop shows no row of buttons.
          </p>
        ) : (
          <>
            <div
              aria-hidden="true"
              className={cn(
                COLUMNS,
                "border-b border-line bg-sunken py-2 pr-2 pl-3.5 text-xs font-semibold text-ink-muted",
              )}
            >
              <span>Site and address</span>
              <span>Active</span>
              <span />
            </div>
            <SortableList
              ids={ids}
              labelOf={(id) => NETWORK_LABEL[id as SocialNetwork] ?? "the link"}
              layout="list"
              disabled={!manage || ids.length < 2 || save.isPending}
              onReorder={actions.reorder}
            >
              <ul aria-label="Social media links in display order">
                {links.map((link, index) => (
                  <LinkRow
                    key={link.network}
                    link={link}
                    index={index}
                    ids={ids}
                    actions={actions}
                  />
                ))}
              </ul>
            </SortableList>
          </>
        )}
        <p className="border-t border-line px-4 py-3 text-13 text-ink-subtle sm:px-5">
          {links.length === 0
            ? "The sites are Instagram, Facebook, X (Twitter) and Reddit."
            : `${plural(links.length, "link")}, ${active === 0 ? "none" : active} active. ${
                manage
                  ? "Drag a link by its handle to change the order, or focus the handle and use Space and the arrow keys. Every change is saved at once."
                  : "The order here is the order of the buttons. Your role can read the settings, not change them."
              }`}
        </p>
      </Card>

      <LinkDialog edit={edit} links={links} onClose={() => setEdit(null)} />

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={`Remove the ${removing ? NETWORK_LABEL[removing.network] : ""} link?`}
        description="The link leaves the list, and its address is not kept. To hide the button for a while, switch the link off instead."
        facts={removing ? [{ label: "Address", value: removing.url }] : []}
        confirmLabel="Remove the link"
        cancelLabel="Keep it"
        tone="danger"
        onConfirm={async () => {
          if (!removing) return;
          await save.mutateAsync(withoutLink(links, removing.network));
          notify.success(`${NETWORK_LABEL[removing.network]} link removed`);
        }}
      />
    </>
  );
}

// --- Company and contact information ----------------------------------------------

/**
 * The name, email address, phone number and address of the company, and
 * the opening times. The first four are the company details themselves
 * (the Company tab shows the same record); the save leaves the links out.
 */
function ContactForm({
  company,
  footer,
}: {
  company: CompanySettings;
  footer: FooterSettings;
}) {
  const manage = useCan()("settings.manage");
  const defaults = contactDefaults(company, footer);
  const form = useZodForm(contactSchema, { defaultValues: defaults });
  useFollowSaved(form, defaults);
  const lines = useFieldArray({
    control: form.control,
    name: "company.addressLines",
  });
  const save = useSaveFooterContact();
  const addressId = useId();

  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values) => {
      const saved = await save.mutateAsync(toContactInput(values));
      form.reset(contactDefaults(saved.company, saved.footer));
      notify.success(
        "Company and contact information saved",
        "New invoices and emails name the same company details.",
      );
    },
    { aliases: CONTACT_ALIASES },
  );

  return (
    <SettingsFormCard
      title="Company and contact information"
      description="What the footer of the shop says about the company: who it is, how to reach it, and when."
      onSubmit={onSubmit}
      state={state}
      pending={pending}
      dirty={form.formState.isDirty}
      saveLabel="Save the contact information"
    >
      <UnsavedGuard when={form.formState.isDirty} />

      <Alert tone="info">
        These are your company details. They are also printed on new invoices
        and shown in emails.
      </Alert>

      <TextField
        form={form}
        name="company.name"
        label="Company name"
        required
        maxLength={120}
        autoComplete="organization"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          form={form}
          name="company.email"
          label="Email address"
          required
          type="email"
          inputMode="email"
          autoComplete="off"
        />
        <TextField
          form={form}
          name="company.phone"
          label="Phone number"
          optional
          maxLength={40}
          inputMode="tel"
          autoComplete="off"
          hint="As it is printed. Empty: the company states none."
        />
      </div>
      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className="float-left text-13 font-medium text-ink">
          Address
          <span aria-hidden="true" className="ml-0.5 text-danger-fg">
            *
          </span>
        </legend>
        <div className="flex flex-col gap-2">
          {lines.fields.map((line, index) => {
            const error = fieldMessage(
              form,
              `company.addressLines.${index}.value`,
            );
            const errorId = `${addressId}-${index}-error`;
            return (
              <div key={line.id} className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={`Address line ${index + 1}`}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : `${addressId}-hint`}
                    placeholder={
                      index === 0
                        ? "Street and number"
                        : index === 1
                          ? "Postcode and city"
                          : undefined
                    }
                    autoComplete="off"
                    maxLength={120}
                    {...form.register(`company.addressLines.${index}.value`)}
                  />
                  {manage ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove address line ${index + 1}`}
                      disabled={lines.fields.length <= 1}
                      onClick={() => lines.remove(index)}
                    >
                      <X />
                    </Button>
                  ) : null}
                </div>
                {error ? (
                  <p id={errorId} className="text-13 text-danger-fg">
                    {error}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p id={`${addressId}-hint`} className="text-13 text-ink-subtle">
            1 to {MAX_ADDRESS_LINES} lines: street, postcode and city, without
            the country.
          </p>
          {manage && lines.fields.length < MAX_ADDRESS_LINES ? (
            <Button
              variant="ghost"
              size="sm"
              icon={<Plus />}
              onClick={() => lines.append({ value: "" })}
            >
              Add a line
            </Button>
          ) : null}
        </div>
      </fieldset>

      <section className="flex flex-col gap-4 border-t border-line pt-5">
        <div>
          <h3 className="text-sm font-semibold text-ink">Opening times</h3>
          <p className="text-13 text-ink-muted">
            Two short texts, worded as customers are to read them. The shop
            shows them in one row.
          </p>
        </div>
        <BilingualField
          form={form}
          name="openingDays"
          label="Opening days"
          maxLength={FOOTER_RULES.textMaxLength}
          placeholder={{ en: "Monday to Friday", de: "Montag bis Freitag" }}
          hint="German is optional: it falls back to English. Both empty: the shop states no opening days."
        />
        <BilingualField
          form={form}
          name="openingHours"
          label="Opening hours"
          maxLength={FOOTER_RULES.textMaxLength}
          placeholder={{ en: "9:00 to 17:00", de: "9:00 bis 17:00 Uhr" }}
          hint="German is optional: it falls back to English. Both empty: the shop states no opening hours."
        />
      </section>
    </SettingsFormCard>
  );
}

/** Two parts of one call: the links save themselves, the contact card has its button. */
export function FooterSection() {
  const settings = useCurrentSettings();
  if (!settings) return null;
  if (!settings.footer) {
    return (
      <Alert tone="info" title="The footer settings are not available">
        The API this panel talks to does not answer them yet.
      </Alert>
    );
  }
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <SocialLinksCard links={settings.footer.socialLinks} />
      <ContactForm company={settings.company} footer={settings.footer} />
    </div>
  );
}
