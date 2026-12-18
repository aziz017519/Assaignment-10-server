const router = require("express").Router();
const { rateLimit } = require("express-rate-limit");
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const { chatSchema } = require("./schemas");

// Rate limit: 20 requests / 5 minutes / IP (AI calls are expensive)
const aiLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many AI requests. Please wait a few minutes and try again.", errors: null },
});

router.post("/chat", aiLimiter, validate(chatSchema), controller.chat);

module.exports = router;
