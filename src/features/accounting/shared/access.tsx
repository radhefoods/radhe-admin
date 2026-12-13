"use client";

import { useMutation } from "@tanstack/react-query";
import { KeyRound, Lock } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/menu";
import { LoadingBlock } from "@/components/ui/spinner";
import { Alert, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { describeError } from "@/lib/api/error-text";
import { invalidation } from "@/lib/api/query-keys";
import {
  ACCOUNTING_ACCESS_RULES,
  type AccountingGrantablePermission,
  type AccountingPermission,
} from "@/lib/api/types";
import { useAccountingAccess } from "@/lib/auth/accounting-access";

// Who may do what in Tax & Accounting (38, rules 1 and 2). Nothing here
// reads the role: the menu and every button follow the answer of
// `GET accounting/access/me`. The owner holds every permission; a tax
// adviser reads and exports, and may ask the owner for the rest.

/** The 20 permissions in words (tax-accounting.md, section 1). */
export const PERMISSION_LABEL: Record<
  AccountingPermission,
  { label: string; allows: string }
> = {
  "accounting.read": { label: "Read", allows: "Every screen and list" },
  "accounting.export": {
    label: "Export",
    allows:
      "Reports as files, the DATEV file, the ZIP package, archives of documents",
  },
  "accounting.upload": {
    label: "Upload documents",
    allows: "Upload documents, add the file to a record",
  },
  "accounting.records": {
    label: "Enter records",
    allows:
      "Enter records by hand, campaigns, take an inventory, read the shop into the books now",
  },
  "accounting.edit": {
    label: "Reopen and delete documents",
    allows:
      "Reopen an approved document, delete a document that was uploaded by mistake",
  },
  "accounting.correct": {
    label: "Correct documents",
    allows:
      "Correct the fields of a document, read its file again, send it back for correction",
  },
  "accounting.approve": {
    label: "Approve documents",
    allows: "Approve a document: it goes into the books",
  },
  "accounting.classify": {
    label: "Classify",
    allows: "Change category, subcategory and campaign",
  },
  "accounting.categories_create": {
    label: "Create categories",
    allows: "Create cost categories and subcategories",
  },
  "accounting.categories_edit": {
    label: "Edit categories",
    allows: "Rename, reclassify and reorder categories",
  },
  "accounting.categories_deactivate": {
    label: "Switch categories on and off",
    allows: "Deactivate a category and activate it again",
  },
  "accounting.categories_delete": {
    label: "Delete categories",
    allows: "Delete a category that was never used",
  },
  "accounting.payments": {
    label: "Payments",
    allows: "Accounts and money movements",
  },
  "accounting.reconcile": {
    label: "Reconcile",
    allows:
      "Say what a movement pays, import a bank statement, match by itself",
  },
  "accounting.tax": {
    label: "Taxes",
    allows: "The tax calendar and the adjustments of the Gewerbesteuer",
  },
  "accounting.comment": {
    label: "Comment",
    allows: "Comments and requests on documents",
  },
  "accounting.close": { label: "Close a month", allows: "Close a month" },
  "accounting.reopen": {
    label: "Reopen a month",
    allows: "Open a closed month again",
  },
  "accounting.settings": {
    label: "Settings",
    allows: "The accounting settings and the two lists of options",
  },
  "accounting.access": {
    label: "Steuerberater access",
    allows: "Grants and requests of tax advisers (the owner only)",
  },
};

/** Whether the API lists a permission for the signed-in person. */
export function useAccountingCan(): (
  permission: AccountingPermission,
) => boolean {
  return useAccountingAccess().can;
}

/**
 * The frame of every screen of Tax & Accounting: nothing inside renders
 * until the API has said that this person gets in. Everyone else reads
 * why, instead of an error of the API.
 */
export function AccountingPage({ children }: { children: ReactNode }) {
  const { state, reload } = useAccountingAccess();
  if (state.status === "granted") return <>{children}</>;
  if (state.status === "loading") {
    return <LoadingBlock label="Opening the books" className="min-h-80" />;
  }
  if (state.status === "unknown") {
    return (
      <div className="px-4 py-6 sm:px-6 lg:px-8">
        <Alert
          tone="danger"
          title="Tax & Accounting could not be opened"
          actions={<Button onClick={reload}>Try again</Button>}
        >
          {describeError(state.error).message}
        </Alert>
      </div>
    );
  }
  return (
    <EmptyState icon={<Lock />} title="Tax & Accounting is not open to you">
      It is open to the owner and to tax advisers (the role Steuerberater) only,
      whatever else a role allows.
    </EmptyState>
  );
}

export interface AccountingActionProps extends ButtonProps {
  /** The permission the action needs (`accounting.approve`). */
  permission: AccountingPermission;
  /**
   * Why the action is not possible right now although it is allowed (the
   * status of the record, a closed month). Disables with this hint.
   */
  blocked?: string | null;
  /**
   * Without the permission, show nothing instead of "Request permission":
   * for the actions of a row, where the request is offered once elsewhere.
   */
  quiet?: boolean;
}

/**
 * A button for something that changes the books. It is shown only when the
 * API lists its permission. A tax adviser without it sees "Request
 * permission" in its place, which asks the owner; nobody ever sees a
 * button that would be refused.
 */
export function AccountingAction({
  permission,
  blocked,
  quiet = false,
  disabled,
  children,
  ...props
}: AccountingActionProps) {
  const { can, access } = useAccountingAccess();
  const [asking, setAsking] = useState(false);

  if (can(permission)) {
    if (!blocked) {
      return (
        <Button disabled={disabled} data-permission={permission} {...props}>
          {children}
        </Button>
      );
    }
    return (
      <Tooltip content={blocked}>
        <span
          role="group"
          tabIndex={0}
          className="inline-flex rounded-md"
          aria-label={blocked}
        >
          <Button
            {...props}
            data-permission={permission}
            disabled
            aria-disabled="true"
            tabIndex={-1}
          >
            {children}
          </Button>
        </span>
      </Tooltip>
    );
  }

  // Only what the owner can grant can be asked for.
  const grantable = (access?.grantable ?? []).find(
    (entry) => entry === permission,
  );
  if (quiet || !grantable) return null;
  const what = PERMISSION_LABEL[permission].label;
  return (
    <>
      <Tooltip content={`You may not do this yet: ${what}. Ask the owner.`}>
        <Button
          variant="ghost"
          size={props.size}
          icon={<KeyRound aria-hidden="true" />}
          onClick={() => setAsking(true)}
          aria-label={`Request permission: ${what}`}
        >
          Request permission
        </Button>
      </Tooltip>
      {asking ? (
        <RequestPermissionDialog
          wanted={[grantable]}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </>
  );
}

/** Renders its children only with the permission. For whole parts of a screen. */
export function AccountingCan({
  permission,
  children,
  fallback = null,
}: {
  permission: AccountingPermission;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return <>{useAccountingCan()(permission) ? children : fallback}</>;
}

/**
 * A tax adviser asks the owner for permissions (`POST access/requests`).
 * The ones the action needs are ticked; more can be added in one go.
 */
export function RequestPermissionDialog({
  wanted,
  onClose,
}: {
  wanted: readonly AccountingGrantablePermission[];
  onClose: () => void;
}) {
  const id = useId();
  const { access } = useAccountingAccess();
  const held = new Set<string>(access?.permissions ?? []);
  const choices = (access?.grantable ?? []).filter(
    (permission) => !held.has(permission),
  );
  const [chosen, setChosen] = useState<Set<AccountingGrantablePermission>>(
    () => new Set(wanted.filter((permission) => !held.has(permission))),
  );
  const [reason, setReason] = useState("");

  const send = useMutation({
    mutationFn: () =>
      api.accounting.access.request({
        permissions: [...chosen],
        reason: reason.trim() === "" ? undefined : reason.trim(),
      }),
    meta: { silent: true, invalidates: invalidation.accounting },
    onSuccess: () => {
      notify.success(
        "The owner was asked",
        "You can use it as soon as the request is approved.",
      );
      onClose();
    },
  });

  const tooLong = reason.length > ACCOUNTING_ACCESS_RULES.requestReasonMax;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="md">
        <DialogHeader
          title="Request permission"
          description="The owner decides, and can approve a part of what you ask for."
        />
        <DialogBody>
          {choices.length === 0 ? (
            <Alert tone="info">
              There is nothing left to ask for: you hold every permission the
              owner can grant.
            </Alert>
          ) : (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-13 font-medium text-ink">
                What you need
              </legend>
              {choices.map((permission) => {
                const boxId = `${id}-${permission}`;
                return (
                  <div key={permission} className="flex items-start gap-2.5">
                    <Checkbox
                      id={boxId}
                      className="mt-0.5"
                      checked={chosen.has(permission)}
                      onCheckedChange={(checked) =>
                        setChosen((current) => {
                          const next = new Set(current);
                          if (checked === true) next.add(permission);
                          else next.delete(permission);
                          return next;
                        })
                      }
                    />
                    <label htmlFor={boxId} className="min-w-0 text-sm text-ink">
                      {PERMISSION_LABEL[permission].label}
                      <span className="block text-13 text-ink-muted">
                        {PERMISSION_LABEL[permission].allows}
                      </span>
                    </label>
                  </div>
                );
              })}
            </fieldset>
          )}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${id}-reason`}
              className="text-13 font-medium text-ink"
            >
              Why you need it
              <span className="ml-1.5 font-normal text-ink-subtle">
                optional
              </span>
            </label>
            <Textarea
              id={`${id}-reason`}
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-invalid={tooLong || undefined}
            />
            {tooLong ? (
              <p className="text-13 text-danger-fg">
                At most {ACCOUNTING_ACCESS_RULES.requestReasonMax} characters.
              </p>
            ) : null}
          </div>
          {send.isError ? (
            <Alert tone="danger">{describeError(send.error).message}</Alert>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={send.isPending}
            disabled={chosen.size === 0 || tooLong}
            onClick={() => send.mutate()}
          >
            Ask the owner
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
