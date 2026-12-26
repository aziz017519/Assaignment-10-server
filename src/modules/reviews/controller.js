const service = require("./service");
const { ok } = require("../../utils/responses");

exports.create = async (req, res, next) => {
  try {
    const data = await service.createReview(req.user, req.body);
    return ok(res, data, "Review submitted", 201);
  } catch (err) {
    return next(err);
  }
};

exports.listPublic = async (req, res, next) => {
  try {
    const data = await service.listPublicReviews(req.query);
    return ok(res, data, "Testimonials fetched");
  } catch (err) {
    return next(err);
  }
};

exports.listByPackage = async (req, res, next) => {
  try {
    const data = await service.listByPackage(req.params.id, req.query);
    return ok(res, data, "Package reviews fetched");
  } catch (err) {
    return next(err);
  }
};

exports.listMine = async (req, res, next) => {
  try {
    const data = await service.listMine(req.user.id, req.query);
    return ok(res, data, "Your reviews fetched");
  } catch (err) {
    return next(err);
  }
};

exports.listForManager = async (req, res, next) => {
  try {
    const data = await service.listManagerReviews(req.user.id, req.query);
    return ok(res, data, "Reviews fetched");
  } catch (err) {
    return next(err);
  }
};
