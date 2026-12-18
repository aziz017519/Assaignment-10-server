const { ObjectId } = require("mongodb");
const { collection, COLLECTIONS } = require("../../config/db");
const AppError = require("../../utils/AppError");

function present(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest };
}

/**
 * Customer reviews their OWN booking — only when status is Completed.
 * One review per booking (unique index on bookingId).
 */
async function createReview(user, input) {
  const bookings = await collection(COLLECTIONS.BOOKING);
  const booking = await bookings.findOne({ _id: new ObjectId(input.bookingId) });

  if (!booking) throw new AppError("Booking not found", 404);
  if (String(booking.customerId) !== String(user.id)) {
    throw new AppError("You can only review your own bookings.", 403);
  }
  if (booking.status !== "Completed") {
    throw new AppError("You can only review a booking after the event is completed.", 400);
  }

  const reviews = await collection(COLLECTIONS.REVIEW);
  const existing = await reviews.findOne({ bookingId: String(input.bookingId) });
  if (existing) throw new AppError("You have already reviewed this booking.", 409);

  const doc = {
    bookingId: String(input.bookingId),
    packageId: String(booking.packageId),
    packageName: booking.packageSnapshot?.name || "",
    managerId: String(booking.managerId || ""),
    customerId: String(user.id),
    customerName: user.name || "Anonymous",
    rating: input.rating,
    comment: input.comment,
    createdAt: new Date(),
  };

  const result = await reviews.insertOne(doc);
  return present({ _id: result.insertedId, ...doc });
}

/** Public testimonials for the home page. */
async function listPublicReviews(query) {
  const reviews = await collection(COLLECTIONS.REVIEW);
  const filter = {};
  if (query.packageId) filter.packageId = String(query.packageId);

  const page = query.page;
  const limit = query.limit;
  const [data, total] = await Promise.all([
    reviews.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    reviews.countDocuments(filter),
  ]);

  return { data: data.map(present), total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

/** Reviews for a specific package with average rating. */
async function listByPackage(id, query) {
  const reviews = await collection(COLLECTIONS.REVIEW);
  const filter = { packageId: String(id) };

  const page = query.page;
  const limit = query.limit;
  const [data, total, agg] = await Promise.all([
    reviews.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    reviews.countDocuments(filter),
    reviews
      .aggregate([
        { $match: filter },
        { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  return {
    data: data.map(present),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    averageRating: agg[0] ? Number(agg[0].avg.toFixed(1)) : 0,
    ratingCount: agg[0]?.count || 0,
  };
}

async function listMine(userId, query) {
  const reviews = await collection(COLLECTIONS.REVIEW);
  const filter = { customerId: String(userId) };
  const page = query.page;
  const limit = query.limit;
  const [data, total] = await Promise.all([
    reviews.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    reviews.countDocuments(filter),
  ]);
  return { data: data.map(present), total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

module.exports = { createReview, listPublicReviews, listByPackage, listMine };
