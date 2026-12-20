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

/* ------------------------------ Admin: user ------------------------------ */

async function getUserById(id) {
  const users = await collection(COLLECTIONS.USER);
  const doc = await users.findOne({ $or: [{ _id: toObjectId(id) }, { id }] }, { projection: PUBLIC_PROJECTION });
  if (!doc) throw new AppError("User not found", 404);
  return doc;
}

/** Manager detail: profile + their packages + their bookings. */
async function getManagerDetails(id) {
  const user = await getUserById(id);
  if (user.role !== "manager") throw new AppError("User is not a manager", 400);

  const packages = await collection(COLLECTIONS.PACKAGE);
  const bookings = await collection(COLLECTIONS.BOOKING);

  const [pkgDocs, bookingDocs, bookingCount] = await Promise.all([
    packages.find({ managerId: String(id), deleted: { $ne: true } }).sort({ createdAt: -1 }).toArray(),
    bookings.find({ managerId: String(id) }).sort({ createdAt: -1 }).limit(20).toArray(),
    bookings.countDocuments({ managerId: String(id) }),
  ]);

  return {
    ...present(user),
    packages: pkgDocs.map(({ _id, ...rest }) => ({ id: String(_id), ...rest })),
    recentBookings: bookingDocs.map(({ _id, ...rest }) => ({ id: String(_id), ...rest })),
    totalBookings: bookingCount,
  };
}

async function changeRole(id, role) {
  const users = await collection(COLLECTIONS.USER);
  const updated = await users.findOneAndUpdate(
    { $or: [{ _id: toObjectId(id) }, { id }] },
    { $set: { role, updatedAt: new Date() } },
    { returnDocument: "after", projection: PUBLIC_PROJECTION }
  );
  if (!updated) throw new AppError("User not found", 404);
  return present(updated);
}

async function changeStatus(id, status) {
  const users = await collection(COLLECTIONS.USER);
  const updated = await users.findOneAndUpdate(
    { $or: [{ _id: toObjectId(id) }, { id }] },
    { $set: { status, updatedAt: new Date() } },
    { returnDocument: "after", projection: PUBLIC_PROJECTION }
  );
  if (!updated) throw new AppError("User not found", 404);
  return present(updated);
}

module.exports = {
  getProfile,
  updateProfile,
  listManagers,
  addManager,
  listCustomers,
  getUserById,
  getManagerDetails,
  changeRole,
  changeStatus,
  present,
};
