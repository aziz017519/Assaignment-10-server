const router = require("express").Router();
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const verifyJWT = require("../../middlewares/verifyJWT");
const requireRole = require("../../middlewares/requireRole");
const { createCategorySchema, updateCategorySchema, idParamSchema } = require("./schemas");

// Public read
router.get("/", controller.list);
router.get("/:id", validate(idParamSchema, { source: "params" }), controller.getById);

// Admin-only writes
router.post(
  "/",
  verifyJWT,
  requireRole("admin"),
  validate(createCategorySchema),
  controller.create
);
router.patch(
  "/:id",
  verifyJWT,
  requireRole("admin"),
  validate(idParamSchema, { source: "params" }),
  validate(updateCategorySchema),
  controller.update
);
router.delete(
  "/:id",
  verifyJWT,
  requireRole("admin"),
  validate(idParamSchema, { source: "params" }),
  controller.remove
);

module.exports = router;
