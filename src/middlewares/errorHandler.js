const { ZodError } = require("zod");
const AppError = require("../utils/AppError");
const env = require("../config/env");

/** Global 404 handler for unknown routes. */
function notFound(req, res, next) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
    errors: null,
  });
}

/** Central error handler — always responds with { success, message, errors }. */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Zod validation errors -> 400 with field messages
  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: err.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  // MongoDB duplicate key -> 409
  if (err && err.code === 11000) {
    return res.status(409).json({
      success: false,
      message: "A record with the same unique value already exists",
      errors: err.keyValue ? Object.keys(err.keyValue).map((k) => `${k} must be unique`) : null,
    });
  }

  // MongoDB invalid ObjectId -> 400
  if (err && err.name === "BSONError") {
    return res.status(400).json({
      success: false,
      message: "Invalid identifier format",
      errors: null,
    });
  }

  const statusCode = err instanceof AppError ? err.statusCode : err.statusCode || err.status || 500;
  const isServerError = statusCode >= 500;

  if (isServerError) {
    console.error(`[ERROR] ${req.method} ${req.originalUrl}:`, err);
  }

  // Operational AppErrors (thrown deliberately, user-safe messages) pass their
  // message through even for 5xx — e.g. "assistant not configured" (503).
  // Unexpected errors stay masked as "Internal server error".
  const isOperational = err instanceof AppError && err.isOperational === true;
  const maskMessage = isServerError && !isOperational;

  res.status(statusCode).json({
    success: false,
    message: maskMessage ? "Internal server error" : err.message || "Request failed",
    errors: maskMessage && env.NODE_ENV !== "development" ? null : err.errors || null,
  });
}

module.exports = { notFound, errorHandler };
