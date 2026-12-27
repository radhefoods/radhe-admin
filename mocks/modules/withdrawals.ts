// Section 43: declarations of withdrawal. A customer declares in the shop
// ("Vertrag widerrufen"), without signing in, to withdraw from a contract:
// name, order number, email address and, if they wish, which goods. The
// API keeps the declaration as written with the time of the server and
// links it to an order when the order number and the email address are
// those of one order (`how: "automatic"`, a link that is fixed). The others
// are linked by an admin (`how: "manual"`), and such a link can be changed
// and taken away again until the declaration is decided. Receiving and
// linking change nothing about an order.
//
// Since 2026-12-26 (43.1) the shop decides: it accepts the withdrawal and
// settles it (the order is cancelled, a return is opened, or by hand), or
// it rejects it with a reason. The customer is told by email each time. An
// accepted declaration completes itself when its return is completed or
// its cancelled order has nothing paid on it any more; one settled by hand
// is completed by an admin.

import { z } from "zod";
import type {
  Locale,
  NotificationDetail,
  NotificationType,
  OrderReturn,
  Withdrawal,
  WithdrawalAssessment,
  WithdrawalDetail,
  WithdrawalLinkKind,
  WithdrawalRejectionReason,
  WithdrawalSettlement,
  WithdrawalStatus,
} from "../../src/lib/api/types/index.ts";
import type { Db, OrderRecord } from "../db.ts";
import { CANCELLABLE, customerOf, queueMessage } from "../domain.ts";
import {
  boolParam,
  cursorPage,
  enumParam,
  fail,
  idParam,
  json,
  newId,
  validationFailed,
  zId,
} from "../http.ts";
import { cancelOrder } from "../order-ops.ts";
import type { Router } from "../router.ts";
import { DAY, HOUR, addDays, berlinDay, iso } from "../time.ts";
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
  /** Absent on a record of before 2026-12-26: it counts as `received`. */
  status?: WithdrawalStatus;
  /** What the shop decided; absent while the declaration waits. */
  decision?: {
    outcome: "accepted" | "rejected";
    at: string;
    adminId: string;
    reason?: WithdrawalRejectionReason;
    note?: string;
    settlement?: WithdrawalSettlement;
    returnId?: string;
    returnNumber?: string;
  };
  completedAt?: string;
  /** Who completed it by hand; absent when it completed itself. */
  completedBy?: string;
  internalNote?: string;
}

const MINUTE = 60_000;
const STATUSES = ["received", "accepted", "rejected", "completed"] as const;
const SETTLEMENTS = ["order_cancelled", "return", "manual"] as const;
const REASONS = [
  "period_expired",
  "excluded_goods",
  "order_not_found",
  "not_a_consumer_contract",
  "other",
] as const;

const linkBody = z.strictObject({ orderId: zId.nullable() });
const note = z.string().trim().max(2000).optional();
const acceptBody = z.strictObject({
  settlement: z.enum(SETTLEMENTS),
  items: z
    .array(
      z.strictObject({
        variantId: zId,
        quantity: z.number().int().min(1).max(10000),
      }),
    )
    .min(1)
    .optional(),
  note,
  internalNote: note,
});
const rejectBody = z.strictObject({
  reason: z.enum(REASONS),
  note,
  internalNote: note,
});
const completeBody = z.strictObject({ internalNote: note });

const statusOf = (record: WithdrawalRecord): WithdrawalStatus =>
  record.status ?? "received";

const adminRef = (db: Db, id: string | null | undefined) => {
  const admin = id ? db.admins.find((found) => found.id === id) : undefined;
  return admin ? { id: admin.id, name: admin.name } : null;
};

const orderOf = (db: Db, record: WithdrawalRecord): OrderRecord | null =>
  db.orders.find((order) => order.id === record.order?.orderId) ?? null;

const returnOf = (db: Db, record: WithdrawalRecord): OrderReturn | null =>
  db.returns.find((found) => found.id === record.decision?.returnId) ?? null;

/**
 * The last day of a period that begins with the event on `from`: the day
 * of the event does not count, and a last day on a Saturday or a Sunday
 * moves to the Monday after. Public holidays are not known here.
 */
