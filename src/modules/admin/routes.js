const router = require("express").Router();
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const verifyJWT = require("../../middlewares/verifyJWT");
const requireRole = require("../../middlewares/requireRole");
const {
  listQuerySchema,
  addManagerSchema,
  changeRoleSchema,
  statusSchema,
  idParamSchema,
} = require("./schemas");

/**
 * All admin endpoints live here:
 *   verifyJWT (signature + fresh DB status re-check) -> requireRole("admin")
 * Every write is zod-validated; every list is paginated.
 */

// A. Overview + analytics
router.get("/stats", verifyJWT, requireRole("admin"), controller.stats);
router.get("/analytics", verifyJWT, requireRole("admin"), controller.analytics);

// B. Managers (search + status filter, paginated)
router.get("/managers", verifyJWT, requireRole("admin"), validate(listQuerySchema, { source: "query" }), controller.listManagers);
router.post("/managers", verifyJWT, requireRole("admin"), validate(addManagerSchema), controller.createManager);
router.get("/managers/:id", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), controller.getManagerDetails);
router.patch("/managers/:id/status", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(statusSchema), controller.setManagerStatus);

// C. Customers (search, paginated) + role changes (never your own role)
router.get("/customers", verifyJWT, requireRole("admin"), validate(listQuerySchema, { source: "query" }), controller.listCustomers);
router.get("/customers/:id", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), controller.getCustomerDetails);
router.patch("/users/:id/role", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(changeRoleSchema), controller.changeUserRole);

module.exports = router;
