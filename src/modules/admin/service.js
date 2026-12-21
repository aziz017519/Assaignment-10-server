const analytics = require("../analytics/service");

/* ---------------------------- A: overview ------------------------------- */

/** GET /api/admin/stats — headline platform totals (aggregation pipelines). */
async function getStats() {
  return analytics.adminTotals();
}

/** GET /api/admin/analytics — zero-filled revenue, distributions, rankings. */
async function getAnalytics() {
  return analytics.adminAnalytics();
}

module.exports = {
  getStats,
  getAnalytics,
};
