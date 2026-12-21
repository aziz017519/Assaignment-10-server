/**
 * Creates indexes for every collection. Idempotent — safe to run on each cold start.
 */
const { collection, COLLECTIONS } = require("../config/db");

async function ensureIndexes() {
  const [categories, packages, bookings, payments, notifications, reviews, contacts, newsletter, users] =
    await Promise.all([
      collection(COLLECTIONS.CATEGORY),
      collection(COLLECTIONS.PACKAGE),
      collection(COLLECTIONS.BOOKING),
      collection(COLLECTIONS.PAYMENT),
      collection(COLLECTIONS.NOTIFICATION),
      collection(COLLECTIONS.REVIEW),
      collection(COLLECTIONS.CONTACT),
      collection(COLLECTIONS.NEWSLETTER),
      collection(COLLECTIONS.USER),
    ]);

  await Promise.all([
    // Categories
    categories.createIndex({ name: 1 }, { unique: true }),

    // Packages: search / filter / sort indexes
    packages.createIndex({ name: "text", description: "text" }),
    packages.createIndex({ name: 1 }),
    packages.createIndex({ categoryId: 1 }),
    packages.createIndex({ pricePerPerson: 1 }),
    packages.createIndex({ status: 1, deleted: 1 }),
    packages.createIndex({ managerId: 1, deleted: 1 }),
    packages.createIndex({ featured: 1, status: 1 }),
    packages.createIndex({ visibility: 1, deleted: 1 }),

    // Bookings: ownership + filtering
    bookings.createIndex({ customerId: 1, createdAt: -1 }),
    bookings.createIndex({ managerId: 1, createdAt: -1 }),
    bookings.createIndex({ status: 1 }),
    bookings.createIndex({ paymentStatus: 1 }),
    bookings.createIndex({ eventDate: 1 }),
    bookings.createIndex({ packageId: 1 }),
    // Admin list: status + payment filters, awaiting-payment and flag filters
    bookings.createIndex({ status: 1, paymentStatus: 1 }),
    bookings.createIndex({ flagged: 1 }),

    // Payments: unique transactionId, prevent parallel payments per booking
    // (activeBookingKey exists only while a Pending/Succeeded transaction holds the slot)
    payments.createIndex({ transactionId: 1 }, { unique: true }),
    payments.createIndex({ activeBookingKey: 1 }, { unique: true, sparse: true }),
    payments.createIndex({ customerId: 1, createdAt: -1 }),
    payments.createIndex({ status: 1 }),
    payments.createIndex({ stripeSessionId: 1 }, { sparse: true }),
    // Admin transactions: manager filter + monthly revenue window (status, paidAt)
    payments.createIndex({ managerId: 1, createdAt: -1 }),
    payments.createIndex({ status: 1, paidAt: 1 }),

    // Notifications
    notifications.createIndex({ userId: 1, read: 1, createdAt: -1 }),

    // Reviews: one review per booking
    reviews.createIndex({ bookingId: 1 }, { unique: true }),
    reviews.createIndex({ packageId: 1, createdAt: -1 }),
    reviews.createIndex({ customerId: 1 }),

    // Contact / newsletter
    newsletter.createIndex({ email: 1 }, { unique: true }),

    // Better Auth user collection extras (email is already unique via Better Auth)
    users.createIndex({ role: 1, status: 1 }),
    users.createIndex({ name: 1 }),
    // Admin paginated lists: role filter + newest-first sort
    users.createIndex({ role: 1, createdAt: -1 }),
  ]);
}

module.exports = { ensureIndexes };
