"use client";

import { Archive, ArchiveRestore, Contact } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { z } from "zod";
import { ActionButton } from "@/components/domain/permission";
import { CheckboxField, UnsavedGuard } from "@/components/form/fields";
import {
  FormError,
  SelectField,
  TextField,
  TextareaField,
  fieldMessage,
  useFollowRecord,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Fact,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { hasErrorCode } from "@/lib/api/errors";
import {
  BILLING_LIMITS,
  LOCALES,
  type BillingContact,
  type BillingContactInput,
  type BillingContactRole,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { billingErrorMessage } from "../error-text";
import { HistoryLink, ReadOnlyNote, RecordState } from "../parts";
import type { BillingRules } from "../rules";
import { useBilling } from "../use-billing";
import {
  useArchiveBillingContact,
  useBillingContact,
  useCreateBillingContact,
  useRestoreBillingContact,
  useUpdateBillingContact,
} from "./queries";

// --- The form ---------------------------------------------------------------------

/** The rules of a contact, as the API checks them (`BILLING_LIMITS.party`). */
function contactSchema(rules: BillingRules, roleRequired: string) {
  const limit = BILLING_LIMITS.party;
  return z
    .object({
      roleCustomer: z.boolean(),
      roleSupplier: z.boolean(),
      name: rules.text(limit.nameMaxLength),
      contactPerson: rules.optionalText(limit.contactPersonMaxLength),
      street: rules.optionalText(limit.streetMaxLength),
      additionalLine: rules.optionalText(limit.additionalLineMaxLength),
      postalCode: rules.optionalText(limit.postalCodeMaxLength),
      city: rules.optionalText(limit.cityMaxLength),
      countryCode: rules.country(),
      email: rules.email(),
      phone: rules.optionalText(limit.phoneMaxLength),
      vatId: rules.optionalText(limit.vatIdMaxLength),
      taxNumber: rules.optionalText(limit.taxNumberMaxLength),
      language: z.enum(["en", "de"]),
      cashAccounting: z.boolean(),
      notes: rules.optionalText(limit.notesMaxLength),
    })
    .superRefine((values, context) => {
      if (!values.roleCustomer && !values.roleSupplier) {
        context.addIssue({
          code: "custom",
          path: ["roleCustomer"],
          message: roleRequired,
        });
      }
    });
}

type ContactSchema = ReturnType<typeof contactSchema>;
type ContactFields = z.input<ContactSchema>;
type ContactValues = z.output<ContactSchema>;

/** What a new contact starts as: a customer in Germany, unless the address asks for a supplier. */
function newContactFields(supplier: boolean): ContactFields {
  return {
    roleCustomer: !supplier,
    roleSupplier: supplier,
    name: "",
    contactPerson: "",
    street: "",
    additionalLine: "",
    postalCode: "",
    city: "",
    countryCode: "DE",
    email: "",
    phone: "",
    vatId: "",
    taxNumber: "",
    language: "de",
    cashAccounting: false,
    notes: "",
  };
}

function contactFields(contact: BillingContact): ContactFields {
  return {
    roleCustomer: contact.roles.includes("customer"),
    roleSupplier: contact.roles.includes("supplier"),
    name: contact.name,
    contactPerson: contact.contactPerson ?? "",
    street: contact.address.street ?? "",
    additionalLine: contact.address.additionalLine ?? "",
    postalCode: contact.address.postalCode ?? "",
    city: contact.address.city ?? "",
    countryCode: contact.address.countryCode,
    email: contact.email ?? "",
    phone: contact.phone ?? "",
    vatId: contact.vatId ?? "",
    taxNumber: contact.taxNumber ?? "",
    language: contact.language,
    cashAccounting: contact.cashAccounting,
    notes: contact.notes ?? "",
  };
}

/**
 * The body of `POST` and `PUT`: the whole contact. An empty field is left
 * out, which the API reads as "not provided". The VAT ID, the tax number
 * and the taxation on payments are those of a supplier: they are fields of
 * the form only while the role is ticked, and are not sent without it.
 */
function toContactInput(values: ContactValues): BillingContactInput {
  const roles: BillingContactRole[] = [];
  if (values.roleCustomer) roles.push("customer");
  if (values.roleSupplier) roles.push("supplier");
  const supplier = values.roleSupplier;
  return {
    roles,
    name: values.name,
    contactPerson: values.contactPerson,
    address: {
      street: values.street,
      additionalLine: values.additionalLine,
      postalCode: values.postalCode,
      city: values.city,
      countryCode: values.countryCode,
    },
    email: values.email,
    phone: values.phone,
    vatId: supplier ? values.vatId : undefined,
    taxNumber: supplier ? values.taxNumber : undefined,
    language: values.language,
    cashAccounting: supplier && values.cashAccounting,
    notes: values.notes,
  };
}

/** The fields of the API's body that the form names differently. */
const FIELD_ALIASES: Record<string, string> = {
  roles: "roleCustomer",
  "address.street": "street",
  "address.additionalLine": "additionalLine",
  "address.postalCode": "postalCode",
  "address.city": "city",
  "address.countryCode": "countryCode",
};

function ContactForm({
  contact,
  supplier = false,
  onCreated,
}: {
  /** Set when an existing contact is changed. */
  contact?: BillingContact;
  /** A new contact starts as a supplier. */
  supplier?: boolean;
  onCreated?: (contact: BillingContact) => void;
}) {
  const { t, manage, rules, language } = useBilling();
  const c = t.contacts;
  const create = useCreateBillingContact();
  const update = useUpdateBillingContact();
  const schema = useMemo(
    () => contactSchema(rules, c.roleRequired),
    [rules, c.roleRequired],
  );
  const form = useZodForm(schema, {
    defaultValues: contact
      ? contactFields(contact)
      : newContactFields(supplier),
  });

  // The contact changed underneath (an archive, another admin): the form
  // follows in every field that was not touched.
  useFollowRecord(form, contact, contactFields);

  const isSupplier = form.watch("roleSupplier");

  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: ContactValues) => {
      try {
        if (contact) {
          const saved = await update.mutateAsync({
            id: contact.id,
            input: toContactInput(values),
          });
          notify.success(c.saved);
          form.reset(contactFields(saved));
          return;
        }
        const created = await create.mutateAsync(toContactInput(values));
        notify.success(c.created(created.name));
        onCreated?.(created);
      } catch (error) {
        // The number has not the form of its country: said at its field.
        if (
          hasErrorCode(error, "BILLING_VAT_ID_INVALID") &&
          error.details?.field === "vatId"
        ) {
          form.setError(
            "vatId",
            { type: "server", message: billingErrorMessage(error, language) },
            { shouldFocus: true },
          );
          return;
        }
        throw error;
      }
    },
    { aliases: FIELD_ALIASES },
  );

  const rolesError = fieldMessage(form, "roleCustomer");
  const rolesId = useId();

  return (
    <form onSubmit={onSubmit} noValidate className="flex min-w-0 flex-col">
      <UnsavedGuard
        when={manage && form.formState.isDirty && !pending}
        text={t.common.leave}
      />
      <Card aria-label={c.formTitle}>
        <CardHeader
          title={contact ? c.formTitle : c.newTitle}
          description={contact ? c.formDescription : c.newDescription}
        />
        <CardBody>
          <fieldset disabled={!manage} className="flex min-w-0 flex-col gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset
                className="flex min-w-0 flex-col gap-2"
                aria-describedby={`${rolesId}-hint`}
              >
                <legend className="mb-1.5 text-13 font-medium text-ink">
                  {c.roles}
                </legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  <CheckboxField
                    form={form}
                    name="roleCustomer"
                    label={t.common.contactRole.customer}
                    disabled={!manage}
                  />
                  <CheckboxField
                    form={form}
                    name="roleSupplier"
                    label={t.common.contactRole.supplier}
                    disabled={!manage}
                  />
                </div>
                {rolesError ? (
                  <p role="alert" className="text-13 text-danger-fg">
                    {rolesError}
                  </p>
                ) : null}
                <p id={`${rolesId}-hint`} className="text-xs text-ink-subtle">
                  {c.rolesHint}
                </p>
              </fieldset>
              <SelectField form={form} name="language" label={c.language}>
                {LOCALES.map((locale) => (
                  <option key={locale} value={locale}>
                    {t.common.documentLanguage[locale]}
                  </option>
                ))}
              </SelectField>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                form={form}
                name="name"
                label={c.name}
                hint={c.nameHint}
                required
                autoComplete="off"
                maxLength={BILLING_LIMITS.party.nameMaxLength}
              />
              <TextField
                form={form}
                name="contactPerson"
                label={c.contactPerson}
                optional
                autoComplete="off"
              />
              <TextField
                form={form}
                name="email"
                type="email"
                label={c.email}
                optional
                autoComplete="off"
              />
              <TextField
                form={form}
                name="phone"
                type="tel"
                label={c.phone}
                optional
                autoComplete="off"
              />
            </div>

            <fieldset className="flex min-w-0 flex-col gap-4">
              <legend className="mb-3 text-sm font-semibold text-ink">
                {c.addressTitle}
              </legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  form={form}
                  name="street"
                  label={c.street}
                  optional
                  autoComplete="off"
                />
                <TextField
                  form={form}
                  name="additionalLine"
                  label={c.additionalLine}
                  optional
                  autoComplete="off"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]">
                <TextField
                  form={form}
                  name="postalCode"
                  label={c.postalCode}
                  optional
                  autoComplete="off"
                />
                <TextField
                  form={form}
                  name="city"
                  label={c.city}
                  optional
                  autoComplete="off"
                />
                <TextField
                  form={form}
                  name="countryCode"
                  label={c.country}
                  hint={t.common.countryHint}
                  required
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={2}
                />
              </div>
            </fieldset>

            {isSupplier ? (
              <fieldset className="flex min-w-0 flex-col gap-4">
                <legend className="mb-3 text-sm font-semibold text-ink">
                  {c.taxTitle}
                </legend>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    form={form}
                    name="vatId"
                    label={c.vatId}
                    hint={c.vatIdHint}
                    optional
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={BILLING_LIMITS.party.vatIdMaxLength}
                  />
                  <TextField
                    form={form}
                    name="taxNumber"
                    label={c.taxNumber}
                    optional
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={BILLING_LIMITS.party.taxNumberMaxLength}
                  />
                </div>
                <CheckboxField
                  form={form}
                  name="cashAccounting"
                  label={c.cashAccounting}
                  hint={c.cashAccountingHint}
                  disabled={!manage}
                />
              </fieldset>
            ) : null}

            <TextareaField
              form={form}
              name="notes"
              label={c.notes}
              hint={c.notesHint}
              optional
              rows={3}
            />
          </fieldset>
          <FormError state={state} className="mt-4" />
        </CardBody>
        <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3 sm:px-5">
          <ActionButton
            permission="billing.manage"
            type="submit"
            variant="primary"
            size="lg"
            loading={pending}
          >
            {contact ? t.common.saveChanges : c.create}
          </ActionButton>
        </div>
      </Card>
    </form>
  );
}

