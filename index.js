const createApp = require("./src/app");
const env = require("./src/config/env");
const { getDb } = require("./src/config/db");
const { ensureIndexes } = require("./src/utils/ensureIndexes");

const app = createApp();

async function start() {
  try {
    await getDb();
    await ensureIndexes();
    console.log("Connected to MongoDB, indexes ensured.");
  } catch (err) {
    console.error("MongoDB connection failed:", err.message);
    // In serverless (Vercel) we still export the app; locally we exit loudly.
    if (env.NODE_ENV !== "production") process.exit(1);
  }

  app.listen(env.PORT, () => {
    console.log(`CaterPro server running on port ${env.PORT} (${env.NODE_ENV})`);
  });
}

if (require.main === module) {
  start();
}

module.exports = app;
