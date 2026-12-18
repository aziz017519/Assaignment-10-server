const { ObjectId } = require("mongodb");
const { collection, COLLECTIONS } = require("../../config/db");
const AppError = require("../../utils/AppError");

function toObjectId(id) {
  return ObjectId.isValid(id) ? new ObjectId(id) : id;
}

/* --------------------------------- Admin --------------------------------- */

async function adminStats() {
  const [users, packages, bookings, payments] = await Promise.all([
    collection(COLLECTIONS.USER),
    collection(COLLECTIONS.PACKAGE),
    collection(COLLECTIONS.BOOKING),
    collection(COLLECTIONS.PAYMENT),
  ]);

  const [
    customers,
    managers,
    packageCount,
    bookingCount,
    completedCount,
    revenueAgg,
    monthlyRevenue,
    statusDistribution,
    popularPackages,
    awaitingPayment,
    successfulTxns,
  ] = await Promise.all([
    users.countDocuments({ role: "customer" }),
    users.countDocuments({ role: "manager" }),
    packages.countDocuments({ deleted: { $ne: true } }),
    bookings.countDocuments({}),
    bookings.countDocuments({ status: "Completed" }),
    // Total revenue actually received (verified payments only)
    payments.aggregate([{ $match: { status: "Succeeded" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]).toArray(),
    // Monthly revenue for the last 12 months
    payments
      .aggregate([
        { $match: { status: "Succeeded" } },
        {
          $group: {
            _id: { year: { $year: "$paidAt" }, month: { $month: "$paidAt" } },
            total: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        { $limit: 12 },
      ])
      .toArray(),
    bookings
      .aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ])
      .toArray(),
    bookings
      .aggregate([
        { $match: { deleted: { $ne: true } } },
        { $group: { _id: "$packageId", name: { $first: "$packageSnapshot.name" }, bookings: { $sum: 1 }, guests: { $sum: "$guestCount" } } },
        { $sort: { bookings: -1 } },
        { $limit: 5 },
      ])
      .toArray(),
    bookings.countDocuments({ status: "Completed", paymentStatus: "Unpaid" }),
    payments.countDocuments({ status: "Succeeded" }),
  ]);

  return {
    totals: {
      customers,
      managers,
      packages: packageCount,
      bookings: bookingCount,
      completedEvents: completedCount,
      totalRevenue: Number((revenueAgg[0]?.total || 0).toFixed(2)),
    },
    monthlyRevenue: monthlyRevenue.map((m) => ({
      year: m._id.year,
      month: m._id.month,
      total: Number(m.total.toFixed(2)),
      count: m.count,
    })),
    bookingStatusDistribution: statusDistribution.map((s) => ({ status: s._id || "Unknown", count: s.count })),
    mostPopularPackages: popularPackages.map((p) => ({
      packageId: p._id,
      name: p.name || "Unknown package",
      bookings: p.bookings,
      totalGuests: p.guests,
    })),
    completedAwaitingPayment: awaitingPayment,
    successfulTransactions: successfulTxns,
  };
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
    payments
      .aggregate([
        { $match: { managerId, status: "Succeeded" } },
        {
          $group: {
            _id: { year: { $year: "$paidAt" }, month: { $month: "$paidAt" } },
            total: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        { $limit: 12 },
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
    monthlyRevenue: monthlyRevenue.map((m) => ({
      year: m._id.year,
      month: m._id.month,
      total: Number(m.total.toFixed(2)),
      count: m.count,
    })),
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

module.exports = { getStats, adminStats, managerStats, customerStats };
