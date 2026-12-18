const { ObjectId } = require("mongodb");
const { collection, COLLECTIONS } = require("../../config/db");
const AppError = require("../../utils/AppError");

function present(doc) {
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest };
}

async function list(userId, query) {
  const notifications = await collection(COLLECTIONS.NOTIFICATION);
  const filter = { userId: String(userId) };
  if (query.unreadOnly) filter.read = false;

  const page = query.page;
  const limit = query.limit;
  const [data, total, unread] = await Promise.all([
    notifications.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    notifications.countDocuments(filter),
    notifications.countDocuments({ userId: String(userId), read: false }),
  ]);

  return {
    data: data.map(present),
    total,
    unread,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

async function markRead(userId, id) {
  const notifications = await collection(COLLECTIONS.NOTIFICATION);
  const updated = await notifications.findOneAndUpdate(
    { _id: new ObjectId(id), userId: String(userId) },
    { $set: { read: true } },
    { returnDocument: "after" }
  );
  if (!updated) throw new AppError("Notification not found", 404);
  return present(updated);
}

async function markAllRead(userId) {
  const notifications = await collection(COLLECTIONS.NOTIFICATION);
  const result = await notifications.updateMany(
    { userId: String(userId), read: false },
    { $set: { read: true } }
  );
  return { modified: result.modifiedCount };
}

module.exports = { list, markRead, markAllRead };
