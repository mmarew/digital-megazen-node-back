const { AppError } = require("../Utility/AppError");

/**
 * Global error handler — must be registered LAST in the middleware stack.
 *
 * - AppError (operational): trusted message/code/details go to the client.
 * - Anything else: logged server-side; client gets a generic 500 so
 *   internals never leak.
 * - NODE_ENV=development adds the stack to the response.
 */
const globalErrorHandler = (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  let statusCode = error?.statusCode || AppError.INTERNAL_SERVER_ERROR;
  let message = error?.message || "Internal server error";
  let code = error?.code;
  let details = error?.details;

  if (!(error instanceof AppError)) {
    if (statusCode >= 500) {
      console.error(
        `[unhandledError] id=${req.requestId} ${req.method} ${req.originalUrl}`,
        error,
      );
      message = "Internal server error";
      code = "INTERNAL_ERROR";
      details = undefined;
    }
  }

  const payload = {
    status: `${statusCode}`.startsWith("4") ? "fail" : "error",
    message,
  };
  if (code) payload.code = code;
  if (details) payload.details = details;
  if (process.env.NODE_ENV === "development") {
    payload.stack = error?.stack;
  }

  return res.status(statusCode).json(payload);
};

module.exports = globalErrorHandler;
