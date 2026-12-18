const router = require("express").Router();
const controller = require("./controller");
const validate = require("../../middlewares/validate");
const verifyJWT = require("../../middlewares/verifyJWT");
const { listSchema, idParamSchema } = require("./schemas");

router.get("/", verifyJWT, validate(listSchema, { source: "query" }), controller.list);
router.patch("/read-all", verifyJWT, controller.markAllRead);
router.patch("/:id/read", verifyJWT, validate(idParamSchema, { source: "params" }), controller.markRead);

module.exports = router;
