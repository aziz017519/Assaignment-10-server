const router = require("express").Router();
const controller = require("./controller");
const verifyJWT = require("../../middlewares/verifyJWT");
const requireRole = require("../../middlewares/requireRole");

/**
 * All admin endpoints live here:
 *   verifyJWT (signature + fresh DB status re-check) -> requireRole("admin")
 * Every write is zod-validated; every list is paginated.
 */

// A. Overview + analytics
router.get("/stats", verifyJWT, requireRole("admin"), controller.stats);
router.get("/analytics", verifyJWT, requireRole("admin"), controller.analytics);

module.exports = router;
