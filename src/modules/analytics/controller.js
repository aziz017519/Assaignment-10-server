const service = require("./service");
const { ok } = require("../../utils/responses");

exports.getStats = async (req, res, next) => {
  try {
    const data = await service.getStats(req.user);
    return ok(res, { role: req.user.role, ...data }, "Analytics fetched");
  } catch (err) {
    return next(err);
  }
};
