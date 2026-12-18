const router = require("express").Router();
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const verifyJWT = require("../../middlewares/verifyJWT");
const requireRole = require("../../middlewares/requireRole");
const {
  updateProfileSchema,
  addManagerSchema,
  changeRoleSchema,
  statusSchema,
  listQuerySchema,
  idParamSchema,
} = require("./schemas");

// Profile — any authenticated user; role/status can never be changed here
router.get("/profile", verifyJWT, controller.getProfile);
router.patch("/profile", verifyJWT, validate(updateProfileSchema), controller.updateProfile);

// Admin: managers
router.get("/managers", verifyJWT, requireRole("admin"), validate(listQuerySchema, { source: "query" }), controller.listManagers);
router.post("/managers", verifyJWT, requireRole("admin"), validate(addManagerSchema), controller.addManager);
router.get("/managers/:id", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), controller.getManagerDetails);

// Admin: customers (search by name/email)
router.get("/customers", verifyJWT, requireRole("admin"), validate(listQuerySchema, { source: "query" }), controller.listCustomers);

// Admin: role / status changes
router.patch("/:id/role", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(changeRoleSchema), controller.changeRole);
router.patch("/:id/status", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(statusSchema), controller.changeStatus);

module.exports = router;
