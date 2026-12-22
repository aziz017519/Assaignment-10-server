const router = require("express").Router();
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const verifyJWT = require("../../middlewares/verifyJWT");
const requireRole = require("../../middlewares/requireRole");
const { createSessionSchema, verifySessionSchema, historyQuerySchema, idParamSchema } = require("./schemas");

// Stripe webhook — raw body is attached in src/app.js (must stay signature-verifiable)
router.post("/webhook", controller.webhook);

// Customer pays for their own Completed booking (amount recomputed server-side)
router.post("/create-session", verifyJWT, requireRole("customer"), validate(createSessionSchema), controller.createSession);

// Server-side verification of a checkout session with Stripe
router.post("/verify-session", verifyJWT, requireRole("customer"), validate(verifySessionSchema), controller.verifySession);

// Payment history: customer=own, manager=own bookings, admin=all (filters).
// "/my" and "/manager" MUST be registered before "/:id" — otherwise they are
// swallowed by the id route and rejected by idParamSchema (400 "Invalid id").
router.get("/", verifyJWT, validate(historyQuerySchema, { source: "query" }), controller.history);
router.get("/my", verifyJWT, validate(historyQuerySchema, { source: "query" }), controller.history);
router.get("/manager", verifyJWT, validate(historyQuerySchema, { source: "query" }), controller.history);
router.get("/:id", verifyJWT, validate(idParamSchema, { source: "params" }), controller.getById);

module.exports = router;
