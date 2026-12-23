const router = require("express").Router();
const { rateLimit } = require("express-rate-limit");
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const { chatSchema } = require("./schemas");

// Rate limit: 15 requests / 5 minutes / IP (assistant calls up to 2 Gemini requests each)
const assistantLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many assistant requests. Please wait a few minutes and try again.",
    errors: null,
  },
});

router.post("/chat", assistantLimiter, validate(chatSchema), controller.chat);

module.exports = router;