function lastDayOf(from: string, days: number, months = 0): string {
  let end = from;
  if (months > 0) {
    const [y, m, d] = from.split("-").map(Number);
    const moved = new Date(Date.UTC(y!, m! - 1 + months, 1));
    const last = new Date(
      Date.UTC(moved.getUTCFullYear(), moved.getUTCMonth() + 1, 0),
    ).getUTCDate();
    moved.setUTCDate(Math.min(d!, last));
    end = moved.toISOString().slice(0, 10);
  }
  end = addDays(end, days);
  const weekday = new Date(`${end}T00:00:00.000Z`).getUTCDay();
  if (weekday === 6) return addDays(end, 2);
  if (weekday === 0) return addDays(end, 1);
  return end;
}

/** The dates the law attaches to a withdrawal: an aid, not a verdict. */
function assess(
  record: WithdrawalRecord,
  order: OrderRecord | null,
): WithdrawalAssessment {
  const receivedOn = berlinDay(Date.parse(record.receivedAt));
  const deliveredAt = order?.delivery.deliveredAt ?? null;
  const deliveredOn = deliveredAt ? berlinDay(Date.parse(deliveredAt)) : null;
  const periodEndsOn = deliveredOn ? lastDayOf(deliveredOn, 14) : null;
  const due = lastDayOf(receivedOn, 14);
  return {
    deliveredOn,
    periodEndsOn,
    longStopOn: deliveredOn ? lastDayOf(deliveredOn, 14, 12) : null,
    inTime: !order ? null : periodEndsOn === null || receivedOn <= periodEndsOn,
    receivedOn,
    returnDueOn: due,
    refundDueOn: due,
  };
}

/** The units of an order the customer can still send back, by pack size. */
function returnable(db: Db, order: OrderRecord): Map<string, number> {
  const asked = new Map<string, number>();
  for (const open of db.returns) {
    if (open.orderId !== order.id) continue;
    if (open.status !== "requested" && open.status !== "approved") continue;
    for (const item of open.items) {
      asked.set(
        item.variantId,
        (asked.get(item.variantId) ?? 0) +
          (item.approvedQuantity ?? item.quantity),
      );
    }
  }
  return new Map(
    order.items.map((item) => [
      item.variantId,
      Math.max(
        0,
        item.deliveredQuantity -
          item.returnedQuantity -
          (asked.get(item.variantId) ?? 0),
      ),
    ]),
  );
}

/**
 * Completes an accepted declaration whose settlement was done elsewhere:
 * its return is completed, or its cancelled order has nothing paid on it
 * any more. Run when somebody looks, as the API does.
 */
function settle(db: Db, record: WithdrawalRecord): WithdrawalRecord {
  if (record.status !== "accepted") return record;
  const settlement = record.decision?.settlement;
  if (settlement === "return") {
    const returned = returnOf(db, record);
    if (returned?.status === "completed") {
      record.status = "completed";
      record.completedAt = returned.completedAt ?? returned.updatedAt;
    }
  } else if (settlement === "order_cancelled") {
    const order = orderOf(db, record);
    if (
      order?.status === "cancelled" &&
      order.paymentStatus !== "paid" &&
      order.paymentStatus !== "authorized"
    ) {
      record.status = "completed";
      record.completedAt = order.updatedAt;
    }
  }
  return record;
}

/** The email of a decision, to the address the declaration named. */
function tell(
  db: Db,
  record: WithdrawalRecord,
  type: Extract<
    NotificationType,
    "withdrawal_accepted" | "withdrawal_rejected"
  >,
  now: number,
): void {
  const at = iso(now);
  const number = record.order?.orderNumber ?? record.orderNumber;
  const subject =
    type === "withdrawal_accepted"
      ? record.locale === "de"
        ? `Ihr Widerruf zur Bestellung ${number} wurde angenommen`
        : `Your withdrawal for order ${number} is accepted`
      : record.locale === "de"
        ? `Ihr Widerruf zur Bestellung ${number}`
        : `Your withdrawal for order ${number}`;
  const message: NotificationDetail = {
    id: newId(now),
    type,
    channel: "email",
    to: record.email,
    customerId: null,
    orderId: record.order?.orderId ?? null,
    orderNumber: record.order?.orderNumber ?? null,
    productId: null,
    returnId: record.decision?.returnId ?? null,
    refundId: null,
    announcementId: null,
    quotationId: null,
    emailId: null,
    from: null,
    cc: [],
    bcc: [],
    locale: record.locale,
    subject,
    attachments: [],
    status: "queued",
    attempts: 0,
    maxAttempts: 6,
    nextAttemptAt: at,
    sentAt: null,
    providerMessageId: null,
    delivery: null,
    lastError: null,
    reason: null,
    history: [],
    createdAt: at,
    updatedAt: at,
    data: { withdrawalId: record.id },
  };
  db.notifications.push(message);
}

