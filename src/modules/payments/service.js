const crypto = require("crypto");
const { ObjectId } = require("mongodb");
const env = require("../../config/env");
const { collection, COLLECTIONS } = require("../../config/db");
const AppError = require("../../utils/AppError");
const { createNotification, toEventDate } = require("../bookings/service");

let stripe = null;
function getStripe() {
  if (!env.STRIPE_SECRET_KEY) {
    throw new AppError("Payments are not configured on this server (missing STRIPE_SECRET_KEY).", 503);
  }
  if (!stripe) {
    const Stripe = require("stripe");
    stripe = new Stripe(env.STRIPE_SECRET_KEY);
  }
  return stripe;
}

function present(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest };
}

function toObjectId(id) {
  return ObjectId.isValid(id) ? new ObjectId(id) : id;
}

/** Unique, server-generated transaction id (never client-supplied). */
function generateTransactionId() {
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const rand = crypto.randomBytes(6).toString("hex").toUpperCase();
  return `TXN-${stamp}-${rand}`;
}

/**
 * Customer initiates payment for a Completed booking.
 * - only the booking's customer may pay
 * - only when status === "Completed" and paymentStatus !== "Paid"
 * - amount is ALWAYS recomputed from the booking stored in the DB
 * - duplicate/parallel payments are blocked (existing Pending/Succeeded txn)
 */
