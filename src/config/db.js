const { MongoClient } = require("mongodb");
const env = require("./env");

/**
 * Cached MongoDB connection, serverless friendly (Vercel cold starts).
 * The connection promise is stored on `global` so warm invocations reuse it.
 */
let cached = global._caterproMongo;
if (!cached) {
  cached = global._caterproMongo = { client: null, promise: null };
}

async function getClient() {
  if (cached.client) return cached.client;
  if (!cached.promise) {
    const client = new MongoClient(env.MONGODB_URI, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 10000,
    });
    cached.promise = client
      .connect()
      .then((c) => {
        cached.client = c;
        return c;
      })
      .catch((err) => {
        cached.promise = null;
        throw err;
      });
  }
  return cached.promise;
}

async function getDb() {
  const client = await getClient();
  return client.db(env.DB_NAME);
}

/** Get a collection by name from the shared database. */
async function collection(name) {
  const db = await getDb();
  return db.collection(name);
}

const COLLECTIONS = {
  USER: "user", // Better Auth "user" collection (role/status/phone/businessInfo live here)
  CATEGORY: "categories",
  PACKAGE: "packages",
  BOOKING: "bookings",
  PAYMENT: "payments",
  NOTIFICATION: "notifications",
  REVIEW: "reviews",
  CONTACT: "contacts",
  NEWSLETTER: "newsletter",
  ACCOUNT: "account", // Better Auth credential store (email/password sign-in)
};

module.exports = { getDb, getClient, collection, COLLECTIONS };
