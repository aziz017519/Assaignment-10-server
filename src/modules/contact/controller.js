const service = require("./service");
const { ok } = require("../../utils/responses");

exports.submit = async (req, res, next) => {
  try {
    const data = await service.submitContact(req.body);
    return ok(res, data, "Thanks for reaching out! We'll get back to you soon.", 201);
  } catch (err) {
    return next(err);
  }
};

exports.subscribe = async (req, res, next) => {
  try {
    const data = await service.subscribe(req.body.email);
    return ok(res, data, "Subscribed to the newsletter!", 201);
  } catch (err) {
    return next(err);
  }
};
