const service = require("./service");
const { ok } = require("../../utils/responses");

exports.chat = async (req, res, next) => {
  try {
    const data = await service.chat(req.body.messages);
    return ok(res, data, "OK");
  } catch (err) {
    return next(err);
  }
};