function withdrawalView(db: Db, record: WithdrawalRecord): Withdrawal {
  const admin = record.order?.adminId
    ? db.admins.find((found) => found.id === record.order?.adminId)
    : undefined;
  const { decision } = record;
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
    status: statusOf(record),
    decision: decision
      ? {
          outcome: decision.outcome,
          at: decision.at,
          byAdmin: adminRef(db, decision.adminId),
          reason: decision.reason ?? null,
          note: decision.note ?? null,
          settlement: decision.settlement ?? null,
          return: decision.returnId
            ? {
                id: decision.returnId,
                returnNumber: decision.returnNumber ?? null,
              }
            : null,
        }
      : null,
    completedAt: record.completedAt ?? null,
    completedByAdmin: adminRef(db, record.completedBy),
    internalNote: record.internalNote ?? null,
  };
}

/** One declaration with its order, its return, its dates and what can be done. */
function detailView(db: Db, found: WithdrawalRecord): WithdrawalDetail {
  const record = settle(db, found);
  const order = orderOf(db, record);
  const returned = returnOf(db, record);
  const undecided = statusOf(record) === "received";
  return {
    ...withdrawalView(db, record),
    orderState: order
      ? {
          orderStatus: order.status,
          paymentStatus: order.paymentStatus,
          deliveredAt: order.delivery.deliveredAt ?? null,
        }
      : null,
    returnState: returned
      ? {
          id: returned.id,
          returnNumber: returned.returnNumber,
          status: returned.status,
          completedAt: returned.completedAt,
        }
      : null,
    assessment: assess(record, order),
    possible: {
      cancelOrder:
        undecided && order !== null && CANCELLABLE.includes(order.status),
      openReturn:
        undecided &&
        order?.status === "delivered" &&
        [...returnable(db, order).values()].some((left) => left > 0),
    },
  };
}

