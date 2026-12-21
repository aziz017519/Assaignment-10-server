const analytics = require("../analytics/service");
const users = require("../users/service");
const packages = require("../packages/service");
const categories = require("../categories/service");
const bookings = require("../bookings/service");
const payments = require("../payments/service");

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

/* ----------------------------- C: customers ----------------------------- */

async function listCustomers(query) {
  return users.listCustomers(query);
}

async function getCustomerDetails(id) {
  return users.getCustomerDetails(id);
}

/** Change a user's role — never the acting admin's own role. */
async function setUserRole(id, role, actor) {
  return users.changeRole(id, role, actor);
}

/* ------------------------------ D: packages ----------------------------- */

async function listPackages(query) {
  return packages.listAllPackages(query);
}

async function getPackageDetails(id, user) {
  return packages.getPackageById(id, user);
}

async function updatePackage(id, user, data) {
  return packages.updatePackage(id, user, data);
}

async function setPackageVisibility(id, visibility) {
  return packages.setVisibility(id, visibility);
}

async function setPackageFeatured(id, isFeatured) {
  return packages.setFeatured(id, isFeatured);
}

/** Soft-deletes (archives) when bookings exist so history stays intact. */
async function deletePackage(id, user) {
  return packages.deletePackage(id, user);
}

/* ----------------------------- E: categories ---------------------------- */

async function listCategories() {
  return categories.listCategories();
}

async function createCategory(data) {
  return categories.createCategory(data);
}

async function updateCategory(id, data) {
  return categories.updateCategory(id, data);
}

/** 409 when packages still use the category (handled in the categories module). */
async function deleteCategory(id) {
  return categories.deleteCategory(id);
}

/* ------------------------------ F: bookings ----------------------------- */

async function listBookings(user, query) {
  return bookings.listBookings(user, query);
}

async function getBookingDetails(id) {
  return bookings.getBookingDetails(id);
}

async function flagBooking(id, user, reason) {
  return bookings.flagBooking(id, user, reason);
}

async function resolveBookingFlag(id, user, note) {
  return bookings.resolveFlag(id, user, note);
}

/** Cancel a fraudulent Pending/Confirmed booking (reason required). */
async function cancelFraudulentBooking(id, user, reason) {
  return bookings.cancelFraudulent(id, user, reason);
}

/* --------------------------- G: transactions ---------------------------- */

async function listTransactions(user, query) {
  return payments.listPayments(user, query);
}

async function getTransactionDetails(user, id) {
  return payments.getPaymentDetail(user, id);
}

async function getTransactionSummary() {
  return payments.paymentSummary();
}

async function listAwaitingPayment(query) {
  return payments.listAwaitingPayment(query);
}

module.exports = {
  getStats,
  getAnalytics,
  listManagers,
  createManager,
  getManagerDetails,
  setManagerStatus,
  listCustomers,
  getCustomerDetails,
  setUserRole,
  listPackages,
  getPackageDetails,
  updatePackage,
  setPackageVisibility,
  setPackageFeatured,
  deletePackage,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  listBookings,
  getBookingDetails,
  flagBooking,
  resolveBookingFlag,
  cancelFraudulentBooking,
  listTransactions,
  getTransactionDetails,
  getTransactionSummary,
  listAwaitingPayment,
};
