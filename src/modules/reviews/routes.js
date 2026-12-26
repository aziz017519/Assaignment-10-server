const router = require("express").Router();
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const verifyJWT = require("../../middlewares/verifyJWT");
const requireRole = require("../../middlewares/requireRole");
const { createReviewSchema, packageParamSchema, listQuerySchema, managerListQuerySchema } = require("./schemas");

// Public testimonials (home page) + per-package reviews
router.get("/", validate(listQuerySchema, { source: "query" }), controller.listPublic);
router.get("/package/:id", validate(packageParamSchema, { source: "params" }), validate(listQuerySchema, { source: "query" }), controller.listByPackage);

// Customer: own reviews
router.get("/mine", verifyJWT, requireRole("customer"), controller.listMine);

// Manager: reviews on their own packages (dashboard list, ?limit up to 100)
router.get("/manager", verifyJWT, requireRole("manager", "admin"), validate(managerListQuerySchema, { source: "query" }), controller.listForManager);

// Customer: review own Completed booking (one per booking)
router.post("/", verifyJWT, requireRole("customer"), validate(createReviewSchema), controller.create);

module.exports = router;
