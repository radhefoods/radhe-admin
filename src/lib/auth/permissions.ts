// The permission model of the admin API (documentation, 0.5 and 17.1),
// mirrored exactly: the panel shows what the API would allow, and the API
// enforces it anyway.

export const RESOURCES = [
  "orders",
  "carts",
  "quotations",
  "wholesale",
  "payments",
  "finance",
  "billing",
  "customers",
  "catalog",
  "discounts",
  "reviews",
  "rewards",
  "content",
  "analytics",
  "notifications",
  "chatbot",
  "settings",
  "legal",
  "admin_users",
  "roles",
] as const;
export type Resource = (typeof RESOURCES)[number];
export type PermissionAction = "read" | "manage";
export type Permission = `${Resource}.${PermissionAction}`;

/**
 * Resources with a `read` permission only (17.1): nothing there can be
 * changed. The Shopping Carts have `carts.manage` since 2026-12-27, for
 * sending the reminder email of an abandoned cart; their periods and the
 * settings of the reminders are shop settings (`settings.manage`, 47).
 */
export const READ_ONLY_RESOURCES: readonly Resource[] = ["analytics"];

/** Every permission the documentation lists (17.1), in the order of the resources. */
export const PERMISSIONS: readonly Permission[] = RESOURCES.flatMap(
  (resource) =>
    READ_ONLY_RESOURCES.includes(resource)
      ? [`${resource}.read` as const]
      : [`${resource}.read` as const, `${resource}.manage` as const],
);

export const WILDCARD = "*";
export const SUPER_ADMIN_ROLE_KEY = "super_admin";

/** What a resource covers (17.1), for the role editor and the "no access" hints. */
export const RESOURCE_LABELS: Record<
  Resource,
  { label: string; covers: string }
> = {
  orders: {
    label: "Orders",
    covers:
      "Orders and their status, actions on chosen orders, returns, problem reports, the Today overview",
  },
  carts: {
    label: "Shopping carts",
    covers:
      "Read: the recorded carts of the shop with their products and history, the cart figures, the periods and the settings of the reminder emails. Manage: send the reminder email of an abandoned cart",
  },
  quotations: {
    label: "Wholesale quotations",
    covers:
      "Requests from the wholesale site, the prices per carton, the quotation email with its PDF, the outcome",
  },
  wholesale: {
    label: "Wholesale catalogue",
    covers:
      "Wholesale categories and products, their SKUs with cartons and stock, pictures, import and export",
  },
  payments: {
    label: "Payments",
    covers: "The payment of an order, refunds, invoices and credit notes",
  },
  finance: {
    label: "Costs and profit",
    covers:
      "Read: see costs and profit, with the buying prices, of every order and the order costs in the settings. Manage: change order costs",
  },
  billing: {
    label: "Billing and accounting",
    covers:
      "Quotations, delivery notes and invoices written by hand, their payments and reminders, contacts, expenses with receipts, the VAT return, the reports and exports, the settings of billing",
  },
  customers: {
    label: "Customers",
    covers: "Customer accounts and blocking, the referrals",
  },
  catalog: {
    label: "Catalogue",
    covers:
      "Categories, products, stock, pictures, import and export, the homepage banners, the search synonyms",
  },
  discounts: {
    label: "Discount codes",
    covers:
      "The promotional codes of the retail shop and their uses, the automatic discounts",
  },
  reviews: {
    label: "Order reviews",
    covers:
      "What customers wrote about their delivered orders: publish, reject, answer in public, delete",
  },
  rewards: {
    label: "Points and rewards",
    covers:
      "The loyalty coins: the rules, the accounts and the ledger; adjustments by hand",
  },
  content: {
    label: "Content",
    covers: "The FAQ and the blog",
  },
  analytics: {
    label: "Analytics",
    covers: "The figures of the shop on the start page; read only",
  },
  notifications: {
    label: "Communication",
    covers: "The log of messages to customers, and announcements",
  },
  chatbot: {
    label: "AI chatbot",
    covers:
      "Read: the settings of the AI assistant of the shop, the text it is given, the conversations of customers with it (they can hold a name and what a customer typed) and its figures. Manage: change the settings, try a question, delete a conversation",
  },
  settings: {
    label: "Shop settings",
    covers:
      "Company, delivery fee and estimate, order rules, returns, the payment page, the cookie banner, the periods of the shopping carts, the settings and the test of the cart reminders",
  },
  legal: { label: "Legal texts", covers: "Terms and the privacy policy" },
  admin_users: {
    label: "Team",
    covers: "Admin accounts, password and authenticator resets",
  },
  roles: { label: "Roles", covers: "Roles and their permissions" },
};

/**
 * A granted permission matches when it is the wildcard, the exact string,
 * or a resource wildcard such as `orders.*`. `read` and `manage` are
 * independent: `orders.manage` does not imply `orders.read`.
 */
export function hasPermission(
  granted: readonly string[] | null | undefined,
  required: string,
): boolean {
  if (!granted) return false;
  if (granted.includes(WILDCARD)) return true;
  if (granted.includes(required)) return true;
  const resource = required.split(".")[0];
  return granted.includes(`${resource}.*`);
}

export function hasAllPermissions(
  granted: readonly string[] | null | undefined,
  required: readonly string[],
): boolean {
  return required.every((permission) => hasPermission(granted, permission));
}

export function hasAnyPermission(
  granted: readonly string[] | null | undefined,
  required: readonly string[],
): boolean {
  return required.some((permission) => hasPermission(granted, permission));
}

/** `orders.manage` reads as `Orders: manage`. */
export function describePermission(permission: string): string {
  if (permission === WILDCARD) return "Everything";
  const [resource, action] = permission.split(".");
  const label =
    RESOURCE_LABELS[resource as Resource]?.label ?? resource ?? permission;
  if (action === "*") return `${label}: everything`;
  return `${label}: ${action === "manage" ? "manage" : "read"}`;
}

/** The sentence under a disabled button. */
export function missingPermissionHint(permission: string): string {
  return `Your role does not include "${describePermission(permission)}".`;
}
