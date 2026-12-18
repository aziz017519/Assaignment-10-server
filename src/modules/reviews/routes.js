const router = require("express").Router();
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const verifyJWT = require("../../middlewares/verifyJWT");
const requireRole = require("../../middlewares/requireRole");
const { createReviewSchema, packageParamSchema, listQuerySchema } = require("./schemas");

// Public testimonials (home page) + per-package reviews
router.get("/", validate(listQuerySchema, { source: "query" }), controller.listPublic);
router.get("/package/:id", validate(packageParamSchema, { source: "params" }), validate(listQuerySchema, { source: "query" }), controller.listByPackage);

// Customer: own reviews
router.get("/mine", verifyJWT, requireRole("customer"), controller.listMine);

// Customer: review own Completed booking (one per booking)
router.post("/", verifyJWT, requireRole("customer"), validate(createReviewSchema), controller.create);

module.exports = router;
