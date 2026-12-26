const { ObjectId } = require("mongodb");
const { collection, COLLECTIONS } = require("../../config/db");
const AppError = require("../../utils/AppError");

/**
 * Allowed status transitions.
 * Manager drives the event pipeline strictly sequentially; customer may only
 * cancel while Pending. Nothing may skip stages or go backwards.
 */
const TRANSITIONS = {
  Pending: { Confirmed: ["manager"], Rejected: ["manager"], Cancelled: ["customer"] },
  Confirmed: { Preparation: ["manager"] },
  Preparation: { "In Progress": ["manager"] },
  "In Progress": { Completed: ["manager"] },
  Completed: {},
  Rejected: {},
  Cancelled: {},
};

const EVENT_STATUSES = ["Confirmed", "Preparation", "In Progress", "Completed"];

/**
 * Payment-status vocabulary returned by the API: "Unpaid" | "Paid" | "Refunded".
 * Old documents may be missing the field or store a different casing, so it is
 * normalized on the way out. The list filter still queries the stored value.
 */
function normalizePaymentStatus(value) {
  if (typeof value !== "string" || !value.trim()) return "Unpaid";
  const v = value.trim().toLowerCase();
  if (v === "paid") return "Paid";
  if (v === "refunded") return "Refunded";
  if (v === "unpaid") return "Unpaid";
  return value;
}

/**
 * The event date is a CALENDAR DAY stored as UTC midnight, not an instant.
 * Returning the raw ISO string makes `new Date(eventDate)` fall on the
 * previous day for anyone west of UTC (timezone day shift). A local-midnight
 * string renders as the same calendar day in every timezone.
 */
