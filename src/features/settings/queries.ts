"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  CompanyInput,
  CustomerCancellation,
  DeliveryFeeTier,
  DeliverySettings,
  FooterCompanyInput,
  FooterTextInput,
  PaymentsInput,
  ReturnPolicyInput,
  Settings,
  ShippingSettings,
  SocialLink,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";

/** Every group of the shop settings (documentation, 5). */
export function useSettings() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: ({ signal }) => api.settings.get(signal),
    enabled: can("settings.read"),
  });
}

/**
 * The ways of paying the shop offers now (11). The API asks Stripe every
 * few minutes; the panel only reads the answer.
 */
export function usePaymentMethods() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.paymentMethods,
    queryFn: ({ signal }) => api.paymentMethods.get(signal),
    enabled: can("settings.read"),
  });
}

/**
 * Each `PUT` replaces one group and answers with that group: the answer
 * goes straight into what the panel knows of the settings.
 */
function useSaveGroup<Input, Group extends Partial<Settings>>(
  put: (input: Input) => Promise<Group>,
  /** What else the group changes, beyond the settings themselves. */
  alsoStale: readonly (readonly unknown[])[] = [],
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: put,
    onSuccess: (group) => {
      client.setQueryData<Settings>(queryKeys.settings, (current) =>
        current ? { ...current, ...group } : current,
      );
    },
    meta: { invalidates: [queryKeys.settings, ...alsoStale], silent: true },
  });
}

export function useSaveCompany() {
  return useSaveGroup((input: CompanyInput) => api.settings.putCompany(input));
}

export function useSaveDeliveryFee() {
  return useSaveGroup((tiers: DeliveryFeeTier[]) =>
    api.settings.putDeliveryFee(tiers),
  );
}

/** The rules of delivery by the box (34): the whole document. */
export function useSaveShipping() {
  return useSaveGroup((rules: ShippingSettings) =>
    api.settings.putShipping(rules),
  );
}

export function useSaveOrderPolicy() {
  return useSaveGroup((rule: CustomerCancellation) =>
    api.settings.putOrderPolicy(rule),
  );
}

export function useSaveDelivery() {
  return useSaveGroup((input: DeliverySettings) =>
    api.settings.putDelivery(input),
  );
}

export function useSaveReturnPolicy() {
  return useSaveGroup((input: ReturnPolicyInput) =>
    api.settings.putReturnPolicy(input),
  );
}

export function useSavePayments() {
  return useSaveGroup((input: PaymentsInput) =>
    api.settings.putPayments(input),
  );
}

/** What the card "Company and contact information" of the footer sends. */
export interface FooterContactInput {
  company: FooterCompanyInput;
  openingDays: FooterTextInput | null;
  openingHours: FooterTextInput | null;
}

/**
 * The company fields and the opening times of the footer. The other part
 * of the footer (the links) is left out and stays. The answer carries the
 * footer and the whole company record: both go into the cached settings,
 * so the Company tab shows the same values.
 */
export function useSaveFooterContact() {
  return useSaveGroup((input: FooterContactInput) =>
    api.settings.putFooter(input),
  );
}

/**
 * The social media links of the footer, the whole list in display order:
 * adding, changing, removing, moving and switching a link are all this
 * call. The list follows at once and is put back when the call fails.
 */
export function useSaveSocialLinks() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (socialLinks: SocialLink[]) =>
      api.settings.putFooter({ socialLinks }),
    // The view that asked reports a failure, once.
    meta: { invalidates: [queryKeys.settings], silent: true },
    onMutate: async (socialLinks) => {
      await client.cancelQueries({ queryKey: queryKeys.settings });
      const before = client.getQueryData<Settings>(queryKeys.settings);
      if (before?.footer) {
        client.setQueryData<Settings>(queryKeys.settings, {
          ...before,
          footer: { ...before.footer, socialLinks },
        });
      }
      return { before };
    },
    onSuccess: (answer) => {
      client.setQueryData<Settings>(queryKeys.settings, (current) =>
        current ? { ...current, ...answer } : current,
      );
    },
    onError: (_error, _input, context) => {
      if (context?.before) {
        client.setQueryData(queryKeys.settings, context.before);
      }
    },
  });
}

/**
 * Keeps a form on the saved values: when they change on the server (another
 * admin saved) and nothing was typed here, the form follows. What was typed
 * is never overwritten.
 */
export function useFollowSaved<T extends FieldValues>(
  form: UseFormReturn<T, unknown, FieldValues>,
  saved: T,
): void {
  const signature = JSON.stringify(saved);
  useEffect(() => {
    if (!form.formState.isDirty) form.reset(JSON.parse(signature) as T);
  }, [form, signature]);
}
