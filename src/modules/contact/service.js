const { collection, COLLECTIONS } = require("../../config/db");
const AppError = require("../../utils/AppError");

async function submitContact(data) {
  const contacts = await collection(COLLECTIONS.CONTACT);
  const doc = { ...data, read: false, createdAt: new Date() };
  const result = await contacts.insertOne(doc);
  return { id: String(result.insertedId), ...doc };
}

async function subscribe(email) {
  const newsletter = await collection(COLLECTIONS.NEWSLETTER);
  const existing = await newsletter.findOne({ email });
  if (existing) throw new AppError("This email is already subscribed.", 409);

  const doc = { email, subscribedAt: new Date() };
  const result = await newsletter.insertOne(doc);
  return { id: String(result.insertedId), ...doc };
}

module.exports = { submitContact, subscribe };
