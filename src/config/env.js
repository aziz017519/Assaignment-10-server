require("dotenv").config();

const REQUIRED = [
  "MONGODB_URI",
  "DB_NAME",
  "CLIENT_URL",
  "BETTER_AUTH_JWT_ISSUER",
  "BETTER_AUTH_JWT_AUDIENCE",
];

const missing = REQUIRED.filter((key) => !process.env[key]);
if (missing.length > 0) {
  throw new Error(
    `Missing required environment variables: ${missing.join(", ")}. Copy .env.example to .env and fill it in.`
  );
}

/**
 * CLIENT_URL may list several origins, comma-separated (e.g. the production
 * domain plus a preview/custom domain). The FIRST entry is the primary client
 * origin — it is used for the Better Auth JWKS endpoint — and every entry is
 * accepted as a CORS origin. Trailing slashes are stripped so the JWKS URL
 * and CORS comparisons stay exact.
 */
const clientUrls = process.env.CLIENT_URL.split(",")
  .map((url) => url.trim().replace(/\/+$/, ""))
  .filter(Boolean);
if (clientUrls.length === 0) {
  throw new Error("CLIENT_URL must contain at least one origin URL.");
}

const env = {
  NODE_ENV: process.env.NODE_ENV || "development",
  PORT: parseInt(process.env.PORT || "5000", 10),

  MONGODB_URI: process.env.MONGODB_URI,
  DB_NAME: process.env.DB_NAME,

  CLIENT_URL: clientUrls[0],
  ALLOWED_ORIGINS: clientUrls,

  BETTER_AUTH_JWT_ISSUER: process.env.BETTER_AUTH_JWT_ISSUER,
  BETTER_AUTH_JWT_AUDIENCE: process.env.BETTER_AUTH_JWT_AUDIENCE,

  GEMINI_API_KEY: process.env.GEMINI_API_KEY || "",
  GEMINI_MODEL: process.env.GEMINI_MODEL || "gemini-helium",

  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || "",
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET || "",
  STRIPE_CURRENCY: process.env.STRIPE_CURRENCY || "usd",
};

module.exports = env;
