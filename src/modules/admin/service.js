const analytics = require("../analytics/service");
const users = require("../users/service");

/* ---------------------------- A: overview ------------------------------- */

/** GET /api/admin/stats — headline platform totals (aggregation pipelines). */
async function getStats() {
  return analytics.adminTotals();
}

/** GET /api/admin/analytics — zero-filled revenue, distributions, rankings. */
async function getAnalytics() {
  return analytics.adminAnalytics();
}

/* ----------------------------- B: managers ------------------------------ */

async function listManagers(query) {
  return users.listManagers(query);
}

/** Create a new manager account or promote an existing user by email. */
async function createManager(data) {
  return users.addManager(data);
}

async function getManagerDetails(id) {
  return users.getManagerDetails(id);
}

/** Activate/deactivate a manager (also toggles package visibility). */
async function setManagerStatus(id, status, actor) {
  return users.changeStatus(id, status, actor);
}

module.exports = {
  getStats,
  getAnalytics,
  listManagers,
  createManager,
  getManagerDetails,
  setManagerStatus,
};
