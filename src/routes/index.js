const express = require("express");
const { getDb } = require("../config/db");

const router = express.Router();

// Mount modules (added phase by phase)
router.use("/categories", require("../modules/categories/routes"));
router.use("/packages", require("../modules/packages/routes"));
router.use("/bookings", require("../modules/bookings/routes"));
router.use("/payments", require("../modules/payments/routes"));
router.use("/users", require("../modules/users/routes"));
router.use("/reviews", require("../modules/reviews/routes"));
router.use("/ai", require("../modules/ai/routes"));
router.use("/assistant", require("../modules/assistant/routes"));
router.use("/contact", require("../modules/contact/routes"));
router.use("/analytics", require("../modules/analytics/routes"));
router.use("/notifications", require("../modules/notifications/routes"));
router.use("/admin", require("../modules/admin/routes"));

// Lightweight API status (no auth)
router.get("/health", async (req, res) => {
  let dbStatus = "down";
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    dbStatus = "up";
  } catch (err) {
    dbStatus = "down";
  }
  res.status(dbStatus === "up" ? 200 : 503).json({
    success: dbStatus === "up",
    message: dbStatus === "up" ? "API healthy" : "Database unreachable",
    data: { db: dbStatus, uptime: process.uptime() },
  });
});

module.exports = router;
