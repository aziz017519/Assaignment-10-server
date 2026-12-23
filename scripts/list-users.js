/* Read-only: list users (email/role) from the CaterPro Atlas DB. */
require("dotenv").config();
const { MongoClient } = require("mongodb");

async function main() {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.DB_NAME || "caterpro");
  const users = await db
    .collection("user")
    .find({}, { projection: { email: 1, name: 1, role: 1, status: 1 } })
    .toArray();
  console.log(JSON.stringify(users.map((u) => ({ email: u.email, name: u.name, role: u.role, status: u.status })), null, 2));
  await client.close();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
