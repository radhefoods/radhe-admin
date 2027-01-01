import {
  BadgePercent,
  Bell,
  BellRing,
  BookOpenCheck,
  BookOpenText,
  Bot,
  ChartColumn,
  CircleCheckBig,
  CircleHelp,
  CirclePercent,
  Coins,
  CreditCard,
  FileText,
  FileUp,
  FileX,
  FolderTree,
  Boxes,
  Warehouse,
  Zap,
  GalleryHorizontal,
  HandCoins,
  Hourglass,
  KeyRound,
  LayoutList,
  Mail,
  MailPlus,
  Megaphone,
  MessageSquareWarning,
  Newspaper,
  PackageCheck,
  ReceiptText,
  ScrollText,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Star,
  Sun,
  Tags,
  TextSearch,
  TrendingUp,
  Undo2,
  UserCog,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Route } from "next";
import type { Attention } from "@/lib/api/types";
import type { Permission } from "@/lib/auth/permissions";
import { routes } from "@/lib/routes";
import type { Tone } from "@/lib/status";

/**
 * A count the attention overview does not carry, read by a call of its
 * own: the declarations of withdrawal that wait for a decision (43.1).
 */
export type OwnCount = "withdrawalsToDecide";

export interface NavItem {
  label: string;
  href: Route;
  icon: LucideIcon;
  /** Hidden without this permission. `null`: every admin sees it. */
  requires: Permission | null;
  /** Shown with one of these as well: a page of the entry has a permission of its own. */
  orWith?: readonly Permission[];
  /** Addresses that belong to another entry although they start the same. */
  except?: readonly string[];
  /** What waits here, from the attention overview. */
  count?: (attention: Attention) => { count: number; tone: Tone };
  /** What waits here by a count of the entry's own, outside the attention overview. */
  ownCount?: OwnCount;
  /** Words the search finds this page by. */
  keywords?: string;
}

export interface NavGroup {
  label: string | null;
  items: NavItem[];
}

/**
 * The navigation, grouped by workflow. An entry is shown only to an admin
 * who may read what is behind it; the API enforces it anyway.
 */
