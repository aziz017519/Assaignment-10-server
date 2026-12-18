const router = require("express").Router();
const { rateLimit } = require("express-rate-limit");
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const { contactSchema, newsletterSchema } = require("./schemas");

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many requests. Please try again later.", errors: null },
});

// Public contact form + newsletter signup
router.post("/", limiter, validate(contactSchema), controller.submit);
router.post("/newsletter", limiter, validate(newsletterSchema), controller.subscribe);

module.exports = router;
