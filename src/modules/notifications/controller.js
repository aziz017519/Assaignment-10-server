const service = require("./service");
const { ok } = require("../../utils/responses");

exports.list = async (req, res, next) => {
  try {
    const data = await service.list(req.user.id, req.query);
    return ok(res, data, "Notifications fetched");
  } catch (err) {
    return next(err);
  }
};

exports.markRead = async (req, res, next) => {
  try {
    const data = await service.markRead(req.user.id, req.params.id);
    return ok(res, data, "Notification marked as read");
  } catch (err) {
    return next(err);
  }
};

exports.markAllRead = async (req, res, next) => {
  try {
    const data = await service.markAllRead(req.user.id);
    return ok(res, data, "All notifications marked as read");
  } catch (err) {
    return next(err);
  }
};
