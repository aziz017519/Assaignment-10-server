const { ObjectId } = require("mongodb");
const crypto = require("crypto");
const { collection, COLLECTIONS } = require("../../config/db");
const AppError = require("../../utils/AppError");

function toObjectId(id) {
  return ObjectId.isValid(id) ? new ObjectId(id) : id;
}

/** Safe public projection — never expose password hashes / internal auth fields. */
const PUBLIC_PROJECTION = {
  name: 1,
  email: 1,
  image: 1,
  phone: 1,
  role: 1,
  status: 1,
  businessInfo: 1,
  createdAt: 1,
  emailVerified: 1,
};

function present(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  const out = { id: String(_id), ...rest };
  delete out.password;
  delete out.passwordHash;
  return out;
}

/* -------------------------------- Profile -------------------------------- */

async function getProfile(userId) {
  const users = await collection(COLLECTIONS.USER);
  const doc = await users.findOne({ $or: [{ _id: toObjectId(userId) }, { id: userId }] });
  if (!doc) throw new AppError("User not found", 404);
  return present(doc);
}

/**
 * Update own profile. role/status/email can never be changed here —
 * the schema strips them and only whitelisted fields are written.
 */
async function updateProfile(userId, data) {
  const users = await collection(COLLECTIONS.USER);
  const updates = { updatedAt: new Date() };

  // Only whitelisted fields — role/status are intentionally absent
  if (data.name !== undefined) updates.name = data.name;
  if (data.image !== undefined) updates.image = data.image;
  if (data.phone !== undefined) updates.phone = data.phone;
  if (data.businessInfo !== undefined) updates.businessInfo = data.businessInfo;

  const updated = await users.findOneAndUpdate(
    { $or: [{ _id: toObjectId(userId) }, { id: userId }] },
    { $set: updates },
    { returnDocument: "after" }
  );
  if (!updated) throw new AppError("User not found", 404);
  return present(updated);
}

/* ---------------------------- Admin: managers ---------------------------- */

