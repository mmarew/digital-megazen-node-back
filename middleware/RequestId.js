const crypto = require("crypto");

/**
 * Attaches a unique id to every request and echoes it back as a response
 * header, so client-reported issues can be traced across logs.
 * Must be registered before the routers.
 */
const requestId = (req, res, next) => {
  req.requestId = req.headers["x-request-id"] || crypto.randomUUID();
  res.setHeader("X-Request-Id", req.requestId);
  next();
};

module.exports = requestId;
