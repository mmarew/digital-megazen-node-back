const sanitize = (value, depth = 0) => {
  if (depth > 4 || value == null) return value;
  if (Array.isArray(value)) return value.map((v) => sanitize(v, depth + 1));
  if (typeof value !== "object") return value;

  const result = {};
  for (const [key, val] of Object.entries(value)) {
    if (/password|token|pin|secret|authorization/i.test(key)) {
      result[key] = "[REDACTED]";
    } else {
      result[key] = sanitize(val, depth + 1);
    }
  }
  return result;
};

const requestLogger = (req, res, next) => {
  const started = Date.now();
  res.on("finish", () => {
    const duration = Date.now() - started;
    const entry = {
      pid: process.pid,
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      durationMs: duration,
    };
    if (duration > 1000 || res.statusCode >= 400) {
      console.warn("[request]", entry);
    } else if (process.env.LOG_REQUESTS === "true") {
      console.info("[request]", entry);
    }
  });
  next();
};

module.exports = requestLogger;
module.exports.sanitize = sanitize;
