import {
  ArrowLeftRight,
  BadgeCheck,
  BadgePercent,
  Banknote,
  Bell,
  BellRing,
  BookOpenText,
  CalendarClock,
  CircleHelp,
  CirclePercent,
  Coins,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Files,
  FolderTree,
  Boxes,
  Warehouse,
  GalleryHorizontal,
  HandCoins,
  KeyRound,
  LayoutDashboard,
  LockKeyhole,
  Megaphone,
  MessageSquareWarning,
  Newspaper,
  Package,
  PackageCheck,
  Percent,
  Receipt,
  ReceiptText,
  RotateCcw,
  ScrollText,
  Settings,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  Sun,
  Tags,
  Target,
  TextSearch,
  TrendingUp,
  Truck,
  Undo2,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Route } from "next";
import type { Attention } from "@/lib/api/types";
import type { Permission } from "@/lib/auth/permissions";
import { routes } from "@/lib/routes";
import type { Tone } from "@/lib/status";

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
        keywords: "stripe card paypal paid failed waiting refund",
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
      {
        label: "Trustpilot",
        href: routes.trustpilot,
        icon: BadgeCheck,
        requires: "reviews.read",
        keywords:
          "trustscore review invitations service reviews profile connection test templates",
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
        label: "Banners",
        href: routes.banners,
        icon: GalleryHorizontal,
        requires: "catalog.read",
        keywords: "homepage hero carousel slides promotion offer pictures",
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
        label: "Announcements",
        href: routes.announcements,
        icon: Megaphone,
        requires: "notifications.read",
        keywords: "news notify customers marketing",
      },
      {
        label: "Back in stock",
        href: routes.backInStock,
        icon: BellRing,
        requires: "notifications.read",
        keywords:
          "notify me stock alerts sold out waiting demand restock email pack size",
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
        // (31), "Order costs" with the one of costs and profit (32).
        orWith: ["catalog.read", "finance.read"],
        except: [routes.legal, routes.team, routes.roles],
        keywords:
          "company delivery fee shipping rules boxes free delivery threshold box weight estimate returns payment page pricing margin fulfilment price rule safety buffer brands supplier order costs packaging payment fee profit",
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

/** The other sections of Tax & Accounting, whose addresses start like the dashboard's. */
const accountingSections = (items: Omit<NavItem, "requires">[]): NavItem[] =>
  items.map((item, index) => ({
    ...item,
    // Who sees the menu is the answer of `GET accounting/access/me`, never a role.
    requires: null,
    except: index === 0 ? items.slice(1).map((other) => other.href) : undefined,
  }));

/**
 * Tax & Accounting (38): the 18 sections, in the order of the guide. The
 * group is no part of `NAVIGATION`: it is shown to the owner and to tax
 * advisers only, and a tax adviser sees nothing else (`visibleNavigation`).
 */
export const ACCOUNTING_NAVIGATION: NavGroup = {
  label: "Tax & Accounting",
  items: accountingSections([
    {
      label: "Accounting Dashboard",
      href: routes.accounting,
      icon: LayoutDashboard,
      keywords:
        "tax accounting books overview profit vat gewerbesteuer funds notifications steuerberater",
    },
    {
      label: "Sales Invoices",
      href: routes.accountingSalesInvoices,
      icon: Receipt,
      keywords:
        "tax accounting sales invoices credit notes webshop offline wholesale",
    },
    {
      label: "Invoices & Documents",
      href: routes.accountingDocuments,
      icon: Files,
      keywords:
        "tax accounting upload documents supplier invoice receipt review approve xrechnung zugferd",
    },
    {
      label: "Purchase Invoices",
      href: routes.accountingPurchases,
      icon: ShoppingCart,
      keywords: "tax accounting purchases goods supplier invoices",
    },
    {
      label: "Business Expenses",
      href: routes.accountingExpenses,
      icon: Wallet,
      keywords: "tax accounting expenses costs categories",
    },
    {
      label: "Delivery and Supplier Costs",
      href: routes.accountingCosts,
      icon: Truck,
      keywords: "tax accounting delivery carrier supplier packaging costs",
    },
    {
      label: "Marketing",
      href: routes.accountingMarketing,
      icon: Target,
      keywords: "tax accounting marketing campaigns budget roas roi spending",
    },
    {
      label: "Payments & Transactions",
      href: routes.accountingPayments,
      icon: ArrowLeftRight,
      keywords:
        "tax accounting payments transactions bank accounts import statement camt reconcile stripe",
    },
    {
      label: "Refunds & Credit Notes",
      href: routes.accountingRefunds,
      icon: RotateCcw,
      keywords: "tax accounting refunds credit notes cancelled",
    },
    {
      label: "VAT / Umsatzsteuer",
      href: routes.accountingVat,
      icon: Percent,
      keywords:
        "tax accounting vat umsatzsteuer vorsteuer zahllast voranmeldung",
    },
    {
      label: "Profit & Loss",
      href: routes.accountingProfitLoss,
      icon: TrendingUp,
      keywords: "tax accounting profit loss eür euer management revenue margin",
    },
    {
      label: "Inventory Valuation",
      href: routes.accountingInventory,
      icon: Package,
      keywords: "tax accounting inventory stock value buying price",
    },
    {
      label: "Cash Flow",
      href: routes.accountingCashFlow,
      icon: Banknote,
      keywords: "tax accounting cash flow money in out forecast",
    },
    {
      label: "Tax Calendar & Payments",
      href: routes.accountingTaxCalendar,
      icon: CalendarClock,
      keywords:
        "tax accounting calendar deadlines gewerbesteuer freibetrag hebesatz prepayment",
    },
    {
      label: "Monthly Accounting Closing",
      href: routes.accountingClosing,
      icon: LockKeyhole,
      keywords: "tax accounting month closing checklist lock reopen",
    },
    {
      label: "Reports & CA Export",
      href: routes.accountingReports,
      icon: FileSpreadsheet,
      keywords:
        "tax accounting reports export pdf excel csv datev zip steuerberater package",
    },
    {
      label: "Steuerberater Access",
      href: routes.accountingAccess,
      icon: UserCheck,
      keywords:
        "tax accounting adviser access grants permissions requests audit log",
    },
    {
      label: "Accounting Settings",
      href: routes.accountingSettings,
      icon: SlidersHorizontal,
      keywords:
        "tax accounting settings methods categories subcategories marketing channels payment methods datev",
    },
  ]),
};

/**
 * What Tax & Accounting is to the signed-in person: nothing, one more
 * group of the menu (the owner), or the whole panel (a tax adviser).
 */
export type AccountingMenu = "none" | "owner" | "adviser";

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

/**
 * The entries an admin may see, without groups that are empty for them.
 * Tax & Accounting stands before the settings for the owner, and alone for
 * a tax adviser, who reaches nothing else of the panel.
 */
export function visibleNavigation(
  can: (permission: string) => boolean,
  accounting: AccountingMenu = "none",
): NavGroup[] {
  if (accounting === "adviser") return [ACCOUNTING_NAVIGATION];
  const groups = NAVIGATION.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        item.requires === null ||
        can(item.requires) ||
        (item.orWith ?? []).some(can),
    ),
  })).filter((group) => group.items.length > 0);
  if (accounting === "none") return groups;
  const settings = groups.findIndex((group) => group.label === "Settings");
  const at = settings === -1 ? groups.length : settings;
  return [...groups.slice(0, at), ACCOUNTING_NAVIGATION, ...groups.slice(at)];
}
