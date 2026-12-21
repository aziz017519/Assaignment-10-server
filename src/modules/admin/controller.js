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
