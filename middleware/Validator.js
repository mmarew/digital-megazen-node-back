const Joi = require("joi");

/**
 * Joi validator middleware factory (Express 4/5 safe).
 *
 * Usage:
 *   router.post("/path", authMiddleware, validator(mySchema), controller);
 *   router.get("/path", authMiddleware, validator(mySchema, "query"), controller);
 *
 * - Validates req[source] against the schema with abortEarly:false so the
 *   client receives every invalid field at once.
 * - Responds 400 { errors: [{ field, message }] } on failure.
 * - On success replaces req[source] with the coerced value (trim/casts
 *   applied). Unknown keys are preserved via allowUnknown:true.
 * - Uses Object.defineProperty to write back because Express defines
 *   req.query (and req.body in Express 5) as getters without setters.
 */
const validator = (schema, source = "body") => {
  return (req, res, next) => {
    const data = req[source];

    if (
      source === "body" &&
      ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
      (!data || typeof data !== "object" || Object.keys(data).length === 0)
    ) {
      return res.status(400).json({
        errors: [{ field: "body", message: "Request body cannot be empty" }],
      });
    }

    if (!data || typeof data !== "object") {
      return res.status(400).json({
        errors: [{ field: source, message: `Invalid request ${source}` }],
      });
    }

    const { error, value } = schema.validate(data, {
      abortEarly: false,
      allowUnknown: true,
      convert: true,
    });

    if (error) {
      const errors = error.details.map((d) => ({
        field: d.path.join(".") || d.context?.key,
        message: d.message,
      }));
      return res.status(400).json({ errors });
    }

    Object.defineProperty(req, source, {
      value,
      writable: true,
      configurable: true,
      enumerable: true,
    });

    next();
  };
};

module.exports = { validator, Joi };
