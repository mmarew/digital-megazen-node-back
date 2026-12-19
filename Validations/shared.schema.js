const Joi = require("joi");

/**
 * Shared schema builders.
 *
 * IDs/amounts arrive as numbers OR strings (multipart form-data turns every
 * field into a string), dates are "YYYY-MM-DD[ HH:mm[:ss]]" strings or ISO
 * strings, kept as strings because several services interpolate them directly
 * into SQL. Empty/null-ish values are treated as "not provided".
 */

const emptyValues = ["", null, "null", "undefined"];

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const uuid = () =>
  Joi.string()
    .trim()
    .lowercase()
    .pattern(UUID_V4_RE, "uuidv4")
    .messages({
      "string.pattern.name": "{{#label}} must be a valid uuidv4",
    });

const id = () =>
  Joi.alternatives()
    .empty(emptyValues)
    .try(
      Joi.number().integer().min(0),
      Joi.string().trim().regex(/^\d+$/),
    )
    .messages({
      "alternatives.match": "{{#label}} must be a valid id",
    });

const amount = () =>
  Joi.alternatives()
    .empty(emptyValues)
    .try(
      Joi.number().min(0),
      Joi.string().trim().regex(/^\d+(\.\d+)?$/),
    )
    .messages({
      "alternatives.match": "{{#label}} must be a valid positive amount",
    });

const date = () =>
  Joi.string()
    .empty(emptyValues)
    .trim()
    .max(40)
    .regex(
      /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?)?$/,
      "date",
    )
    .messages({
      "string.pattern.name":
        "{{#label}} must be formatted YYYY-MM-DD (optionally HH:mm:ss)",
    });

const booleanish = () =>
  Joi.alternatives().try(
    Joi.boolean(),
    Joi.string().trim().lowercase().valid("true", "false"),
  );

/**
 * Validates that a JSON-string payload parses AND matches subSchema, while
 * leaving the original string in place (downstream controllers call
 * JSON.parse themselves — do NOT hand them the parsed object).
 */
const jsonStringOf = (subSchema) =>
  Joi.string()
    .required()
    .custom((value, helpers) => {
      let parsed;
      try {
        parsed = JSON.parse(value);
      } catch (parseError) {
        return helpers.message("{{#label}} must be a valid JSON string");
      }
      const { error } = Joi.object(subSchema).validate(parsed, {
        abortEarly: false,
        allowUnknown: true,
      });
      if (error) {
        const messages = error.details
          .map((d) => `${d.path.join(".") || d.context?.key}: ${d.message}`)
          .join("; ");
        return helpers.message(`{{#label}} invalid — ${messages}`);
      }
      return value;
    });

module.exports = { Joi, id, uuid, amount, date, booleanish, jsonStringOf };