async function createCheckoutSession(user, bookingId) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const booking = await bookings.findOne({ _id: toObjectId(bookingId) });

  if (!booking) throw new AppError("Booking not found", 404);
  if (String(booking.customerId) !== String(user.id)) {
    throw new AppError("Only the booking customer can pay for this booking.", 403);
  }
  if (booking.status !== "Completed") {
    throw new AppError("Payment is only available after the event is completed.", 400);
  }
  if (booking.paymentStatus === "Paid") {
    throw new AppError("This booking has already been paid.", 409);
  }

  // Amount always comes from the DB (server-calculated at booking time)
  const amount = booking.totalAmount;
  if (!amount || amount <= 0) throw new AppError("Invalid booking amount.", 400);

  const payments = await collection(COLLECTIONS.PAYMENT);

  // Prevent duplicate / parallel successful payments
  const existing = await payments.findOne({
    bookingId: String(bookingId),
    status: { $in: ["Pending", "Succeeded"] },
  });
  if (existing) {
    if (existing.status === "Succeeded") {
      throw new AppError("This booking has already been paid.", 409);
    }
    // Reuse a still-valid pending session instead of creating a parallel one
    if (existing.stripeSessionId && existing.sessionExpiresAt && existing.sessionExpiresAt > new Date()) {
      const session = await getStripe().checkout.sessions.retrieve(existing.stripeSessionId);
      if (session.url) {
        return { transactionId: existing.transactionId, url: session.url, sessionId: session.id };
      }
    }
    // Stale pending session: release the unique slot and continue
    await payments.updateOne(
      { _id: existing._id },
      {
        $set: { status: "Failed", failureReason: "Session expired", updatedAt: new Date() },
        $unset: { sessionExpiresAt: "", activeBookingKey: "" },
      }
    );
  }

  const transactionId = generateTransactionId();

  const session = await getStripe().checkout.sessions.create({
    mode: "payment",
    payment_method_types: ["card"],
    // Full URLs built from CLIENT_URL (required by Stripe for mode "payment").
    // The success page reads ?session_id={CHECKOUT_SESSION_ID} to verify server-side.
    success_url: `${env.CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.CLIENT_URL}/payment/cancel`,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: env.STRIPE_CURRENCY.toLowerCase(),
          unit_amount: Math.round(amount * 100),
          product_data: {
            name: `CaterPro booking — ${booking.packageSnapshot?.name || "Event"}`,
            description: `${booking.eventType} • ${booking.guestCount} guests • ${new Date(booking.eventDate).toDateString()}`,
          },
        },
      },
    ],
    metadata: { transactionId, bookingId: String(bookingId), customerId: String(user.id) },
    client_reference_id: transactionId,
    expires_at: Math.floor(Date.now() / 1000) + 30 * 60, // 30 minutes
  });

  const expiresAt = new Date((session.expires_at || Math.floor(Date.now() / 1000) + 1800) * 1000);

  await payments.insertOne({
    transactionId,
    bookingId: String(bookingId),
    // sparse unique slot: only one Pending/Succeeded transaction per booking
    activeBookingKey: String(bookingId),
    customerId: String(user.id),
    managerId: String(booking.managerId || ""),
    customerName: booking.customerName || user.name || "",
    packageSnapshotName: booking.packageSnapshot?.name || "",
    amount,
    currency: env.STRIPE_CURRENCY.toLowerCase(),
    method: "card",
    status: "Pending",
    stripeSessionId: session.id,
    sessionExpiresAt: expiresAt,
    failureReason: null,
    paidAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  return { transactionId, sessionId: session.id, url: session.url };
}

/**
 * Marks a transaction + booking as Paid. Idempotent, only called after
 * server-side verification (webhook signature or session retrieve).
 */
async function markPaid({ transactionId, stripeSessionId, verifiedVia }) {
  const payments = await collection(COLLECTIONS.PAYMENT);
  const txn =
    (transactionId && (await payments.findOne({ transactionId }))) ||
    (stripeSessionId && (await payments.findOne({ stripeSessionId })));
  if (!txn) return null;

  if (txn.status === "Succeeded") return present(txn); // idempotent

  const updated = await payments.findOneAndUpdate(
    { _id: txn._id, status: { $ne: "Succeeded" } },
    {
      $set: {
        status: "Succeeded",
        paidAt: new Date(),
        verifiedVia: verifiedVia || "unknown",
        failureReason: null,
        updatedAt: new Date(),
      },
      $unset: { sessionExpiresAt: "" },
    },
    { returnDocument: "after" }
  );

  // Flip booking payment state — only path that ever sets Paid
  const bookings = await collection(COLLECTIONS.BOOKING);
  await bookings.updateOne(
    { _id: toObjectId(txn.bookingId), paymentStatus: { $ne: "Paid" } },
    { $set: { paymentStatus: "Paid", updatedAt: new Date() } }
  );

  // Notify customer + manager
  await createNotification(
    txn.customerId,
    "payment_success",
    "Payment received",
    `Your payment of ${txn.amount} ${txn.currency} for booking ${txn.bookingId} was successful. Thank you!`,
    txn.bookingId
  );
  if (txn.managerId && txn.managerId !== txn.customerId) {
    await createNotification(
      txn.managerId,
      "payment_success",
      "Payment received",
      `A payment of ${txn.amount} ${txn.currency} was received for booking ${txn.bookingId}.`,
      txn.bookingId
    );
  }

  return present(updated || txn);
}

async function markFailed({ transactionId, stripeSessionId, reason }) {
  const payments = await collection(COLLECTIONS.PAYMENT);
  const txn =
    (transactionId && (await payments.findOne({ transactionId }))) ||
    (stripeSessionId && (await payments.findOne({ stripeSessionId })));
  if (!txn || txn.status === "Succeeded" || txn.status === "Refunded") return present(txn);
  return present(
    await payments.findOneAndUpdate(
      { _id: txn._id },
      {
        $set: { status: "Failed", failureReason: reason || "Payment failed", updatedAt: new Date() },
        $unset: { sessionExpiresAt: "", activeBookingKey: "" },
      },
      { returnDocument: "after" }
    )
  );
}

async function markRefunded({ transactionId, stripeSessionId, reason }) {
  const payments = await collection(COLLECTIONS.PAYMENT);
  const txn =
    (transactionId && (await payments.findOne({ transactionId }))) ||
    (stripeSessionId && (await payments.findOne({ stripeSessionId })));
  if (!txn) return null;

  const updated = await payments.findOneAndUpdate(
    { _id: txn._id, status: "Succeeded" },
    {
      $set: { status: "Refunded", failureReason: reason || "Refunded", updatedAt: new Date() },
      $unset: { activeBookingKey: "" },
    },
    { returnDocument: "after" }
  );
  if (!updated) return present(txn);

  // Refund reopens payment on the booking
  const bookings = await collection(COLLECTIONS.BOOKING);
  await bookings.updateOne(
    { _id: toObjectId(txn.bookingId) },
    { $set: { paymentStatus: "Unpaid", updatedAt: new Date() } }
  );
  return present(updated);
}

/** Verify a checkout session server-side with Stripe and settle if paid. */
async function verifySession(user, sessionId) {
  const session = await getStripe().checkout.sessions.retrieve(sessionId);

  if (session.payment_status === "paid") {
    const txn = await markPaid({
      transactionId: session.client_reference_id || session.metadata?.transactionId,
      stripeSessionId: session.id,
      verifiedVia: "verify-session",
    });
    if (txn && String(txn.customerId) !== String(user.id) && user.role !== "admin") {
      throw new AppError("This payment does not belong to you.", 403);
    }
    return { transaction: txn, paymentStatus: "Paid", bookingPaymentStatus: "Paid" };
  }

  return {
    transaction: null,
    paymentStatus: session.payment_status === "unpaid" ? "Unpaid" : session.payment_status,
    bookingPaymentStatus: "Unpaid",
    message: "Payment not completed yet.",
  };
}

/* ------------------------------- History --------------------------------- */

/** API-facing status alias: "Paid" is how clients refer to stored "Succeeded". */
function mapStatus(status) {
  return status === "Paid" ? "Succeeded" : status;
}

async function listPayments(user, query) {
  const payments = await collection(COLLECTIONS.PAYMENT);
  const filter = {};

  // Role scoping enforced in the query
  if (user.role === "customer") filter.customerId = String(user.id);
  else if (user.role === "manager") filter.managerId = String(user.id);
  // admin: all

  if (query.status) filter.status = mapStatus(query.status);
  if (query.bookingId) filter.bookingId = String(query.bookingId);
  if (query.customerId && user.role === "admin") filter.customerId = String(query.customerId);
  if (query.managerId && user.role === "admin") filter.managerId = String(query.managerId);
  if (query.search) {
    const safe = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { transactionId: { $regex: safe, $options: "i" } },
      { customerName: { $regex: safe, $options: "i" } },
      { bookingId: { $regex: safe, $options: "i" } },
    ];
  }

  const page = query.page;
  const limit = query.limit;
  const [docs, total] = await Promise.all([
    payments.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    payments.countDocuments(filter),
  ]);

  const data = user.role === "admin" ? await enrichPayments(docs.map(present)) : docs.map(present);
  return { data, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

async function getPaymentById(user, id) {
  const payments = await collection(COLLECTIONS.PAYMENT);
  const doc = await payments.findOne({ _id: toObjectId(id) });
  if (!doc) throw new AppError("Transaction not found", 404);

  if (user.role === "customer" && String(doc.customerId) !== String(user.id)) {
    throw new AppError("You do not have access to this transaction.", 403);
  }
  if (user.role === "manager" && String(doc.managerId) !== String(user.id)) {
    throw new AppError("You do not have access to this transaction.", 403);
  }
  return present(doc);
}

/* ------------------------------- Admin ---------------------------------- */

/** Resolve user ids to { id, name, email } for a batch of rows. */
async function resolveUsers(rows, idKeys) {
  const users = await collection(COLLECTIONS.USER);
  const ids = [...new Set(rows.flatMap((r) => idKeys.map((k) => String(r[k] || ""))).filter(Boolean))];
  const objectIds = ids.filter(ObjectId.isValid).map(toObjectId);
  const docs = ids.length
    ? await users
        .find({ $or: [{ _id: { $in: objectIds } }, { id: { $in: ids } }] }, { projection: { name: 1, email: 1 } })
        .toArray()
    : [];
  const byId = new Map(docs.map((u) => [String(u._id || u.id), u]));
  return (key) => (row) => {
    const id = String(row[key] || "");
    const u = byId.get(id);
    return u
      ? { id, name: u.name || "", email: u.email || "" }
      : { id, name: key === "customerId" ? row.customerName || "" : "", email: "" };
  };
}

/** Admin list rows: attach customer/manager info and the payment method. */
async function enrichPayments(rows) {
  const pick = await resolveUsers(rows, ["customerId", "managerId"]);
  return rows.map((r) => ({
    ...r,
    method: r.method || "card",
    customer: pick("customerId")(r),
    manager: pick("managerId")(r),
  }));
}

/** Admin transaction detail: payment + booking + customer + manager. */
async function getPaymentDetail(user, id) {
  const payment = await getPaymentById(user, id); // reuse 404/403 checks
  const bookings = await collection(COLLECTIONS.BOOKING);

  const booking = payment.bookingId
    ? await bookings.findOne({ _id: toObjectId(payment.bookingId) })
    : null;

  const [pick] = await Promise.all([resolveUsers([payment], ["customerId", "managerId"])]);

  return {
    ...payment,
    method: payment.method || "card",
    customer: pick("customerId")(payment),
    manager: pick("managerId")(payment),
    booking: booking
      ? {
          id: String(booking._id),
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          eventType: booking.eventType,
          eventDate: toEventDate(booking.eventDate),
          guestCount: booking.guestCount,
          totalAmount: booking.totalAmount,
          packageName: booking.packageSnapshot?.name || "",
          location: booking.location || "",
        }
      : null,
  };
}

/** Admin summary: total platform revenue + transaction counts per status. */
async function paymentSummary() {
  const payments = await collection(COLLECTIONS.PAYMENT);
  const [revenueAgg, countRows] = await Promise.all([
    payments
      .aggregate([{ $match: { status: "Succeeded" } }, { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } }])
      .toArray(),
    payments.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]).toArray(),
  ]);

  const counts = { Paid: 0, Pending: 0, Failed: 0, Refunded: 0 };
  for (const row of countRows) {
    const key = row._id === "Succeeded" ? "Paid" : row._id || "Unknown";
    counts[key] = (counts[key] || 0) + row.count;
  }

  return {
    totalRevenue: Number((revenueAgg[0]?.total || 0).toFixed(2)),
    totalTransactions: countRows.reduce((sum, r) => sum + r.count, 0),
    counts,
  };
}

