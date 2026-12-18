const AppError = require("../utils/AppError");

/**
 * Role guard. Run AFTER verifyJWT.
 * Usage: router.get("/", verifyJWT, requireRole("admin"), handler)
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError("Authentication required.", 401));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError("You do not have permission to perform this action.", 403));
    }
    return next();
  };
}

module.exports = requireRole;
