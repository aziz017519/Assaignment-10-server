
const josePromise = import("jose");

const env = require("../config/env");
const { collection, COLLECTIONS } = require("../config/db");
const AppError = require("../utils/AppError");

/**
 * Better Auth JWT verification using JWKS.
 * jose v6 is ESM-only, so we load it using dynamic import.
 */
let jwks = null;

async function getJwks() {
  if (!jwks) {
    const { createRemoteJWKSet } = await josePromise;

    jwks = createRemoteJWKSet(
      new URL(`${env.CLIENT_URL}/api/auth/jwks`),
      {
        cooldownDuration: 30_000,
        cacheMaxAge: 10 * 60 * 1000,
        timeoutDuration: 5_000,
      }
    );
  }

  return jwks;
}

/**
 * Express middleware:
 * Verifies Better Auth JWT and checks the latest user role/status.
 */
async function verifyJWT(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const [scheme, token] = header.split(" ");

    if (scheme !== "Bearer" || !token) {
      throw new AppError(
        "Authentication required. Please log in.",
        401
      );
    }

    let payload;

    try {
      const { jwtVerify } = await josePromise;

      const { payload: verified } = await jwtVerify(
        token,
        await getJwks(),
        {
          issuer: env.BETTER_AUTH_JWT_ISSUER,
          audience: env.BETTER_AUTH_JWT_AUDIENCE,
        }
      );

      payload = verified;
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }

      throw new AppError(
        "Invalid or expired token. Please log in again.",
        401
      );
    }

    if (!payload.id) {
      throw new AppError("Invalid token payload.", 401);
    }

    // Get latest user information from MongoDB.
    const users = await collection(COLLECTIONS.USER);

    let dbUser = null;

    try {
      const { ObjectId } = require("mongodb");

      const _id = ObjectId.isValid(payload.id)
        ? new ObjectId(payload.id)
        : payload.id;

      dbUser = await users.findOne({
        $or: [
          { _id },
          { id: payload.id },
        ],
      });
    } catch (err) {
      dbUser = await users.findOne({
        id: payload.id,
      });
    }

    if (!dbUser) {
      throw new AppError(
        "User account no longer exists.",
        401
      );
    }

    const status = dbUser.status || payload.status || "active";

    if (status !== "active") {
      throw new AppError(
        "Your account has been deactivated. Contact support.",
        403
      );
    }

    // Attach verified user information to request.
    req.user = {
      id: String(dbUser._id || dbUser.id || payload.id),
      email: dbUser.email || payload.email,
      name: dbUser.name || "",
      role: dbUser.role || payload.role || "customer",
      status,
      phone: dbUser.phone || "",
      businessInfo: dbUser.businessInfo || null,
    };

    req.tokenPayload = {
      id: payload.id,
      email: payload.email,
      role: payload.role,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = verifyJWT;
