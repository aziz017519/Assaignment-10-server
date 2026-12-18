/**
 * Zod validation middleware.
 * Usage: router.post("/", validate(schema), controller)
 * Validates req.body by default; pass { source: "query" } or { source: "params" } to change.
 * On success, replaces the source with the parsed (stripped/coerced) value.
 */
const { ZodError } = require("zod");
const AppError = require("../utils/AppError");

function validate(schema, options = {}) {
  const source = options.source || "body";
  return (req, res, next) => {
    try {
      req[source] = schema.parse(req[source]);
      return next();
    } catch (err) {
      if (err instanceof ZodError) {
        // Pass the ZodError straight to the central error handler (400 + field messages)
        return next(err);
      }
      return next(new AppError("Validation failed", 400));
    }
  };
}

module.exports = validate;
