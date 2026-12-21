const { ObjectId } = require("mongodb");
const { collection, COLLECTIONS } = require("../../config/db");
const AppError = require("../../utils/AppError");

const pkgCollection = () => collection(COLLECTIONS.PACKAGE);

function toObjectId(id) {
  return ObjectId.isValid(id) ? new ObjectId(id) : id;
}

/** Strip Mongo-only fields for API responses. */
function present(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest };
}

/* ----------------------------- Manager CRUD ----------------------------- */

async function createPackage(managerId, data) {
  const categories = await collection(COLLECTIONS.CATEGORY);
  const category = await categories.findOne({ _id: toObjectId(data.categoryId) });
  if (!category) throw new AppError("Category not found", 404);

  const pkgs = await pkgCollection();
  const doc = {
    name: data.name,
    description: data.description,
    categoryId: String(data.categoryId),
    categoryName: category.name,
    image: data.image || "",
    images: data.images || [],
    pricePerPerson: data.pricePerPerson,
    minGuests: data.minGuests,
    menuItems: data.menuItems.map((m, i) => ({ id: m.id || `item_${Date.now()}_${i}`, ...m })),
    additionalInfo: data.additionalInfo || "",
    status: data.status || "published",
    visibility: data.status || "published",
    featured: false,
    deleted: false,
    archived: false,
    managerId: String(managerId),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const result = await pkgs.insertOne(doc);
  return present({ _id: result.insertedId, ...doc });
}

async function updatePackage(id, user, data) {
  const pkgs = await pkgCollection();
  const existing = await pkgs.findOne({ _id: toObjectId(id) });
  if (!existing || existing.deleted) throw new AppError("Package not found", 404);

  // Only the owning manager or an admin may edit
  if (user.role !== "admin" && String(existing.managerId) !== String(user.id)) {
    throw new AppError("You can only edit your own packages.", 403);
  }

  const updates = { ...data, updatedAt: new Date() };
  if (data.categoryId) {
    const categories = await collection(COLLECTIONS.CATEGORY);
    const category = await categories.findOne({ _id: toObjectId(data.categoryId) });
    if (!category) throw new AppError("Category not found", 404);
    updates.categoryId = String(data.categoryId);
    updates.categoryName = category.name;
  }
  if (data.status) updates.visibility = data.status;
  if (data.menuItems) {
    updates.menuItems = data.menuItems.map((m, i) => ({ id: m.id || `item_${Date.now()}_${i}`, ...m }));
  }

  const updated = await pkgs.findOneAndUpdate(
    { _id: toObjectId(id) },
    { $set: updates },
    { returnDocument: "after" }
  );
  return present(updated);
}

/**
 * Delete: soft-delete (archive) when bookings reference the package so booking
 * history is preserved; hard delete only when there are no bookings.
 */
async function deletePackage(id, user) {
  const pkgs = await pkgCollection();
  const existing = await pkgs.findOne({ _id: toObjectId(id) });
  if (!existing || existing.deleted) throw new AppError("Package not found", 404);

  if (user.role !== "admin" && String(existing.managerId) !== String(user.id)) {
    throw new AppError("You can only delete your own packages.", 403);
  }

  const bookings = await collection(COLLECTIONS.BOOKING);
  const bookingCount = await bookings.countDocuments({ packageId: String(id) });

  if (bookingCount > 0) {
    // Soft delete — archive so existing bookings keep their history
    await pkgs.updateOne(
      { _id: toObjectId(id) },
      { $set: { deleted: true, archived: true, status: "hidden", visibility: "hidden", updatedAt: new Date() } }
    );
    return { softDeleted: true, message: "Package archived (it has existing bookings)." };
  }

  await pkgs.deleteOne({ _id: toObjectId(id) });
  return { softDeleted: false, message: "Package permanently deleted." };
}

/** Manager's own packages including hidden/archived. */
async function listOwnPackages(managerId, query = {}) {
  const pkgs = await pkgCollection();
  const filter = { managerId: String(managerId), deleted: { $ne: true } };
  if (query.status) filter.status = query.status;

  // Query params arrive as strings when no validation middleware runs —
  // coerce before handing them to the Mongo cursor.
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 50));
  const [data, total] = await Promise.all([
    pkgs.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    pkgs.countDocuments(filter),
  ]);

  return {
    data: data.map(present),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

/* ------------------------------ Public reads ---------------------------- */

/** Public package listing: search, category, price range, sort, pagination. */
async function listPublicPackages(query) {
  const pkgs = await pkgCollection();
  const filter = { deleted: { $ne: true }, status: "published" };

  if (query.search) {
    // case-insensitive regex on name (works alongside the text index)
    const safe = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.name = { $regex: safe, $options: "i" };
  }
  if (query.category) {
    if (ObjectId.isValid(query.category)) filter.categoryId = String(query.category);
    else filter.categoryName = { $regex: `^${query.category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" };
  }
  if (query.minPrice != null || query.maxPrice != null) {
    filter.pricePerPerson = {};
    if (query.minPrice != null) filter.pricePerPerson.$gte = query.minPrice;
    if (query.maxPrice != null) filter.pricePerPerson.$lte = query.maxPrice;
  }

  const sortMap = {
    price_asc: { pricePerPerson: 1 },
    price_desc: { pricePerPerson: -1 },
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
  };

  const page = query.page;
  const limit = query.limit;
  const [data, total] = await Promise.all([
    pkgs.find(filter).sort(sortMap[query.sort] || { createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    pkgs.countDocuments(filter),
  ]);

  return {
    data: data.map(present),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

/**
 * Public "Featured" selection for the home page:
 *  1. published, non-deleted, non-archived packages flagged featured,
 *     ranked by booking count desc, then createdAt desc, up to `limit`;
 *  2. if fewer than `limit` are flagged, fill with the latest published
 *     packages so the section is never empty while packages exist.
 */
async function listFeaturedPackages(limit = 6) {
  const pkgs = await pkgCollection();
  const base = { deleted: { $ne: true }, archived: { $ne: true }, status: "published" };

  // Popularity ranking: bookings per package.
  const bookings = await collection(COLLECTIONS.BOOKING);
  const counts = await bookings
    .aggregate([{ $group: { _id: "$packageId", count: { $sum: 1 } } }])
    .toArray();
  const bookingCount = new Map(counts.map((c) => [String(c._id), c.count]));

  const byPopularity = (a, b) => {
    const diff =
      (bookingCount.get(String(b._id)) ?? 0) - (bookingCount.get(String(a._id)) ?? 0);
    if (diff !== 0) return diff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  };

  const featured = (
    await pkgs.find({ ...base, featured: true }).toArray()
  )
    .sort(byPopularity)
    .slice(0, limit);

  if (featured.length >= limit) return featured.map(present);

  // Fallback: top up with the latest published packages.
  const fill = await pkgs
    .find({ ...base, _id: { $nin: featured.map((p) => p._id) } })
    .sort({ createdAt: -1 })
    .limit(limit - featured.length)
    .toArray();

  return [...featured, ...fill].map(present);
}

/** Public package detail, joined with manager business info. */
async function getPackageById(id, user = null) {
  const pkgs = await pkgCollection();
  const doc = await pkgs.findOne({ _id: toObjectId(id) });

  const notFound = new AppError("Package not found", 404);
  if (!doc) throw notFound;
  // Archived (soft-deleted) packages stay visible to admins so they can audit
  // booking history; everyone else gets a 404.
  if (doc.deleted && user?.role !== "admin") throw notFound;

  const isOwner = user && (user.role === "admin" || String(doc.managerId) === String(user.id));
  if (doc.status !== "published" && !isOwner) throw notFound;

  // Manager business info
  const users = await collection(COLLECTIONS.USER);
  const manager = await users.findOne(
    { $or: [{ _id: toObjectId(doc.managerId) }, { id: doc.managerId }] },
    { projection: { name: 1, email: 1, image: 1, phone: 1, businessInfo: 1 } }
  );

  const { _id, ...rest } = doc;
  return {
    id: String(_id),
    ...rest,
    manager: manager
      ? {
          id: String(manager._id || manager.id),
          name: manager.name,
          image: manager.image || "",
          businessInfo: manager.businessInfo || null,
        }
      : null,
  };
}

/** Admin: list all packages (incl. hidden/archived) with search + filters. */
async function listAllPackages(query) {
  const pkgs = await pkgCollection();
  const filter = {};
  if (query.search) {
    const safe = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.name = { $regex: safe, $options: "i" };
  }
  if (query.status) filter.status = query.status;
  if (query.visibility) filter.visibility = query.visibility;
  if (query.managerId) filter.managerId = String(query.managerId);
  if (query.category) {
    if (ObjectId.isValid(query.category)) filter.categoryId = String(query.category);
    else filter.categoryName = query.category;
  }

  // Coerce pagination params (query strings are strings until validated).
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 10));
  const [data, total] = await Promise.all([
    pkgs.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    pkgs.countDocuments(filter),
  ]);

  return {
    data: data.map(present),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

/** Fetch multiple packages by id (used by bookings to build snapshots). */
async function getPackagesByIds(ids) {
  const pkgs = await pkgCollection();
  const objectIds = ids.filter(ObjectId.isValid).map(toObjectId);
  return pkgs.find({ _id: { $in: objectIds } }).toArray();
}

/* ------------------------------ Admin toggles ---------------------------- */

async function requireExistingPackage(id) {
  const pkgs = await pkgCollection();
  const doc = await pkgs.findOne({ _id: toObjectId(id) });
  if (!doc || doc.deleted) throw new AppError("Package not found", 404);
  return { pkgs, doc };
}

/** Admin publishes/unpublishes a package (status + visibility stay in sync). */
async function setVisibility(id, visibility) {
  const { pkgs } = await requireExistingPackage(id);
  const updated = await pkgs.findOneAndUpdate(
    { _id: toObjectId(id) },
    { $set: { visibility, status: visibility, updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  return present(updated);
}

/** Admin flags/unflags a package for the public "Featured" section. */
async function setFeatured(id, isFeatured) {
  const { pkgs } = await requireExistingPackage(id);
  const updated = await pkgs.findOneAndUpdate(
    { _id: toObjectId(id) },
    { $set: { featured: isFeatured, updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  return present(updated);
}

module.exports = {
  createPackage,
  updatePackage,
  deletePackage,
  listOwnPackages,
  listPublicPackages,
  listFeaturedPackages,
  getPackageById,
  listAllPackages,
  getPackagesByIds,
  setVisibility,
  setFeatured,
  present,
  toObjectId,
};
