const { validate, version } = require("uuid");

// Public API identifiers are uuidv4 only. Numeric ids are rejected.
const isUuid = (value) =>
  typeof value === "string" && validate(value) && version(value) === 4;

module.exports = { isUuid };
