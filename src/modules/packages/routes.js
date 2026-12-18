const router = require("express").Router();
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const verifyJWT = require("../../middlewares/verifyJWT");
const requireRole = require("../../middlewares/requireRole");
const optionalAuth = require("../../middlewares/optionalAuth");
const {
  createPackageSchema,
  updatePackageSchema,
  idParamSchema,
  listQuerySchema,
} = require("./schemas");

// Manager: own packages
router.get("/mine", verifyJWT, requireRole("manager", "admin"), controller.listMine);

// Admin: manage all packages
router.get("/admin", verifyJWT, requireRole("admin"), controller.listAll);

// Manager create (admin may also create)
router.post("/", verifyJWT, requireRole("manager", "admin"), validate(createPackageSchema), controller.create);

// Owner manager (or admin) update/delete
router.patch("/:id", verifyJWT, requireRole("manager", "admin"), validate(idParamSchema, { source: "params" }), validate(updatePackageSchema), controller.update);
router.delete("/:id", verifyJWT, requireRole("manager", "admin"), validate(idParamSchema, { source: "params" }), controller.remove);

module.exports = router;
