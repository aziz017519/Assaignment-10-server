const service = require("./service");
const { ok } = require("../../utils/responses");

/* ---------------------------- A: overview ------------------------------- */

exports.stats = async (req, res, next) => {
  try {
    const data = await service.getStats();
    return ok(res, data, "Platform stats fetched");
  } catch (err) {
    return next(err);
  }
};

exports.analytics = async (req, res, next) => {
  try {
    const data = await service.getAnalytics();
    return ok(res, data, "Analytics fetched");
  } catch (err) {
    return next(err);
  }
};

/* ----------------------------- B: managers ------------------------------ */

exports.listManagers = async (req, res, next) => {
  try {
    const data = await service.listManagers(req.query);
    return ok(res, data, "Managers fetched");
  } catch (err) {
    return next(err);
  }
};

exports.createManager = async (req, res, next) => {
  try {
    const { user, promoted } = await service.createManager(req.body);
    return ok(res, user, promoted ? "User promoted to manager" : "Manager authorized", 201);
  } catch (err) {
    return next(err);
  }
};

exports.getManagerDetails = async (req, res, next) => {
  try {
    const data = await service.getManagerDetails(req.params.id);
    return ok(res, data, "Manager details fetched");
  } catch (err) {
    return next(err);
  }
};

exports.setManagerStatus = async (req, res, next) => {
  try {
    const data = await service.setManagerStatus(req.params.id, req.body.status, req.user);
    return ok(res, data, `Manager status set to ${req.body.status}`);
  } catch (err) {
    return next(err);
  }
};

/* ----------------------------- C: customers ----------------------------- */

exports.listCustomers = async (req, res, next) => {
  try {
    const data = await service.listCustomers(req.query);
    return ok(res, data, "Customers fetched");
  } catch (err) {
    return next(err);
  }
};

exports.getCustomerDetails = async (req, res, next) => {
  try {
    const data = await service.getCustomerDetails(req.params.id);
    return ok(res, data, "Customer details fetched");
  } catch (err) {
    return next(err);
  }
};

exports.changeUserRole = async (req, res, next) => {
  try {
    const data = await service.setUserRole(req.params.id, req.body.role, req.user);
    return ok(res, data, `User role changed to ${req.body.role}`);
  } catch (err) {
    return next(err);
  }
};

/* ------------------------------ D: packages ----------------------------- */

exports.listPackages = async (req, res, next) => {
  try {
    const data = await service.listPackages(req.query);
    return ok(res, data, "Packages fetched");
  } catch (err) {
    return next(err);
  }
};

exports.getPackage = async (req, res, next) => {
  try {
    const data = await service.getPackageDetails(req.params.id, req.user);
    return ok(res, data, "Package fetched");
  } catch (err) {
    return next(err);
  }
};

exports.updatePackage = async (req, res, next) => {
  try {
    const data = await service.updatePackage(req.params.id, req.user, req.body);
    return ok(res, data, "Package updated");
  } catch (err) {
    return next(err);
  }
};

exports.setPackageVisibility = async (req, res, next) => {
  try {
    const data = await service.setPackageVisibility(req.params.id, req.body.visibility);
    return ok(res, data, `Package visibility set to ${req.body.visibility}`);
  } catch (err) {
    return next(err);
  }
};

exports.setPackageFeatured = async (req, res, next) => {
  try {
    const data = await service.setPackageFeatured(req.params.id, req.body.isFeatured);
    return ok(res, data, req.body.isFeatured ? "Package featured" : "Package unfeatured");
  } catch (err) {
    return next(err);
  }
};

exports.removePackage = async (req, res, next) => {
  try {
    const result = await service.deletePackage(req.params.id, req.user);
    return ok(res, result, result.message);
  } catch (err) {
    return next(err);
  }
};

/* ----------------------------- E: categories ---------------------------- */

exports.listCategories = async (req, res, next) => {
  try {
    const data = await service.listCategories();
    return ok(res, data, "Categories fetched");
  } catch (err) {
    return next(err);
  }
};

exports.createCategory = async (req, res, next) => {
  try {
    const data = await service.createCategory(req.body);
    return ok(res, data, "Category created", 201);
  } catch (err) {
    return next(err);
  }
};

exports.updateCategory = async (req, res, next) => {
  try {
    const data = await service.updateCategory(req.params.id, req.body);
    return ok(res, data, "Category updated");
  } catch (err) {
    return next(err);
  }
};

exports.deleteCategory = async (req, res, next) => {
  try {
    await service.deleteCategory(req.params.id);
    return ok(res, null, "Category deleted");
  } catch (err) {
    return next(err);
  }
};

/* ------------------------------ F: bookings ----------------------------- */

exports.listBookings = async (req, res, next) => {
  try {
    const data = await service.listBookings(req.user, req.query);
    return ok(res, data, "Bookings fetched");
  } catch (err) {
    return next(err);
  }
};

exports.getBooking = async (req, res, next) => {
  try {
    const data = await service.getBookingDetails(req.params.id);
    return ok(res, data, "Booking fetched");
  } catch (err) {
    return next(err);
  }
};

exports.flagBooking = async (req, res, next) => {
  try {
    const data = await service.flagBooking(req.params.id, req.user, req.body.reason);
    return ok(res, data, "Booking flagged for review");
  } catch (err) {
    return next(err);
  }
};

exports.resolveBookingFlag = async (req, res, next) => {
  try {
    const data = await service.resolveBookingFlag(req.params.id, req.user, req.body.note);
    return ok(res, data, "Booking flag resolved");
  } catch (err) {
    return next(err);
  }
};

exports.cancelFraudulentBooking = async (req, res, next) => {
  try {
    const data = await service.cancelFraudulentBooking(req.params.id, req.user, req.body.reason);
    return ok(res, data, "Booking cancelled as fraudulent");
  } catch (err) {
    return next(err);
  }
};

/* --------------------------- G: transactions ---------------------------- */

exports.listTransactions = async (req, res, next) => {
  try {
    const data = await service.listTransactions(req.user, req.query);
    return ok(res, data, "Transactions fetched");
  } catch (err) {
    return next(err);
  }
};

exports.getTransaction = async (req, res, next) => {
  try {
    const data = await service.getTransactionDetails(req.user, req.params.id);
    return ok(res, data, "Transaction fetched");
  } catch (err) {
    return next(err);
  }
};

exports.getTransactionSummary = async (req, res, next) => {
  try {
    const data = await service.getTransactionSummary();
    return ok(res, data, "Transaction summary fetched");
  } catch (err) {
    return next(err);
  }
};

exports.listAwaitingPayment = async (req, res, next) => {
  try {
    const data = await service.listAwaitingPayment(req.query);
    return ok(res, data, "Completed bookings awaiting payment fetched");
  } catch (err) {
    return next(err);
  }
};
