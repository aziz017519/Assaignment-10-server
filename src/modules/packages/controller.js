const service = require("./service");
const { ok } = require("../../utils/responses");
const AppError = require("../../utils/AppError");

/* --------------------------- Manager endpoints --------------------------- */

exports.create = async (req, res, next) => {
  try {
    const data = await service.createPackage(req.user.id, req.body);
    return ok(res, data, "Package created", 201);
  } catch (err) {
    return next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    const data = await service.updatePackage(req.params.id, req.user, req.body);
    return ok(res, data, "Package updated");
  } catch (err) {
    return next(err);
  }
};

exports.remove = async (req, res, next) => {
  try {
    const result = await service.deletePackage(req.params.id, req.user);
    return ok(res, result, result.message);
  } catch (err) {
    return next(err);
  }
};

exports.listMine = async (req, res, next) => {
  try {
    const data = await service.listOwnPackages(req.user.id, req.query);
    return ok(res, data, "Your packages fetched");
  } catch (err) {
    return next(err);
  }
};

/* ----------------------------- Public reads ----------------------------- */

exports.list = async (req, res, next) => {
  try {
    const data = await service.listPublicPackages(req.query);
    return ok(res, data, "Packages fetched");
  } catch (err) {
    return next(err);
  }
};

exports.featured = async (req, res, next) => {
  try {
    const data = await service.listFeaturedPackages();
    return ok(res, data, "Featured packages fetched");
  } catch (err) {
    return next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const data = await service.getPackageById(req.params.id, req.user || null);
    return ok(res, data, "Package fetched");
  } catch (err) {
    return next(err);
  }
};

/* ------------------------------- Admin ---------------------------------- */

exports.listAll = async (req, res, next) => {
  try {
    const data = await service.listAllPackages(req.query);
    return ok(res, data, "All packages fetched");
  } catch (err) {
    return next(err);
  }
};
