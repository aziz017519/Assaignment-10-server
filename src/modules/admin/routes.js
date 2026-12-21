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
  packageListQuerySchema,
  updatePackageSchema,
  createCategorySchema,
  updateCategorySchema,
  visibilitySchema,
  featuredSchema,
  bookingListQuerySchema,
  flagSchema,
  resolveSchema,
  cancelFraudulentSchema,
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

// D. Packages (search + category/manager/visibility filters, paginated)
router.get("/packages", verifyJWT, requireRole("admin"), validate(packageListQuerySchema, { source: "query" }), controller.listPackages);
router.get("/packages/:id", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), controller.getPackage);
router.patch("/packages/:id", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(updatePackageSchema), controller.updatePackage);
router.patch("/packages/:id/visibility", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(visibilitySchema), controller.setPackageVisibility);
router.patch("/packages/:id/featured", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(featuredSchema), controller.setPackageFeatured);
router.delete("/packages/:id", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), controller.removePackage);

// E. Categories — CRUD here; public reads stay at GET /api/categories
router.get("/categories", verifyJWT, requireRole("admin"), controller.listCategories);
router.post("/categories", verifyJWT, requireRole("admin"), validate(createCategorySchema), controller.createCategory);
router.patch("/categories/:id", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(updateCategorySchema), controller.updateCategory);
router.delete("/categories/:id", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), controller.deleteCategory);

// F. Bookings — search (customer name/email) + manager, event-date range,
//    payment status and booking status filters. Admins can flag/resolve and
//    cancel fraudulent Pending/Confirmed bookings — never mark one Paid.
router.get("/bookings", verifyJWT, requireRole("admin"), validate(bookingListQuerySchema, { source: "query" }), controller.listBookings);
router.get("/bookings/:id", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), controller.getBooking);
router.patch("/bookings/:id/flag", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(flagSchema), controller.flagBooking);
router.patch("/bookings/:id/resolve", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(resolveSchema), controller.resolveBookingFlag);
router.patch("/bookings/:id/cancel", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(cancelFraudulentSchema), controller.cancelFraudulentBooking);

module.exports = router;
