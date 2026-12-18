const verifyJWT = require("./verifyJWT");

/**
 * Attaches req.user when a valid token is present, but never rejects the request.
 * Used on public detail routes so owners can view their own hidden resources.
 * If the token is invalid/expired the request continues as anonymous.
 */
function optionalAuth(req, res, next) {
  if (!req.headers.authorization) return next();
  return verifyJWT(req, res, (err) => (err ? next() : next()));
}

module.exports = optionalAuth;
