// Section 43: declarations of withdrawal. A customer declares in the shop
// ("Vertrag widerrufen"), without signing in, to withdraw from a contract:
// name, order number, email address and, if they wish, which goods. The
// API keeps the declaration as written with the time of the server and
// links it to an order when the order number and the email address are
// those of one order (`how: "automatic"`, a link that is fixed). The others
// are linked by an admin (`how: "manual"`), and such a link can be changed
// and taken away again. Nothing about an order changes with any of it.

import { z } from "zod";
import type {
  Locale,
  Withdrawal,
  WithdrawalLinkKind,
} from "../../src/lib/api/types/index.ts";
import type { Db, OrderRecord } from "../db.ts";
import {
  boolParam,
  cursorPage,
  fail,
  idParam,
  json,
  newId,
  validationFailed,
  zId,
} from "../http.ts";
import type { Router } from "../router.ts";
import { DAY, HOUR, iso } from "../time.ts";
import { orderById } from "./orders.ts";

/** A declaration as stored: the admin who linked it is named on reading. */
export interface WithdrawalRecord {
  id: string;
  /** As the customer wrote them. */
  name: string;
  orderNumber: string;
  /** In lower case. */
  email: string;
  items: string | null;
  locale: Locale;
  receivedAt: string;
  order: {
    orderId: string;
    orderNumber: string;
    how: WithdrawalLinkKind;
    /** Who linked it by hand; `null` for `automatic`. */
    adminId: string | null;
    at: string;
  } | null;
}

const MINUTE = 60_000;

const linkBody = z.strictObject({ orderId: zId.nullable() });

function withdrawalView(db: Db, record: WithdrawalRecord): Withdrawal {
  const admin = record.order?.adminId
    ? db.admins.find((found) => found.id === record.order?.adminId)
    : undefined;
  return {
    id: record.id,
    name: record.name,
    orderNumber: record.orderNumber,
    email: record.email,
    items: record.items,
    locale: record.locale,
    receivedAt: record.receivedAt,
    order: record.order
      ? {
          id: record.order.orderId,
          orderNumber: record.order.orderNumber,
          how: record.order.how,
          linkedByAdmin: admin ? { id: admin.id, name: admin.name } : null,
          linkedAt: record.order.at,
        }
      : null,
  };
}

function withdrawalById(db: Db, id: string): WithdrawalRecord {
  const found = db.withdrawals.find((record) => record.id === id);
  if (!found) {
    throw fail(404, "WITHDRAWAL_NOT_FOUND", "Withdrawal not found.");
  }
  return found;
}

/** The filters of the list and of its count. With `orderId`, `linked` is ignored. */
function filtered(ctx: { db: Db; query: URLSearchParams }): WithdrawalRecord[] {
  const orderId = idParam(ctx.query, "orderId");
  const linked = boolParam(ctx.query, "linked");
  const email = ctx.query.get("email")?.trim().toLowerCase() || undefined;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw validationFailed([
      { field: "email", problems: ["email must be an email"] },
    ]);
  }
  return ctx.db.withdrawals.filter(
    (record) =>
      (orderId
        ? record.order?.orderId === orderId
        : linked === undefined || (record.order !== null) === linked) &&
      (!email || record.email === email),
  );
}

export function registerWithdrawals(router: Router): void {
  const base = "/v1/admin/withdrawals";
  const read = { permission: "orders.read" };
  const manage = { permission: "orders.manage" };

  router.get(base, read, (ctx) => {
    const page = cursorPage(filtered(ctx), ctx.query);
    return json({
      items: page.items.map((record) => withdrawalView(ctx.db, record)),
      nextCursor: page.nextCursor,
    });
  });

  router.get(`${base}/count`, read, (ctx) =>
    json({ total: filtered(ctx).length }),
  );

  router.get(`${base}/:id`, read, (ctx) =>
    json({
      withdrawal: withdrawalView(
        ctx.db,
        withdrawalById(ctx.db, ctx.params.id!),
      ),
    }),
  );

  // A link by hand, another order, or no order again. No email is sent and
  // the order is not touched.
  router.put(`${base}/:id/order`, manage, async (ctx) => {
    const { orderId } = await ctx.body(linkBody);
    const record = withdrawalById(ctx.db, ctx.params.id!);
    if (record.order?.how === "automatic") {
      throw fail(
        409,
        "WITHDRAWAL_LINK_FIXED",
        "This declaration found its order by the order number and the email address the customer wrote. That link is not changed by hand.",
      );
    }
    const order = orderId === null ? null : orderById(ctx.db, orderId);
    record.order = order
      ? {
          orderId: order.id,
          orderNumber: order.orderNumber,
          how: "manual",
          adminId: ctx.admin.id,
          at: iso(ctx.now),
        }
      : null;
    return json({ withdrawal: withdrawalView(ctx.db, record) });
  });
}

// --- Demo data ---------------------------------------------------------------

const nameOf = (order: OrderRecord) =>
  `${order.customer.firstName ?? ""} ${order.customer.lastName ?? ""}`.trim() ||
  "Anna Schmidt";

/**
 * Four declarations: one that found its order by itself, one an admin
 * linked by hand (the customer wrote from another address), and two that
 * wait for an order: a slip in the number, and a number that names none.
 */
export function seedWithdrawals(db: Db, now: number, adminId: string): void {
  const settled = db.orders.filter(
    (order) =>
      (order.status === "delivered" || order.status === "dispatched") &&
      Boolean(order.customer.email),
  );
  const [first, second] = settled;
  const declare = (
    at: number,
    fields: Pick<WithdrawalRecord, "name" | "orderNumber" | "email"> &
      Partial<Pick<WithdrawalRecord, "items" | "locale" | "order">>,
  ) => {
    db.withdrawals.push({
      id: newId(at),
      items: null,
      locale: "de",
      order: null,
      ...fields,
      receivedAt: iso(at),
    });
  };

  if (first) {
    const at = now - 2 * DAY - 3 * HOUR;
    declare(at, {
      name: nameOf(first),
      // Written without the hyphen: the API reads it generously.
      orderNumber: first.orderNumber.replace("-", " ").toLowerCase(),
      email: first.customer.email ?? "",
      items: "1 x Basmati Rice 5 kg\n2 x Toor Dal 1 kg",
      order: {
        orderId: first.id,
        orderNumber: first.orderNumber,
        how: "automatic",
        adminId: null,
        at: iso(at),
      },
    });
  }
  if (second) {
    const at = now - 26 * HOUR;
    declare(at, {
      name: nameOf(second),
      orderNumber: second.orderNumber,
      // Not the address of the order: no order was found for it.
      email: "privat.postfach@example.org",
      items: "Die ganze Bestellung",
      order: {
        orderId: second.id,
        orderNumber: second.orderNumber,
        how: "manual",
        adminId,
        at: iso(at + 4 * HOUR),
      },
    });
  }
  declare(now - 5 * HOUR - 12 * MINUTE, {
    name: "Jonas Becker",
    // A slip in the number.
    orderNumber: "RF-99812",
    email: "jonas.becker@example.com",
    items: "1 x Chakki Atta 10 kg, the bag was torn",
    locale: "en",
  });
  declare(now - 40 * MINUTE, {
    name: "Meera Iyer",
    orderNumber: "my order from last week",
    email: "meera.iyer@example.net",
  });
}
