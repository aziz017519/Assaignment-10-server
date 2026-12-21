const service = require("./service");
const { ok } = require("../../utils/responses");

/* -------------------------------- Profile -------------------------------- */

exports.getProfile = async (req, res, next) => {
  try {
    const data = await service.getProfile(req.user.id);
    return ok(res, data, "Profile fetched");
  } catch (err) {
    return next(err);
  }
};

exports.updateProfile = async (req, res, next) => {
  try {
    const data = await service.updateProfile(req.user.id, req.body);
    return ok(res, data, "Profile updated");
  } catch (err) {
    return next(err);
  }
};

/* ------------------------------ Admin: managers --------------------------- */

exports.listManagers = async (req, res, next) => {
  try {
    const data = await service.listManagers(req.query);
    return ok(res, data, "Managers fetched");
  } catch (err) {
    return next(err);
  }
};

exports.addManager = async (req, res, next) => {
  try {
    const { user, promoted } = await service.addManager(req.body);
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

/* ----------------------------- Admin: customers --------------------------- */

exports.listCustomers = async (req, res, next) => {
  try {
    const data = await service.listCustomers(req.query);
    return ok(res, data, "Customers fetched");
  } catch (err) {
    return next(err);
  }
};

/* ------------------------------ Admin: users ------------------------------ */

exports.changeRole = async (req, res, next) => {
  try {
    const data = await service.changeRole(req.params.id, req.body.role, req.user);
    return ok(res, data, `User role changed to ${req.body.role}`);
  } catch (err) {
    return next(err);
  }
};

exports.changeStatus = async (req, res, next) => {
  try {
    const data = await service.changeStatus(req.params.id, req.body.status, req.user);
    return ok(res, data, `User status set to ${req.body.status}`);
  } catch (err) {
    return next(err);
  }
};
