const { createRemoteJWKSet, jwtVerify } = require("jose");
const env = require("../config/env");
const { collection, COLLECTIONS } = require("../config/db");
const AppError = require("../utils/AppError");

/**
 * Better Auth issues JWTs in the Next.js client app; this server only verifies them.
 * JWKS comes from CLIENT_URL/api/auth/jwks and is cached by `jose`
 * (in-memory + cooldown, so it is refetched only when keys rotate).
 */
let jwks = null;
function getJwks() {
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${env.CLIENT_URL}/api/auth/jwks`), {
      cooldownDuration: 30_000, // refetch at most every 30s on unknown kids
      cacheMaxAge: 10 * 60 * 1000, // cache keys for 10 minutes
      timeoutDuration: 5_000,
    });
  }
  return jwks;
}

/**
 * Express middleware: verifies the Better Auth JWT (signature, issuer, audience)
 * and attaches `req.user` with fresh role/status from the database so that
 * deactivated users are blocked immediately.
 */
async function verifyJWT(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const [scheme, token] = header.split(" ");
    if (scheme !== "Bearer" || !token) {
      throw new AppError("Authentication required. Please log in.", 401);
    }

    let payload;
    try {
      const { payload: verified } = await jwtVerify(token, getJwks(), {
        issuer: env.BETTER_AUTH_JWT_ISSUER,
        audience: env.BETTER_AUTH_JWT_AUDIENCE,
      });
      payload = verified;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError("Invalid or expired token. Please log in again.", 401);
    }

    if (!payload.id) {
      throw new AppError("Invalid token payload.", 401);
    }

    // Re-check role/status against the DB user record (Better Auth "user" collection)
    const users = await collection(COLLECTIONS.USER);
    let dbUser = null;
    try {
      const { ObjectId } = require("mongodb");
      const _id = ObjectId.isValid(payload.id) ? new ObjectId(payload.id) : payload.id;
      dbUser = await users.findOne({ $or: [{ _id }, { id: payload.id }] });
    } catch (err) {
      dbUser = await users.findOne({ id: payload.id });
    }

    if (!dbUser) {
      throw new AppError("User account no longer exists.", 401);
    }

    const status = dbUser.status || payload.status || "active";
    if (status !== "active") {
      throw new AppError("Your account has been deactivated. Contact support.", 403);
    }

    req.user = {
      id: String(dbUser._id || dbUser.id || payload.id),
      email: dbUser.email || payload.email,
      name: dbUser.name || "",
      role: dbUser.role || payload.role || "customer",
      status,
      phone: dbUser.phone || "",
      businessInfo: dbUser.businessInfo || null,
    };
    // Keep the raw token payload for reference (never trusted for role/status)
    req.tokenPayload = { id: payload.id, email: payload.email, role: payload.role };

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = verifyJWT;
