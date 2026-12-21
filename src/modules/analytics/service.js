const { ObjectId } = require("mongodb");
const { collection, COLLECTIONS } = require("../../config/db");
const AppError = require("../../utils/AppError");

function toObjectId(id) {
  return ObjectId.isValid(id) ? new ObjectId(id) : id;
}

/* ------------------------------- Aggregation ----------------------------- */

/** First day of the month `months - 1` months before the current month. */
function monthsAgoStart(months = 12) {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
}

/**
 * Turn grouped { _id: { year, month }, total, count } rows into a contiguous
 * array of the last `months` calendar months, zero-filling months with no data
 * so charts never show gaps.
 */
function zeroFillMonths(rows, months = 12) {
  const byKey = new Map(rows.map((r) => [`${r._id?.year}-${r._id?.month}`, r]));
  const out = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const row = byKey.get(`${year}-${month}`);
    out.push({ year, month, total: Number((row?.total || 0).toFixed(2)), count: row?.count || 0 });
  }
  return out;
}

/* --------------------------------- Admin --------------------------------- */

/** Headline platform totals — GET /api/admin/stats. */
async function adminTotals() {
  const [users, packages, bookings, payments] = await Promise.all([
    collection(COLLECTIONS.USER),
    collection(COLLECTIONS.PACKAGE),
    collection(COLLECTIONS.BOOKING),
    collection(COLLECTIONS.PAYMENT),
  ]);

  const [customers, managers, packageCount, bookingCount, completedCount, revenueAgg, successfulTxns] =
    await Promise.all([
      users.countDocuments({ role: "customer" }),
      users.countDocuments({ role: "manager" }),
      packages.countDocuments({ deleted: { $ne: true } }),
      bookings.countDocuments({}),
      bookings.countDocuments({ status: "Completed" }),
      // Total revenue actually received (verified payments only)
      payments.aggregate([{ $match: { status: "Succeeded" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]).toArray(),
      payments.countDocuments({ status: "Succeeded" }),
    ]);

  return {
    customers,
    managers,
    packages: packageCount,
    bookings: bookingCount,
    completedEvents: completedCount,
    totalRevenue: Number((revenueAgg[0]?.total || 0).toFixed(2)),
    successfulTransactions: successfulTxns,
  };
}

/** Deep dashboard analytics — GET /api/admin/analytics (aggregation pipelines). */
async function adminAnalytics() {
  const [users, bookings, payments] = await Promise.all([
    collection(COLLECTIONS.USER),
    collection(COLLECTIONS.BOOKING),
    collection(COLLECTIONS.PAYMENT),
  ]);

  const since = monthsAgoStart(12);

  const [
    monthlyRevenue,
    statusDistribution,
    popularPackages,
    perManagerRows,
    awaitingCount,
    awaitingDocs,
  ] = await Promise.all([
    // Monthly revenue for the last 12 months (window bounded in the pipeline)
    payments
      .aggregate([
        { $match: { status: "Succeeded", paidAt: { $gte: since } } },
        {
          $group: {
            _id: { year: { $year: "$paidAt" }, month: { $month: "$paidAt" } },
            total: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
      ])
      .toArray(),
    bookings
      .aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ])
      .toArray(),
    // Top 5 most popular packages by booking count
    bookings
      .aggregate([
        { $match: { deleted: { $ne: true } } },
        { $group: { _id: "$packageId", name: { $first: "$packageSnapshot.name" }, bookings: { $sum: 1 }, guests: { $sum: "$guestCount" } } },
        { $sort: { bookings: -1 } },
        { $limit: 5 },
      ])
      .toArray(),
    // Bookings per manager
    bookings
      .aggregate([
        {
          $group: {
            _id: "$managerId",
            bookings: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
          },
        },
        { $sort: { bookings: -1 } },
      ])
      .toArray(),
    bookings.countDocuments({ status: "Completed", paymentStatus: "Unpaid" }),
    bookings.find({ status: "Completed", paymentStatus: "Unpaid" }).sort({ updatedAt: -1 }).limit(20).toArray(),
  ]);

  // Enrich per-manager rows with the user record (name/email/status)
  const managerIds = perManagerRows.map((r) => String(r._id || "")).filter(Boolean);
  const objectIds = managerIds.filter(ObjectId.isValid).map(toObjectId);
  const userDocs = managerIds.length
    ? await users
        .find(
          { $or: [{ _id: { $in: objectIds } }, { id: { $in: managerIds } }] },
          { projection: { name: 1, email: 1, image: 1, status: 1 } }
        )
        .toArray()
    : [];
  const userById = new Map(userDocs.map((u) => [String(u._id || u.id), u]));

  return {
    monthlyRevenue: zeroFillMonths(monthlyRevenue),
    bookingStatusDistribution: statusDistribution.map((s) => ({ status: s._id || "Unknown", count: s.count })),
    mostPopularPackages: popularPackages.map((p) => ({
      packageId: p._id,
      name: p.name || "Unknown package",
      bookings: p.bookings,
      totalGuests: p.guests,
    })),
    bookingsPerManager: perManagerRows.map((r) => {
      const u = userById.get(String(r._id || ""));
      return {
        managerId: String(r._id || ""),
        name: u?.name || "Unknown manager",
        email: u?.email || "",
        status: u?.status || "",
        bookings: r.bookings,
        completed: r.completed,
      };
    }),
    completedAwaitingPayment: {
      count: awaitingCount,
      data: awaitingDocs.map(({ _id, ...rest }) => ({ id: String(_id), ...rest })),
    },
  };
}

/** Combined admin view used by the role-aware GET /api/analytics endpoint. */
async function adminStats() {
  const [totals, analytics] = await Promise.all([adminTotals(), adminAnalytics()]);
  return { totals, ...analytics };
}

/* -------------------------------- Manager -------------------------------- */

async function managerStats(user) {
  const [packages, bookings, payments] = await Promise.all([
    collection(COLLECTIONS.PACKAGE),
    collection(COLLECTIONS.BOOKING),
    collection(COLLECTIONS.PAYMENT),
  ]);

  const managerId = String(user.id);
  const match = { managerId };

  const [
    packageCount,
    bookingCount,
    confirmedCount,
    completedCount,
    revenueAgg,
    awaitingPayment,
    monthlyRevenue,
    statusDistribution,
    popularPackages,
    successfulTxns,
  ] = await Promise.all([
    packages.countDocuments({ managerId, deleted: { $ne: true } }),
    bookings.countDocuments(match),
    bookings.countDocuments({ ...match, status: "Confirmed" }),
    bookings.countDocuments({ ...match, status: "Completed" }),
    payments.aggregate([{ $match: { managerId, status: "Succeeded" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]).toArray(),
    bookings.countDocuments({ ...match, status: "Completed", paymentStatus: "Unpaid" }),
    // Monthly revenue for the last 12 months (window bounded in the pipeline)
    payments
      .aggregate([
        { $match: { managerId, status: "Succeeded", paidAt: { $gte: monthsAgoStart(12) } } },
        {
          $group: {
            _id: { year: { $year: "$paidAt" }, month: { $month: "$paidAt" } },
            total: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
      ])
      .toArray(),
    bookings
      .aggregate([
        { $match: match },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ])
      .toArray(),
    bookings
      .aggregate([
        { $match: match },
        { $group: { _id: "$packageId", name: { $first: "$packageSnapshot.name" }, bookings: { $sum: 1 }, guests: { $sum: "$guestCount" } } },
        { $sort: { bookings: -1 } },
        { $limit: 5 },
      ])
      .toArray(),
    payments.countDocuments({ managerId, status: "Succeeded" }),
  ]);

  return {
    totals: {
      packages: packageCount,
      bookingRequests: bookingCount,
      confirmed: confirmedCount,
      completed: completedCount,
      totalRevenue: Number((revenueAgg[0]?.total || 0).toFixed(2)),
      completedAwaitingPayment: awaitingPayment,
      successfulTransactions: successfulTxns,
    },
    monthlyRevenue: zeroFillMonths(monthlyRevenue),
    bookingStatusDistribution: statusDistribution.map((s) => ({ status: s._id || "Unknown", count: s.count })),
    popularPackages: popularPackages.map((p) => ({
      packageId: p._id,
      name: p.name || "Unknown package",
      bookings: p.bookings,
      totalGuests: p.guests,
    })),
  };
}

/* -------------------------------- Customer ------------------------------- */

async function customerStats(user) {
  const [bookings, payments] = await Promise.all([
    collection(COLLECTIONS.BOOKING),
    collection(COLLECTIONS.PAYMENT),
  ]);

  const match = { customerId: String(user.id) };

  const [total, pending, confirmed, completed, paidAgg, recent] = await Promise.all([
    bookings.countDocuments(match),
    bookings.countDocuments({ ...match, status: "Pending" }),
    bookings.countDocuments({ ...match, status: "Confirmed" }),
    bookings.countDocuments({ ...match, status: "Completed" }),
    payments.aggregate([{ $match: { customerId: String(user.id), status: "Succeeded" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]).toArray(),
    bookings.find(match).sort({ createdAt: -1 }).limit(5).toArray(),
  ]);

  return {
    totals: {
      bookings: total,
      pending,
      confirmed,
      completed,
      totalAmountPaid: Number((paidAgg[0]?.total || 0).toFixed(2)),
    },
    recentBookings: recent.map(({ _id, ...rest }) => ({
      id: String(_id),
      ...rest,
      paymentStatusLabel:
        rest.status === "Completed" && rest.paymentStatus === "Unpaid" ? "Awaiting Payment" : rest.paymentStatus,
    })),
  };
}

/** Role-aware entry point. */
async function getStats(user) {
  if (user.role === "admin") return adminStats();
  if (user.role === "manager") return managerStats(user);
  if (user.role === "customer") return customerStats(user);
  throw new AppError("Unknown role", 403);
}

module.exports = {
  getStats,
  adminStats,
  adminTotals,
  adminAnalytics,
  managerStats,
  customerStats,
};