function alreadyDecided(record: WithdrawalRecord) {
  return fail(
    409,
    "WITHDRAWAL_ALREADY_DECIDED",
    "This withdrawal was decided already.",
    { status: statusOf(record) },
  );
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
  const status = enumParam(ctx.query, "status", STATUSES);
  const orderId = idParam(ctx.query, "orderId");
  const linked = boolParam(ctx.query, "linked");
  const email = ctx.query.get("email")?.trim().toLowerCase() || undefined;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw validationFailed([
      { field: "email", problems: ["email must be an email"] },
    ]);
  }
  // What is settled elsewhere is completed before the list is answered.
  for (const record of ctx.db.withdrawals) settle(ctx.db, record);
  return ctx.db.withdrawals.filter(
    (record) =>
      (!status || statusOf(record) === status) &&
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
      withdrawal: detailView(ctx.db, withdrawalById(ctx.db, ctx.params.id!)),
    }),
  );

  // The shop recognises the withdrawal and settles it as chosen. When
  // settling fails, nothing is decided and no email is sent.
  router.post(`${base}/:id/accept`, manage, async (ctx) => {
    const input = await ctx.body(acceptBody);
    const record = withdrawalById(ctx.db, ctx.params.id!);
    if (statusOf(record) !== "received") throw alreadyDecided(record);
    const order = orderOf(ctx.db, record);
    if (!record.order || !order) {
      throw fail(
        409,
        "WITHDRAWAL_ORDER_MISSING",
        "This declaration is linked to no order. Link it first.",
      );
    }
    const at = iso(ctx.now);
    const decision: NonNullable<WithdrawalRecord["decision"]> = {
      outcome: "accepted",
      at,
      adminId: ctx.admin.id,
      settlement: input.settlement,
      ...(input.note ? { note: input.note } : {}),
    };

    if (input.settlement === "order_cancelled") {
      if (!CANCELLABLE.includes(order.status)) {
        throw fail(
          409,
          "ORDER_CANNOT_BE_CANCELLED",
          "The order can no longer be cancelled.",
          { status: order.status },
        );
      }
      cancelOrder(
        ctx.db,
        order,
        {
          reason: "customer_request",
          text: `Withdrawal from the contract, declared on ${berlinDay(Date.parse(record.receivedAt))}.`,
          by: "admin",
          adminId: ctx.admin.id,
        },
        ctx.now,
      );
    } else if (input.settlement === "return") {
      if (order.status !== "delivered") {
        throw fail(
          409,
          "RETURN_NOT_POSSIBLE",
          "Only a delivered order can be returned.",
          { status: order.status },
        );
      }
      const left = returnable(ctx.db, order);
      const asked =
        input.items ??
        [...left]
          .filter(([, available]) => available > 0)
          .map(([variantId, quantity]) => ({ variantId, quantity }));
      for (const item of asked) {
        const line = order.items.find(
          (found) => found.variantId === item.variantId,
        );
        if (!line) {
          throw fail(
            400,
            "ORDER_ITEM_NOT_FOUND",
            "The order has no such pack size.",
            { variantId: item.variantId },
          );
        }
        const available = left.get(item.variantId) ?? 0;
        if (item.quantity > available) {
          throw fail(
            409,
            "RETURN_QUANTITY_INVALID",
            available === 0
              ? `${line.sku} cannot be returned: nothing is left, or a return is open already.`
              : `Only ${available} unit(s) of ${line.sku} can be returned.`,
            { variantId: item.variantId, sku: line.sku, available },
          );
        }
      }
      if (asked.length === 0) {
        throw fail(
          409,
          "RETURN_QUANTITY_INVALID",
          "Nothing is left to return: every unit is back or in an open return.",
        );
      }
      // Accepted from the start, and not bound to the return window.
      const number = `${order.orderNumber}-R${
        ctx.db.returns.filter((found) => found.orderId === order.id).length + 1
      }`;
      const items = asked.map((item) => {
        const line = order.items.find(
          (found) => found.variantId === item.variantId,
        )!;
        return {
          productId: line.productId,
          variantId: line.variantId,
          sku: line.sku,
          name: line.name,
          packSize: line.packSize,
          quantity: item.quantity,
          approvedQuantity: item.quantity,
          unitPrice: line.unitPrice,
          vatRate: line.vatRate,
          // A withdrawal needs no reason: the nearest the returns have.
          reason: "changed_mind" as const,
          comment: null,
        };
      });
      const opened: OrderReturn = {
        id: newId(ctx.now),
        returnNumber: number,
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customer.id,
        status: "approved",
        requestedAt: at,
        decidedAt: at,
        completedAt: null,
        items,
        requestedAmount: items.reduce(
          (sum, item) => sum + item.quantity * item.unitPrice,
          0,
        ),
        customerComment: null,
        decisionNote: input.note ?? null,
        internalNote: null,
        creditAmount: null,
        restockedAt: null,
        withdrawalId: record.id,
        statusHistory: [
          {
            from: null,
            to: "approved",
            at,
            by: "admin",
            adminId: ctx.admin.id,
            note: "Opened for a withdrawal from the contract.",
          },
        ],
        updatedAt: at,
      };
      ctx.db.returns.push(opened);
      decision.returnId = opened.id;
      decision.returnNumber = opened.returnNumber;
      // The customer gets the email of an approved return as well.
      const customer = customerOf(ctx.db, order);
      if (customer) {
        queueMessage(
          ctx.db,
          { type: "return_approved", customer, order, returnId: opened.id },
          ctx.now,
        );
      }
    }

    record.status = "accepted";
    record.decision = decision;
    if (input.internalNote) record.internalNote = input.internalNote;
    tell(ctx.db, record, "withdrawal_accepted", ctx.now);
    return json({ withdrawal: detailView(ctx.db, record) });
  });

  // The shop says that there is no right of withdrawal here, and why.
  // Nothing about an order changes.
  router.post(`${base}/:id/reject`, manage, async (ctx) => {
    const input = await ctx.body(rejectBody);
    const record = withdrawalById(ctx.db, ctx.params.id!);
    if (statusOf(record) !== "received") throw alreadyDecided(record);
    if (input.reason === "other" && !input.note) {
      throw validationFailed([
        {
          field: "note",
          problems: [
            'Tell the customer why: with the reason "other" a note is needed.',
          ],
        },
      ]);
    }
    record.status = "rejected";
    record.decision = {
      outcome: "rejected",
      at: iso(ctx.now),
      adminId: ctx.admin.id,
      reason: input.reason,
      ...(input.note ? { note: input.note } : {}),
    };
    if (input.internalNote) record.internalNote = input.internalNote;
    tell(ctx.db, record, "withdrawal_rejected", ctx.now);
    return json({ withdrawal: detailView(ctx.db, record) });
  });

  // An accepted withdrawal is settled, said by hand. No email.
  router.post(`${base}/:id/complete`, manage, async (ctx) => {
    const input = await ctx.body(completeBody);
    const record = settle(ctx.db, withdrawalById(ctx.db, ctx.params.id!));
    if (record.status === "completed") {
      return json({ withdrawal: detailView(ctx.db, record) });
    }
    if (record.status !== "accepted") {
      throw fail(
        409,
        "WITHDRAWAL_NOT_ACCEPTED",
        "Only an accepted withdrawal can be completed.",
        { status: statusOf(record) },
      );
    }
    record.status = "completed";
    record.completedAt = iso(ctx.now);
    record.completedBy = ctx.admin.id;
    if (input.internalNote) record.internalNote = input.internalNote;
    return json({ withdrawal: detailView(ctx.db, record) });
  });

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
    // A link can be changed until the declaration is decided.
    if (statusOf(record) !== "received") throw alreadyDecided(record);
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
    return json({ withdrawal: detailView(ctx.db, record) });
  });
}

