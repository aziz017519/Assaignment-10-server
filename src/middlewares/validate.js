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
      const parsed = schema.parse(req[source]);
      // Express 5 defines req.query/req.params as getters — define our own
      // instance property so the parsed (typed) value actually sticks.
      Object.defineProperty(req, source, {
        value: parsed,
        writable: true,
        configurable: true,
        enumerable: true,
      });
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
