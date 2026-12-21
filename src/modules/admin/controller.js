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