function toEventDate(value) {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toISOString().slice(0, 10)}T00:00:00`;
}

function present(doc) {
  if (!doc) return doc;
  const { _id, packageSnapshot, ...rest } = doc;
  const paymentStatus = normalizePaymentStatus(rest.paymentStatus);
  const guests =
    typeof rest.guestCount === "number"
      ? rest.guestCount
      : typeof rest.guests === "number"
        ? rest.guests
        : 0;
  return {
    id: String(_id),
    ...rest,
    // Snapshot kept for the admin detail views; the flat aliases below are
    // what the booking list/detail cards read (`packageName`, `guests`).
    packageSnapshot: packageSnapshot || null,
    packageName: (packageSnapshot && packageSnapshot.name) || rest.packageName || "",
    guestCount: guests,
    guests,
    eventDate: toEventDate(rest.eventDate),
    paymentStatus,
    // Pay-after-service model: show "Awaiting Payment" instead of "Unpaid" once completed
    paymentStatusLabel:
      rest.status === "Completed" && paymentStatus === "Unpaid" ? "Awaiting Payment" : paymentStatus,
  };
}

function toObjectId(id) {
  return ObjectId.isValid(id) ? new ObjectId(id) : id;
}

/* ------------------------------ Notifications ---------------------------- */

async function createNotification(userId, type, title, message, bookingId = null) {
  const notifications = await collection(COLLECTIONS.NOTIFICATION);
  await notifications.insertOne({
    userId: String(userId),
    type,
    title,
    message,
    bookingId: bookingId ? String(bookingId) : null,
    read: false,
    createdAt: new Date(),
  });
}

/* -------------------------------- Creation ------------------------------ */

/**
 * Customer creates a booking. Total is ALWAYS calculated on the server from
 * the package stored in the database — any price sent by the client is ignored.
 */
async function createBooking(customer, input) {
  const packages = await collection(COLLECTIONS.PACKAGE);
  const pkg = await packages.findOne({ _id: toObjectId(input.packageId) });

  if (!pkg || pkg.deleted || pkg.status !== "published") {
    throw new AppError("Package not found or not available for booking", 404);
  }

  if (input.guestCount < pkg.minGuests) {
    throw new AppError(
      `Guest count must be at least the package minimum of ${pkg.minGuests} guests.`,
      400
    );
  }

  const totalAmount = Number((pkg.pricePerPerson * input.guestCount).toFixed(2));

  const doc = {
    customerId: String(customer.id),
    customerName: customer.name || "",
    customerEmail: customer.email || "",
    packageId: String(pkg._id),
    managerId: String(pkg.managerId),
    // SNAPSHOT of the package at booking time (history survives edits/deletes)
    packageSnapshot: {
      name: pkg.name,
      pricePerPerson: pkg.pricePerPerson,
      minGuests: pkg.minGuests,
      categoryName: pkg.categoryName || "",
      menuItems: (pkg.menuItems || []).map((m) => ({ ...m })),
      image: pkg.image || "",
    },
    eventType: input.eventType,
    eventDate: new Date(input.eventDate),
    location: input.location,
    guestCount: input.guestCount,
    specialInstructions: input.specialInstructions || "",
    totalAmount,
    status: "Pending",
    paymentStatus: "Unpaid",
    reported: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const bookings = await collection(COLLECTIONS.BOOKING);
  const result = await bookings.insertOne(doc);

  // Notify the manager of the new request
  if (doc.managerId) {
    await createNotification(
      doc.managerId,
      "booking_created",
      "New booking request",
      `${customer.name || "A customer"} requested "${pkg.name}" for ${input.guestCount} guests on ${doc.eventDate.toDateString()}.`,
      result.insertedId
    );
  }

  return present({ _id: result.insertedId, ...doc });
}

/* -------------------------------- Reads --------------------------------- */

async function getBookingById(id, user) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const doc = await bookings.findOne({ _id: toObjectId(id) });
  if (!doc) throw new AppError("Booking not found", 404);
  assertAccess(doc, user);
  const [hydrated] = await hydrateBookings([doc]);
  return hydrated;
}

/** Ownership enforcement: customer sees own, manager sees own packages' bookings, admin sees all. */
function assertAccess(doc, user) {
  if (user.role === "admin") return;
  if (user.role === "customer") {
    if (String(doc.customerId) !== String(user.id)) {
      throw new AppError("You do not have access to this booking.", 403);
    }
    return;
  }
  if (user.role === "manager") {
    if (String(doc.managerId) !== String(user.id)) {
      throw new AppError("You do not have access to this booking.", 403);
    }
    return;
  }
  throw new AppError("You do not have access to this booking.", 403);
}

/**
 * READ-ONLY backfill for the response only — nothing is written to the DB.
 * Older bookings can be missing `packageSnapshot`, `totalAmount` or
 * `guestCount`. Those are rebuilt from the live package document and the
 * total is always (re)computed server-side as pricePerPerson × guests.
 */
async function hydrateBookings(docs) {
  if (!docs || !docs.length) return docs || [];

  const needs = (d) =>
    !d.packageSnapshot || typeof d.totalAmount !== "number" || typeof d.guestCount !== "number";
  if (!docs.some(needs)) return docs;

  const ids = [...new Set(docs.filter(needs).map((d) => String(d.packageId || "")))].filter((id) =>
    ObjectId.isValid(id)
  );
  const packages = await collection(COLLECTIONS.PACKAGE);
  const live = ids.length
    ? await packages.find({ _id: { $in: ids.map((id) => new ObjectId(id)) } }).toArray()
    : [];
  const byId = new Map(live.map((p) => [String(p._id), p]));

  return docs.map((d) => {
    if (!needs(d)) return d;

    const pkg = byId.get(String(d.packageId));
    const packageSnapshot =
      d.packageSnapshot ||
      (pkg
        ? {
            name: pkg.name,
            pricePerPerson: pkg.pricePerPerson,
            minGuests: pkg.minGuests,
            categoryName: pkg.categoryName || "",
            menuItems: (pkg.menuItems || []).map((m) => ({ ...m })),
            image: pkg.image || "",
          }
        : null);

    const price = Number(
      (packageSnapshot && packageSnapshot.pricePerPerson) || (pkg && pkg.pricePerPerson) || 0
    );

    let guestCount =
      typeof d.guestCount === "number"
        ? d.guestCount
        : typeof d.guests === "number"
          ? d.guests
          : null;
    if (guestCount === null && price > 0 && typeof d.totalAmount === "number") {
      guestCount = Math.round(d.totalAmount / price); // recover guests from a stored total
    }
    if (!Number.isFinite(guestCount) || guestCount < 0) guestCount = 0;

    const totalAmount =
      typeof d.totalAmount === "number"
        ? d.totalAmount
        : price > 0
          ? Number((price * guestCount).toFixed(2)) // recomputed server-side
          : 0;

    return { ...d, packageSnapshot, guestCount, totalAmount };
  });
}

async function listBookings(user, query) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const filter = buildFilter(user, query);

  const page = query.page;
  const limit = query.limit;
  const [data, total] = await Promise.all([
    bookings.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    bookings.countDocuments(filter),
  ]);

  const docs = await hydrateBookings(data);
  return { data: docs.map(present), total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

function buildFilter(user, query) {
  const filter = {};

  // Role scoping — enforced in the query itself so cross-user data can never leak
  if (user.role === "customer") filter.customerId = String(user.id);
  else if (user.role === "manager") filter.managerId = String(user.id);
  // admin: no scope filter

  if (query.status) filter.status = query.status;
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.managerId && user.role === "admin") filter.managerId = String(query.managerId);
  if (query.customerId && user.role === "admin") filter.customerId = String(query.customerId);
  if (query.eventDate) {
    filter.eventDate = new Date(query.eventDate);
  } else if (query.eventDateFrom || query.eventDateTo) {
    // Event date RANGE (inclusive of the whole "to" day)
    filter.eventDate = {};
    if (query.eventDateFrom) filter.eventDate.$gte = new Date(query.eventDateFrom);
    if (query.eventDateTo) filter.eventDate.$lte = endOfDay(query.eventDateTo);
  }
  if (query.flagged === "true") filter.flagged = true;
  else if (query.flagged === "false") filter.flagged = { $ne: true };
  if (query.search) {
    const safe = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { customerName: { $regex: safe, $options: "i" } },
      { customerEmail: { $regex: safe, $options: "i" } },
    ];
  }

  return filter;
}

/** Last millisecond of the calendar day for a date-like value. */
function endOfDay(value) {
  return new Date(new Date(value).getTime() + 24 * 60 * 60 * 1000 - 1);
}

/** Manager/admin events list: bookings in the active event pipeline. */
async function listEvents(user, query = {}) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const filter = buildFilter(user, { ...query, status: { $in: EVENT_STATUSES } });
  const page = query.page || 1;
  const limit = query.limit || 50;

  const [data, total] = await Promise.all([
    bookings.find(filter).sort({ eventDate: 1 }).skip((page - 1) * limit).limit(limit).toArray(),
    bookings.countDocuments(filter),
  ]);
  const docs = await hydrateBookings(data);
  return { data: docs.map(present), total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

/* ------------------------------ Status flow ----------------------------- */

async function updateStatus(id, user, newStatus) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const doc = await bookings.findOne({ _id: toObjectId(id) });
  if (!doc) throw new AppError("Booking not found", 404);

  assertAccess(doc, user);

  // Who is allowed to make this transition?
  const actorRole =
    user.role === "admin"
      ? // Admins may act like the manager of the booking (except customer cancel)
        newStatus === "Cancelled"
        ? String(doc.customerId) === String(user.id)
          ? "customer"
          : null
        : "manager"
      : user.role;

  const allowedRoles = (TRANSITIONS[doc.status] || {})[newStatus];
  if (!allowedRoles) {
    throw new AppError(
      `Cannot change status from "${doc.status}" to "${newStatus}".`,
      400
    );
  }
  if (!allowedRoles.includes(actorRole)) {
    throw new AppError(
      allowedRoles.includes("customer")
        ? "Only the booking customer can cancel a pending booking."
        : "Only the package manager can update the event progress.",
      403
    );
  }

  const updated = await bookings.findOneAndUpdate(
    { _id: toObjectId(id) },
    { $set: { status: newStatus, updatedAt: new Date() } },
    { returnDocument: "after" }
  );

  // Notifications to both parties
  const messages = {
    Confirmed: ["Booking confirmed", "Your booking has been confirmed by the manager. We look forward to serving you!"],
    Rejected: ["Booking rejected", "Unfortunately the manager could not accept your booking."],
    Cancelled: ["Booking cancelled", "Your booking has been cancelled."],
    Preparation: ["Event preparation started", "The team has started preparing for your event."],
    "In Progress": ["Event in progress", "Your event is now in progress. Enjoy!"],
    Completed: ["Event completed", "Your event has been completed. Thank you for choosing CaterPro!"],
  };
  const [title, message] = messages[newStatus] || ["Booking updated", `Booking status is now ${newStatus}.`];

  await createNotification(doc.customerId, "booking_status", title, message, doc._id);
  if (doc.managerId && String(doc.managerId) !== String(doc.customerId)) {
    await createNotification(
      doc.managerId,
      "booking_status",
      `Booking ${newStatus.toLowerCase()}`,
      `Booking for ${doc.customerName || "a customer"} (${doc.packageSnapshot?.name || "package"}) is now ${newStatus}.`,
      doc._id
    );
  }

  return present(updated);
}

/** Admin flags a booking as reported/needs review. */
async function reportBooking(id, user, reason) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const doc = await bookings.findOne({ _id: toObjectId(id) });
  if (!doc) throw new AppError("Booking not found", 404);

  const updated = await bookings.findOneAndUpdate(
    { _id: toObjectId(id) },
    {
      $set: {
        reported: { reason, reportedBy: String(user.id), reportedAt: new Date() },
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );
  return present(updated);
}

/* ------------------------------ Admin flags ------------------------------ */

/** Admin flags a booking as fraudulent / needs review ({ flagged: true, reason }). */
async function flagBooking(id, user, reason) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const doc = await bookings.findOne({ _id: toObjectId(id) });
  if (!doc) throw new AppError("Booking not found", 404);

  const updated = await bookings.findOneAndUpdate(
    { _id: toObjectId(id) },
    {
      $set: {
        flagged: true,
        flag: { reason, flaggedBy: String(user.id), flaggedAt: new Date(), resolved: false },
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );
  return present(updated);
}

/** Admin resolves a previous flag (keeps the history on the booking). */
async function resolveFlag(id, user, note = "") {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const doc = await bookings.findOne({ _id: toObjectId(id) });
  if (!doc) throw new AppError("Booking not found", 404);
  if (!doc.flagged) throw new AppError("This booking is not flagged.", 400);

  const updated = await bookings.findOneAndUpdate(
    { _id: toObjectId(id) },
    {
      $set: {
        flagged: false,
        flag: {
          ...(doc.flag || {}),
          resolved: true,
          resolvedBy: String(user.id),
          resolvedAt: new Date(),
          note,
        },
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );
  return present(updated);
}

/**
 * Admin cancels a fraudulent booking — only while it is still Pending or
 * Confirmed (later stages are real events in progress). A reason is required
 * and payment status is never touched.
 */
async function cancelFraudulent(id, user, reason) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const doc = await bookings.findOne({ _id: toObjectId(id) });
  if (!doc) throw new AppError("Booking not found", 404);
  if (!["Pending", "Confirmed"].includes(doc.status)) {
    throw new AppError(`Cannot cancel a booking in status "${doc.status}". Only Pending or Confirmed bookings can be cancelled as fraudulent.`, 409);
  }

  const updated = await bookings.findOneAndUpdate(
    { _id: toObjectId(id), status: { $in: ["Pending", "Confirmed"] } },
    {
      $set: {
        status: "Cancelled",
        cancellation: { reason, cancelledBy: String(user.id), cancelledAt: new Date(), type: "fraudulent" },
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );
  if (!updated) {
    throw new AppError("Booking status changed — only Pending or Confirmed bookings can be cancelled.", 409);
  }

  await createNotification(
    doc.customerId,
    "booking_status",
    "Booking cancelled",
    `Your booking has been cancelled by our team. Reason: ${reason}`,
    doc._id
  );

  return present(updated);
}

/** Admin booking detail: full booking + customer + manager + transactions. */
async function getBookingDetails(id) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const found = await bookings.findOne({ _id: toObjectId(id) });
  if (!found) throw new AppError("Booking not found", 404);
  const [doc] = await hydrateBookings([found]);

  const users = await collection(COLLECTIONS.USER);
  const payments = await collection(COLLECTIONS.PAYMENT);
  const userProjection = { name: 1, email: 1, image: 1, phone: 1, role: 1, status: 1, businessInfo: 1 };

  const findUser = (uid) =>
    uid
      ? users.findOne({ $or: [{ _id: toObjectId(uid) }, { id: String(uid) }] }, { projection: userProjection })
      : Promise.resolve(null);

  const [customer, manager, transactions] = await Promise.all([
    findUser(doc.customerId),
    findUser(doc.managerId),
    payments.find({ bookingId: String(doc._id) }).sort({ createdAt: -1 }).toArray(),
  ]);

  const presentUser = (u) =>
    u ? { id: String(u._id || u.id), name: u.name, email: u.email, image: u.image || "", phone: u.phone || "", role: u.role, status: u.status || "active", businessInfo: u.businessInfo || null } : null;

  return {
    ...present(doc),
    customer: presentUser(customer),
    manager: presentUser(manager),
    transactions: transactions.map(present),
  };
}

module.exports = {
  createBooking,
  getBookingById,
  getBookingDetails,
  listBookings,
  listEvents,
  updateStatus,
  reportBooking,
  flagBooking,
  resolveFlag,
  cancelFraudulent,
  assertAccess,
  createNotification,
  present,
  hydrateBookings,
  toEventDate,
  toObjectId,
  TRANSITIONS,
  EVENT_STATUSES,
};