export const NAVIGATION: NavGroup[] = [
  {
    label: null,
    items: [
      {
        label: "Today",
        href: routes.today,
        icon: Sun,
        requires: null,
        keywords: "dashboard start attention overview home",
      },
    ],
  },
  {
    label: "Orders",
    items: [
      {
        label: "Orders",
        href: routes.orders,
        icon: ShoppingBag,
        requires: "orders.read",
        count: (a) => ({ count: a.orders.toProcess, tone: "attention" }),
        keywords: "paid processing dispatch tracking delivery",
      },
      {
        label: "Fulfilment & Returns",
        href: routes.fulfilment,
        icon: PackageCheck,
        requires: "orders.read",
        keywords: "dispatched shipped returns units sold sku brand export csv",
      },
      {
        label: "Returns",
        href: routes.returns,
        icon: Undo2,
        requires: "orders.read",
        count: (a) => ({ count: a.returns.requested, tone: "attention" }),
        keywords: "send back credit",
      },
      {
        label: "Problem reports",
        href: routes.issues,
        icon: MessageSquareWarning,
        requires: "orders.read",
        count: (a) => ({ count: a.issues.open, tone: "attention" }),
        keywords:
          "issues complaints damaged missing wrong not fresh late photos refund replacement",
      },
      {
        label: "Withdrawals",
        href: routes.withdrawals,
        icon: FileX,
        requires: "orders.read",
        ownCount: "withdrawalsToDecide",
        keywords:
          "withdrawal declaration widerruf vertrag widerrufen revoke cancel contract link order decide accept reject",
      },
    ],
  },
  // Shopping Carts (47): one list with a status behind the first four
  // entries, and the figures. The lists of inactive and recovered carts
  // and the page of a cart count as "All Carts".
  {
    label: "Shopping Carts",
    items: [
      {
        label: "All Carts",
        href: routes.carts,
        icon: ShoppingCart,
        requires: "carts.read",
        except: [
          routes.cartsActive,
          routes.cartsAbandoned,
          routes.cartsConverted,
          routes.cartAnalytics,
        ],
        keywords:
          "shopping carts basket warenkorb cart id crt visitor guest registered inactive recovered",
      },
      {
        label: "Active Carts",
        href: routes.cartsActive,
        icon: Zap,
        requires: "carts.read",
        keywords: "shopping carts basket warenkorb shopping now open",
      },
      {
        label: "Abandoned Carts",
        href: routes.cartsAbandoned,
        icon: Hourglass,
        requires: "carts.read",
        keywords:
          "shopping carts basket warenkorb left behind not paid reminder",
      },
      {
        label: "Converted Carts",
        href: routes.cartsConverted,
        icon: CircleCheckBig,
        requires: "carts.read",
        keywords: "shopping carts basket warenkorb paid order recovered",
      },
      {
        label: "Cart Analytics",
        href: routes.cartAnalytics,
        icon: ChartColumn,
        requires: "carts.read",
        keywords:
          "shopping carts figures conversion rate abandonment rate average cart value recovered revenue most added removed",
      },
    ],
  },
  {
    label: "Wholesale",
    items: [
      {
        label: "Products",
        href: routes.wholesaleProducts,
        icon: Boxes,
        requires: "wholesale.read",
        keywords:
          "b2b wholesale catalogue sku cartons packs stock shortage copy retail import export",
      },
      {
        label: "Categories",
        href: routes.wholesaleCategories,
        icon: Warehouse,
        requires: "wholesale.read",
        keywords: "b2b wholesale catalogue groups order visible",
      },
      {
        label: "Quotations",
        href: routes.quotations,
        icon: FileText,
        requires: "quotations.read",
        count: (a) => ({ count: a.quotations.new, tone: "attention" }),
        keywords: "b2b wholesale business cartons prices quote request pdf",
      },
    ],
  },
  {
    label: "Payments",
    items: [
      {
        label: "Payments",
        href: routes.payments,
        icon: CreditCard,
        requires: "payments.read",
        except: [routes.refunds, routes.invoices],
        count: (a) => ({ count: a.refunds.needed, tone: "attention" }),
        keywords:
          "stripe card paypal klarna apple pay google pay paid failed waiting refund",
      },
      {
        label: "Refunds",
        href: routes.refunds,
        icon: HandCoins,
        requires: "payments.read",
        count: (a) =>
          a.refunds.failed > 0
            ? { count: a.refunds.failed + a.refunds.pending, tone: "danger" }
            : { count: a.refunds.pending, tone: "attention" },
        keywords: "money back stripe bank transfer",
      },
      {
        label: "Invoices",
        href: routes.invoices,
        icon: ReceiptText,
        requires: "payments.read",
        keywords: "credit notes pdf documents",
      },
    ],
  },
  {
    label: "Billing",
    items: [
      {
        label: "Billing & Accounting",
        href: routes.billing,
        icon: BookOpenCheck,
        requires: "billing.read",
        keywords:
          "invoice quotation delivery note rechnung angebot lieferschein storno contacts expenses receipts vat return umsatzsteuer voranmeldung elster register reports datev oss books buchhaltung",
      },
    ],
  },
  {
    label: "Customers",
    items: [
      {
        label: "Customers",
        href: routes.customers,
        icon: Users,
        requires: "customers.read",
        except: [routes.referrals, routes.reviews],
        keywords: "accounts blocked guests deleted",
      },
      {
        label: "Referrals",
        href: routes.referrals,
        icon: UserPlus,
        requires: "customers.read",
        keywords: "invite friends code link qualified void",
      },
      {
        label: "Reviews",
        href: routes.reviews,
        icon: Star,
        requires: "reviews.read",
        count: (a) => ({ count: a.reviews.pending, tone: "attention" }),
        keywords: "ratings stars products publish reject reply moderation",
      },
    ],
  },
  {
    label: "Rewards",
    items: [
      {
        label: "Points & Rewards",
        href: routes.rewards,
        icon: Coins,
        requires: "rewards.read",
        keywords:
          "loyalty coins points balance ledger redeem earn welcome campaign expiry adjust",
      },
    ],
  },
  {
    label: "Catalogue",
    items: [
      {
        label: "Products",
        href: routes.products,
        icon: Tags,
        requires: "catalog.read",
        keywords: "sku pack sizes prices stock images vat",
      },
      {
        label: "Categories",
        href: routes.categories,
        icon: FolderTree,
        requires: "catalog.read",
        keywords: "tree groups",
      },
      {
        label: "Search synonyms",
        href: routes.searchSynonyms,
        icon: TextSearch,
        requires: "catalog.read",
        keywords:
          "search names groups other words spelling chana chickpeas kichererbsen",
      },
      {
        label: "Supplier CSV Import",
        href: routes.supplierImport,
        icon: FileUp,
        requires: "catalog.read",
        keywords:
          "supplier file stock upload namaste csv buying price missing sku review list history take back",
      },
      {
        label: "Supplier Price Changes",
        href: routes.supplierPriceChanges,
        icon: TrendingUp,
        requires: "catalog.read",
        keywords:
          "supplier price changed buying price cost pending completed import",
      },
      {
        label: "Banners",
        href: routes.banners,
        icon: GalleryHorizontal,
        requires: "catalog.read",
        keywords: "homepage hero carousel slides promotion offer pictures",
      },
      {
        label: "Homepage",
        href: routes.homepage,
        icon: LayoutList,
        requires: "catalog.read",
        keywords:
          "home page sections rows bestsellers deals new arrivals featured brands top categories preview builder",
      },
      {
        label: "Discount codes",
        href: routes.discounts,
        icon: BadgePercent,
        requires: "discounts.read",
        keywords: "promotion voucher coupon percent off checkout uses",
      },
      {
        label: "Automatic discounts",
        href: routes.automaticDiscounts,
        icon: CirclePercent,
        requires: "discounts.read",
        keywords:
          "sale offer rule brand category percent off prices reduced without code",
      },
    ],
  },
  {
    label: "Content",
    items: [
      {
        label: "Blog",
        href: routes.blog,
        icon: Newspaper,
        requires: "content.read",
        except: [routes.blogCategories],
        keywords: "posts articles recipes news publish schedule markdown",
      },
      {
        label: "Blog categories",
        href: routes.blogCategories,
        icon: BookOpenText,
        requires: "content.read",
        keywords: "blog sections order",
      },
      {
        label: "FAQ",
        href: routes.faq,
        icon: CircleHelp,
        requires: "content.read",
        keywords: "questions answers help groups published",
      },
    ],
  },
  {
    label: "Communication",
    items: [
      {
        label: "Notifications",
        href: routes.notifications,
        icon: Bell,
        requires: "notifications.read",
        count: (a) => ({ count: a.notifications.failed, tone: "danger" }),
        keywords: "emails whatsapp messages log failed retry",
      },
      {
        label: "Emails",
        href: routes.emails,
        icon: Mail,
        requires: "notifications.read",
        keywords:
          "email composer write send customer draft sent history sender signature logo settings attachment",
      },
      {
        label: "Announcements",
        href: routes.announcements,
        icon: Megaphone,
        requires: "notifications.read",
        keywords: "news notify customers marketing",
      },
      {
        label: "Newsletter",
        href: routes.newsletter,
        icon: MailPlus,
        requires: "notifications.read",
        keywords:
          "subscribers sign-up footer email addresses unsubscribe consent news",
      },
      {
        label: "Back in stock",
        href: routes.backInStock,
        icon: BellRing,
        requires: "notifications.read",
        keywords:
          "notify me stock alerts sold out waiting demand restock email pack size",
      },
      {
        label: "AI Chatbot",
        href: routes.chatbot,
        icon: Bot,
        requires: "chatbot.read",
        keywords:
          "ai assistant chat bot ki conversations customers questions answers bedrock nova aws model instructions budget try figures handover",
      },
    ],
  },
  {
    label: "Settings",
    items: [
      {
        label: "Shop settings",
        href: routes.settings,
        icon: Settings,
        requires: "settings.read",
        // "Pricing & supplier" opens with the permission of the catalogue
        // (31), "Order costs" with the one of costs and profit (32),
        // "Shopping carts" with the one of the carts (47).
        orWith: ["catalog.read", "finance.read", "carts.read"],
        except: [routes.legal, routes.team, routes.roles],
        keywords:
          "company delivery fee shipping rules boxes free delivery threshold box weight estimate returns payment page payment methods apple pay google pay paypal klarna link pricing margin fulfilment price rule safety buffer brands supplier order costs packaging payment fee profit cookie consent banner cookies shopping carts periods abandoned inactive retention",
      },
      {
        label: "Legal texts",
        href: routes.legal,
        icon: ScrollText,
        requires: "legal.read",
        keywords: "terms privacy versions publish",
      },
      {
        label: "Team",
        href: routes.team,
        icon: UserCog,
        requires: "admin_users.read",
        keywords: "admin users invite password authenticator",
      },
      {
        label: "Roles",
        href: routes.roles,
        icon: KeyRound,
        requires: "roles.read",
        keywords: "permissions rbac access",
      },
    ],
  },
];