async function listManagers(query) {
  const users = await collection(COLLECTIONS.USER);
  const filter = { role: "manager" };
  if (query.status) filter.status = query.status;
  if (query.search) {
    const safe = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [{ name: { $regex: safe, $options: "i" } }, { email: { $regex: safe, $options: "i" } }];
  }

  const page = query.page;
  const limit = query.limit;
  const [data, total] = await Promise.all([
    users.find(filter, { projection: PUBLIC_PROJECTION }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    users.countDocuments(filter),
  ]);
  return { data: data.map(present), total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

/**
 * Admin authorizes a manager: promotes an existing user by email, or creates
 * a new user record with role=manager (password accounts are handled by
 * Better Auth on the client; an optional password creates the credential too).
 */
async function addManager(data) {
  const users = await collection(COLLECTIONS.USER);

  const existing = await users.findOne({ email: data.email });
  if (existing) {
    if (existing.role === "manager" && existing.status === "active") {
      throw new AppError("This user is already an active manager.", 409);
    }
    const promoted = await users.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          role: "manager",
          status: "active",
          ...(data.businessInfo ? { businessInfo: data.businessInfo } : {}),
          ...(data.phone ? { phone: data.phone } : {}),
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after", projection: PUBLIC_PROJECTION }
    );
    return { user: present(promoted), promoted: true };
  }

  const now = new Date();
  const doc = {
    name: data.name,
    email: data.email,
    phone: data.phone || "",
    role: "manager",
    status: "active",
    businessInfo: data.businessInfo || null,
    image: "",
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  };

  const result = await users.insertOne(doc);

  // Optional: create the Better Auth credential so the manager can sign in
  // immediately. Better Auth reads credentials from the `account`
  // collection (providerId "credential") — a passwordHash on the user doc
  // is never checked. Hash must match @better-auth/utils/password:
  // scrypt N=16384, r=16, p=1, dkLen=64, stored as `hexSalt:hexKey`.
  if (data.password) {
    const salt = crypto.randomBytes(16).toString("hex");
    const key = await new Promise((resolve, reject) => {
      crypto.scrypt(
        data.password.normalize("NFKC"),
        salt,
        64,
        { N: 16384, r: 16, p: 1, maxmem: 128 * 16384 * 16 * 2 },
        (err, buf) => (err ? reject(err) : resolve(buf)),
      );
    });
    const accounts = await collection(COLLECTIONS.ACCOUNT);
    await accounts.insertOne({
      accountId: String(result.insertedId),
      providerId: "credential",
      userId: result.insertedId,
      password: `${salt}:${key.toString("hex")}`,
      createdAt: now,
      updatedAt: now,
    });
  }

  return { user: present({ _id: result.insertedId, ...doc }), promoted: false };
}

/* --------------------------- Admin: customers ---------------------------- */

async function listCustomers(query) {
  const users = await collection(COLLECTIONS.USER);
  const filter = { role: "customer" };
  if (query.status) filter.status = query.status;
  if (query.search) {
    const safe = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [{ name: { $regex: safe, $options: "i" } }, { email: { $regex: safe, $options: "i" } }];
  }

  const page = query.page;
  const limit = query.limit;
  const [data, total] = await Promise.all([
    users.find(filter, { projection: PUBLIC_PROJECTION }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    users.countDocuments(filter),
  ]);
  return { data: data.map(present), total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

/** Customer detail: profile + booking summary + money spent + recent bookings. */
async function getCustomerDetails(id) {
  const user = await getUserById(id);
  if (user.role !== "customer") throw new AppError("User is not a customer", 400);

  const bookings = await collection(COLLECTIONS.BOOKING);
  const payments = await collection(COLLECTIONS.PAYMENT);
  const customerId = String(id);

  const [total, statusRows, spentAgg, txnCount, recent] = await Promise.all([
    bookings.countDocuments({ customerId }),
    bookings
      .aggregate([{ $match: { customerId } }, { $group: { _id: "$status", count: { $sum: 1 } } }, { $sort: { count: -1 } }])
      .toArray(),
    payments
      .aggregate([{ $match: { customerId, status: "Succeeded" } }, { $group: { _id: null, total: { $sum: "$amount" } } }])
      .toArray(),
    payments.countDocuments({ customerId, status: "Succeeded" }),
    bookings.find({ customerId }).sort({ createdAt: -1 }).limit(10).toArray(),
  ]);

  return {
    ...present(user),
    bookingSummary: {
      total,
      byStatus: statusRows.map((s) => ({ status: s._id || "Unknown", count: s.count })),
      totalSpent: Number((spentAgg[0]?.total || 0).toFixed(2)),
      transactions: txnCount,
    },
    recentBookings: recent.map(({ _id, ...rest }) => ({ id: String(_id), ...rest })),
  };
}

/* ------------------------------ Admin: user ------------------------------ */

async function getUserById(id) {
  const users = await collection(COLLECTIONS.USER);
  const doc = await users.findOne({ $or: [{ _id: toObjectId(id) }, { id }] }, { projection: PUBLIC_PROJECTION });
  if (!doc) throw new AppError("User not found", 404);
  return doc;
}

/** Manager detail: profile + their packages + their bookings + revenue. */
async function getManagerDetails(id) {
  const user = await getUserById(id);
  if (user.role !== "manager") throw new AppError("User is not a manager", 400);

  const packages = await collection(COLLECTIONS.PACKAGE);
  const bookings = await collection(COLLECTIONS.BOOKING);
  const payments = await collection(COLLECTIONS.PAYMENT);

  const managerId = String(id);
  const [pkgDocs, bookingDocs, bookingCount, revenueAgg, txnCount] = await Promise.all([
    packages.find({ managerId, deleted: { $ne: true } }).sort({ createdAt: -1 }).toArray(),
    bookings.find({ managerId }).sort({ createdAt: -1 }).limit(20).toArray(),
    bookings.countDocuments({ managerId }),
    // Revenue the manager has actually received (verified payments)
    payments
      .aggregate([{ $match: { managerId, status: "Succeeded" } }, { $group: { _id: null, total: { $sum: "$amount" } } }])
      .toArray(),
    payments.countDocuments({ managerId, status: "Succeeded" }),
  ]);

  return {
    ...present(user),
    packages: pkgDocs.map(({ _id, ...rest }) => ({ id: String(_id), ...rest })),
    recentBookings: bookingDocs.map(({ _id, ...rest }) => ({ id: String(_id), ...rest })),
    totalBookings: bookingCount,
    revenue: {
      total: Number((revenueAgg[0]?.total || 0).toFixed(2)),
      transactions: txnCount,
    },
  };
}

/**
 * Count of OTHER active admins — used to prevent locking the platform out
 * of its own admin access (last-admin protection).
 */
async function countOtherActiveAdmins(excludeId) {
  const users = await collection(COLLECTIONS.USER);
  return users.countDocuments({
    role: "admin",
    status: "active",
    _id: { $ne: toObjectId(excludeId) },
  });
}

async function changeRole(id, role, actor = null) {
  // An admin can never change their own role (self-demote / escalate guard)
  if (actor && String(actor.id) === String(id)) {
    throw new AppError("You cannot change your own role.", 403);
  }

  const users = await collection(COLLECTIONS.USER);
  const target = await users.findOne({ $or: [{ _id: toObjectId(id) }, { id }] });
  if (!target) throw new AppError("User not found", 404);

  // Last-admin protection: never demote the final active admin
  if (target.role === "admin" && role !== "admin") {
    const others = await countOtherActiveAdmins(target._id);
    if (others === 0) throw new AppError("Cannot demote the last active admin.", 409);
  }

  const updated = await users.findOneAndUpdate(
    { $or: [{ _id: toObjectId(id) }, { id }] },
    { $set: { role, updatedAt: new Date() } },
    { returnDocument: "after", projection: PUBLIC_PROJECTION }
  );
  if (!updated) throw new AppError("User not found", 404);
  return present(updated);
}

/**
 * Activate/deactivate a user.
 * - an admin can never deactivate themselves (last-admin lockout guard)
 * - deactivating a manager immediately hides their packages from every
 *   public listing (verifyJWT re-checks status on each request, so the
 *   manager themselves is blocked right away)
 * - reactivating restores only the packages hidden by this action
 */
async function changeStatus(id, status, actor = null) {
  if (actor && String(actor.id) === String(id) && status !== "active") {
    throw new AppError("You cannot deactivate your own account.", 403);
  }

  const users = await collection(COLLECTIONS.USER);
  const target = await users.findOne({ $or: [{ _id: toObjectId(id) }, { id }] });
  if (!target) throw new AppError("User not found", 404);

  // Last-admin protection: never deactivate the final active admin
  if (target.role === "admin" && status !== "active") {
    const others = await countOtherActiveAdmins(target._id);
    if (others === 0) throw new AppError("Cannot deactivate the last active admin.", 409);
  }

  const updated = await users.findOneAndUpdate(
    { $or: [{ _id: toObjectId(id) }, { id }] },
    { $set: { status, updatedAt: new Date() } },
    { returnDocument: "after", projection: PUBLIC_PROJECTION }
  );
  if (!updated) throw new AppError("User not found", 404);

  // Manager visibility side-effect on the packages collection
  if (target.role === "manager") {
    const packages = await collection(COLLECTIONS.PACKAGE);
    if (status !== "active") {
      await packages.updateMany(
        { managerId: String(target._id), deleted: { $ne: true }, status: "published" },
        { $set: { status: "hidden", visibility: "hidden", hiddenByAdmin: true, updatedAt: new Date() } }
      );
    } else {
      await packages.updateMany(
        { managerId: String(target._id), hiddenByAdmin: true },
        { $set: { status: "published", visibility: "published" }, $unset: { hiddenByAdmin: "" } }
      );
    }
  }

  return present(updated);
}

module.exports = {
  getProfile,
  updateProfile,
  listManagers,
  addManager,
  listCustomers,
  getCustomerDetails,
  getUserById,
  getManagerDetails,
  changeRole,
  changeStatus,
  present,
};
