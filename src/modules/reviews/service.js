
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
 * One review per booking.
 */
async function createReview(user, input) {
  if (!ObjectId.isValid(input.bookingId)) {
    throw new AppError("Invalid booking ID", 400);
  }

  const bookings = await collection(COLLECTIONS.BOOKING);
  const booking = await bookings.findOne({
    _id: new ObjectId(input.bookingId),
  });

  if (!booking) throw new AppError("Booking not found", 404);

  if (String(booking.customerId) !== String(user.id)) {
    throw new AppError("You can only review your own bookings.", 403);
  }

  if (booking.status !== "Completed") {
    throw new AppError(
      "You can only review a booking after the event is completed.",
      400
    );
  }

  const reviews = await collection(COLLECTIONS.REVIEW);
  const existing = await reviews.findOne({
    bookingId: String(input.bookingId),
  });

  if (existing) {
    throw new AppError("You have already reviewed this booking.", 409);
  }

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

  if (query.packageId) {
    filter.packageId = String(query.packageId);
  }

  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;

  const [data, total] = await Promise.all([
    reviews
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    reviews.countDocuments(filter),
  ]);

  return {
    data: data.map(present),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

/** Reviews for a specific package with average rating. */
async function listByPackage(id, query) {
  const reviews = await collection(COLLECTIONS.REVIEW);
  const filter = { packageId: String(id) };

  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;

  const [data, total, agg] = await Promise.all([
    reviews
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),

    reviews.countDocuments(filter),

    reviews.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          avg: { $avg: "$rating" },
          count: { $sum: 1 },
        },
      },
    ]).toArray(),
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

/** Customer's own reviews. */
async function listMine(userId, query) {
  const reviews = await collection(COLLECTIONS.REVIEW);
  const filter = { customerId: String(userId) };

  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;

  const [data, total] = await Promise.all([
    reviews
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    reviews.countDocuments(filter),
  ]);

  return {
    data: data.map(present),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

/** Manager's reviews for their own packages only. */
async function listManagerReviews(managerId, query) {
  const reviews = await collection(COLLECTIONS.REVIEW);
  const filter = { managerId: String(managerId) };

  const page = Number(query.page) || 1;
  const limit = Math.min(Number(query.limit) || 100, 100);

  const [data, total, agg] = await Promise.all([
    reviews
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),

    reviews.countDocuments(filter),

    reviews.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          averageRating: { $avg: "$rating" },
          totalReviews: { $sum: 1 },
        },
      },
    ]).toArray(),
  ]);

  return {
    data: data.map(present),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    averageRating: agg[0]
      ? Number(agg[0].averageRating.toFixed(1))
      : 0,
    totalReviews: agg[0]?.totalReviews || 0,
  };
}

module.exports = {
  createReview,
  listPublicReviews,
  listByPackage,
  listMine,
  listManagerReviews,
};