// --- Demo data ---------------------------------------------------------------

const nameOf = (order: OrderRecord) =>
  `${order.customer.firstName ?? ""} ${order.customer.lastName ?? ""}`.trim() ||
  "Anna Schmidt";

/**
 * Four declarations that wait for a decision: one that found its order by
 * itself, one an admin linked by hand (the customer wrote from another
 * address), and two without an order: a slip in the number, and a number
 * that names none. And three the shop decided: one accepted and settled by
 * hand, one rejected because no order belongs to it, one completed.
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
      Partial<
        Pick<
          WithdrawalRecord,
          | "items"
          | "locale"
          | "order"
          | "status"
          | "decision"
          | "completedAt"
          | "completedBy"
          | "internalNote"
        >
      >,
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

  // --- Decided (43.1) ---------------------------------------------------------
  const linkOf = (order: OrderRecord, at: number) => ({
    orderId: order.id,
    orderNumber: order.orderNumber,
    how: "automatic" as const,
    adminId: null,
    at: iso(at),
  });
  const [, , third, fourth] = settled;
  if (third) {
    // Accepted and settled by hand: it waits for "Mark as completed".
    const at = now - 6 * DAY;
    declare(at, {
      name: nameOf(third),
      orderNumber: third.orderNumber,
      email: third.customer.email ?? "",
      items: "The parcel was refused at the door",
      order: linkOf(third, at),
      status: "accepted",
      decision: {
        outcome: "accepted",
        at: iso(at + 5 * HOUR),
        adminId,
        settlement: "manual",
        note: "The parcel is on its way back to us. We refund as soon as it arrives.",
      },
      internalNote: "The carrier confirmed the refusal by phone.",
    });
  }
  // Rejected: no order belongs to what was written.
  declare(now - 9 * DAY, {
    name: "Karl Brandt",
    orderNumber: "RF-00017",
    email: "karl.brandt@example.org",
    locale: "de",
    status: "rejected",
    decision: {
      outcome: "rejected",
      at: iso(now - 8 * DAY),
      adminId,
      reason: "order_not_found",
    },
  });
  if (fourth) {
    // Accepted, settled by hand and completed by an admin.
    const at = now - 20 * DAY;
    declare(at, {
      name: nameOf(fourth),
      orderNumber: fourth.orderNumber,
      email: fourth.customer.email ?? "",
      order: linkOf(fourth, at),
      status: "completed",
      decision: {
        outcome: "accepted",
        at: iso(at + DAY),
        adminId,
        settlement: "manual",
      },
      completedAt: iso(at + 4 * DAY),
      completedBy: adminId,
    });
  }
}