/** Whether an address belongs to a navigation entry. */
export function isActive(item: NavItem, pathname: string): boolean {
  if (item.href === "/") return pathname === "/";
  const inside = pathname === item.href || pathname.startsWith(`${item.href}/`);
  if (!inside) return false;
  return !(item.except ?? []).some(
    (other) => pathname === other || pathname.startsWith(`${other}/`),
  );
}

/**
 * What a filter text leaves of the navigation: the entries whose name or
 * search words hold it, and every entry of a group whose name holds it.
 */
export function filterNavigation(groups: NavGroup[], text: string): NavGroup[] {
  const needle = text.trim().toLowerCase();
  if (needle === "") return groups;
  return groups
    .map((group) =>
      group.label?.toLowerCase().includes(needle)
        ? group
        : {
            ...group,
            items: group.items.filter(
              (item) =>
                item.label.toLowerCase().includes(needle) ||
                (item.keywords ?? "").toLowerCase().includes(needle),
            ),
          },
    )
    .filter((group) => group.items.length > 0);
}

/** The entries an admin may see, without groups that are empty for them. */
export function visibleNavigation(
  can: (permission: string) => boolean,
): NavGroup[] {
  return NAVIGATION.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        item.requires === null ||
        can(item.requires) ||
        (item.orWith ?? []).some(can),
    ),
  })).filter((group) => group.items.length > 0);
}
