const router = require("express").Router();
const controller = require("./controller");
const verifyJWT = require("../../middlewares/verifyJWT");

// Role-aware analytics: admin / manager / customer dashboards
router.get("/", verifyJWT, controller.getStats);

module.exports = router;
