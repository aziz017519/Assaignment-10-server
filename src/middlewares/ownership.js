const AppError = require("../utils/AppError");

/**
 * Ownership guard factory for bookings/packages style resources.
 * Usage: ensureOwnership((req) => ({ customerId: req.user.id, ... }), "booking")
 * The loader must return the document or null; throws 404 when missing,
 * 403 when the caller does not own it (admins always pass).
 */
function ensureOwnership(loader, resourceName = "resource") {
  return async (req, res, next) => {
    try {
      const doc = await loader(req);
      if (!doc) throw new AppError(`${capitalize(resourceName)} not found.`, 404);
      if (req.user.role !== "admin" && !isOwner(doc, req.user)) {
        throw new AppError(`You do not have access to this ${resourceName}.`, 403);
      }
      req.resource = doc;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

function isOwner(doc, user) {
  const ownerId = String(doc.customerId || doc.managerId || doc.ownerId || "");
  return ownerId === String(user.id);
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

module.exports = { ensureOwnership, isOwner };
