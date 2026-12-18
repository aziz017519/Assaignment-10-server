/**
 * Test helper: starts an in-memory MongoDB and points MONGODB_URI at it.
 * Usage: node scripts/dev-server.js   (used by `npm run dev:test`)
 */
const path = require("path");
const fs = require("fs");

async function main() {
  const { MongoMemoryServer } = require("mongodb-memory-server");
  const mongod = await MongoMemoryServer.create({
    instance: { port: 27017 },
    binary: { version: process.env.MONGOMS_VERSION || "6.0.20" },
  });
  const uri = mongod.getUri();

  // Write a temp .env for the test run (never committed)
  const envPath = path.join(__dirname, "..", ".env.local");
  const dotenv = require("dotenv");
  const existing = fs.existsSync(envPath) ? dotenv.parse(fs.readFileSync(envPath)) : {};

  const merged = {
    ...existing,
    MONGODB_URI: uri,
    DB_NAME: "caterpro_test",
    PORT: process.env.PORT || "5000",
  };
  const content = Object.entries(merged)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  fs.writeFileSync(envPath, content);

  console.log(`[test-db] memory mongod at ${uri}`);
  console.log(`[test-db] env written to .env.local`);

  // Load env then start the app
  process.env.MONGODB_URI = uri;
  process.env.DB_NAME = "caterpro_test";
  require("dotenv").config({ path: envPath, override: true });

  const createApp = require("../src/app");
  const { ensureIndexes } = require("../src/utils/ensureIndexes");
  const { getDb } = require("../src/config/db");
  await getDb();
  await ensureIndexes();

  const app = createApp();
  const port = process.env.PORT || 5000;
  const server = app.listen(port, () => console.log(`[test-db] server on http://localhost:${port}`));

  const shutdown = async () => {
    server.close();
    await mongod.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