// --- What else belongs to the contact ---------------------------------------------------

function ContactFacts({ contact }: { contact: BillingContact }) {
  const { t, f } = useBilling();
  const c = t.contacts;
  const linkClass =
    "text-13 font-medium text-link underline-offset-2 hover:underline";
  return (
    <Card aria-label={c.factsTitle}>
      <CardHeader title={c.factsTitle} />
      <CardBody className="flex flex-col gap-4">
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={c.createdAt}>{f.dateTime(contact.createdAt)}</Fact>
          <Fact label={c.updatedAt}>{f.dateTime(contact.updatedAt)}</Fact>
        </dl>
        <ul className="flex flex-col gap-1.5 border-t border-line pt-3">
          <li>
            <Link
              href={
                `${routes.billingDocuments}?contactId=${contact.id}` as Route
              }
              className={linkClass}
            >
              {c.documentsOf}
            </Link>
          </li>
          <li>
            <Link
              href={`${routes.billingEntries}?contactId=${contact.id}` as Route}
              className={linkClass}
            >
              {c.entriesOf}
            </Link>
          </li>
        </ul>
      </CardBody>
    </Card>
  );
}

// --- The pages --------------------------------------------------------------------------

/** A new contact: the form; its page opens once it exists. */
export function BillingContactNewView() {
  const { t } = useBilling();
  const router = useRouter();
  const search = useSearchParams();
  const c = t.contacts;
  return (
    <>
      <PageHeader
        back={{ href: routes.billingContacts, label: c.backToList }}
        title={c.newTitle}
      />
      <PageBody>
        <ReadOnlyNote />
        <div className="max-w-4xl">
          <ContactForm
            supplier={search.get("role") === "supplier"}
            onCreated={(created) =>
              router.push(routes.billingContact(created.id))
            }
          />
        </div>
      </PageBody>
    </>
  );
}