/**
 * Completed bookings whose balance has not been paid yet (pay-after-service
 * model). Paginated; includes the amount due and who owes it.
 */
async function listAwaitingPayment(query = {}) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const filter = { status: "Completed", paymentStatus: "Unpaid" };

  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 10));
  const [docs, total] = await Promise.all([
    bookings.find(filter).sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    bookings.countDocuments(filter),
  ]);

  const rows = docs.map((b) => ({
    id: String(b._id),
    bookingId: String(b._id),
    customerId: b.customerId,
    customerName: b.customerName || "",
    customerEmail: b.customerEmail || "",
    managerId: b.managerId,
    packageId: b.packageId,
    packageName: b.packageSnapshot?.name || "",
    eventType: b.eventType || "",
    eventDate: toEventDate(b.eventDate),
    guestCount: b.guestCount,
    amountDue: b.totalAmount,
    status: b.status,
    paymentStatus: b.paymentStatus,
    paymentStatusLabel: "Awaiting Payment",
    updatedAt: b.updatedAt,
  }));

  const pick = await resolveUsers(rows, ["managerId"]);
  const data = rows.map((r) => ({ ...r, manager: pick("managerId")(r) }));

  return { data, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

module.exports = {
  createCheckoutSession,
  verifySession,
  markPaid,
  markFailed,
  markRefunded,
  listPayments,
  getPaymentById,
  getPaymentDetail,
  paymentSummary,
  listAwaitingPayment,
  getStripe,
  generateTransactionId,
};
