const router = require("express").Router();
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const verifyJWT = require("../../middlewares/verifyJWT");
const requireRole = require("../../middlewares/requireRole");
const {
  createBookingSchema,
  statusSchema,
  reportSchema,
  listQuerySchema,
  idParamSchema,
} = require("./schemas");

// Customer creates a booking (totalAmount is calculated server-side)
router.post("/", verifyJWT, requireRole("customer", "admin"), validate(createBookingSchema), controller.create);

// Role-scoped listing: customer=own, manager=own packages, admin=all (with search/filters)
router.get("/", verifyJWT, validate(listQuerySchema, { source: "query" }), controller.list);

// Manager/admin: active events pipeline
router.get("/events", verifyJWT, requireRole("manager", "admin"), controller.events);

// Single booking (ownership enforced in service)
router.get("/:id", verifyJWT, validate(idParamSchema, { source: "params" }), controller.getById);

// Status transitions (Pending -> Confirmed/Rejected/Cancelled -> Preparation -> In Progress -> Completed)
router.patch("/:id/status", verifyJWT, validate(idParamSchema, { source: "params" }), validate(statusSchema), controller.updateStatus);

// Admin: flag a booking for review
router.post("/:id/report", verifyJWT, requireRole("admin"), validate(idParamSchema, { source: "params" }), validate(reportSchema), controller.report);

module.exports = router;