/** The page of a contact: its form, archive and restore. */
export function BillingContactView() {
  const { id } = useParams<{ id: string }>();
  const { t, f } = useBilling();
  const c = t.contacts;
  const query = useBillingContact(id);
  const archive = useArchiveBillingContact();
  const restore = useRestoreBillingContact();
  const [asking, setAsking] = useState<"archive" | "restore" | null>(null);
  const back = { href: routes.billingContacts, label: c.backToList };
  const contact = query.data;

  if (!contact) {
    return (
      <>
        <PageHeader title={c.formTitle} back={back} />
        <div className={gutter}>
          {hasErrorCode(query.error, "BILLING_CONTACT_NOT_FOUND") ? (
            <EmptyState icon={<Contact />} title={c.notFoundTitle}>
              {c.notFoundText}
            </EmptyState>
          ) : (
            <RecordState query={query} />
          )}
        </div>
      </>
    );
  }

  const isArchived = contact.archivedAt !== null;

  return (
    <>
      <PageHeader
        back={back}
        title={contact.name}
        badges={
          <>
            {contact.roles.map((role) => (
              <Badge key={role} dot={false}>
                {t.common.contactRole[role] ?? role}
              </Badge>
            ))}
            {isArchived ? (
              <Badge tone="attention">{c.archivedOnly}</Badge>
            ) : null}
          </>
        }
        actions={
          isArchived ? (
            <ActionButton
              permission="billing.manage"
              icon={<ArchiveRestore />}
              onClick={() => setAsking("restore")}
            >
              {c.restore}
            </ActionButton>
          ) : (
            <ActionButton
              permission="billing.manage"
              icon={<Archive />}
              onClick={() => setAsking("archive")}
            >
              {c.archive}
            </ActionButton>
          )
        }
      />
      <PageBody>
        <ReadOnlyNote />
        {isArchived ? (
          <Alert
            tone="warning"
            title={c.archivedSince(f.dateTime(contact.archivedAt))}
          >
            {c.archivedNote}
          </Alert>
        ) : null}
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <ContactForm key={contact.id} contact={contact} />
          <div className="flex min-w-0 flex-col gap-4">
            <ContactFacts contact={contact} />
            <HistoryLink entityType="contact" id={contact.id} />
          </div>
        </div>
      </PageBody>

      <ConfirmDialog
        open={asking === "archive"}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        title={c.archiveTitle(contact.name)}
        description={c.archiveDescription}
        confirmLabel={c.archiveConfirm}
        cancelLabel={t.common.notNow}
        onConfirm={async () => {
          await archive.mutateAsync(contact.id);
          notify.success(c.archived(contact.name));
        }}
      />
      <ConfirmDialog
        open={asking === "restore"}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        title={c.restoreTitle(contact.name)}
        description={c.restoreDescription}
        confirmLabel={c.restoreConfirm}
        cancelLabel={t.common.notNow}
        onConfirm={async () => {
          await restore.mutateAsync(contact.id);
          notify.success(c.restored(contact.name));
        }}
      />
    </>
  );
}
