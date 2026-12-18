const { AppError } = require("../Utility/AppError");

/**
 * Global error handler — must be registered LAST in the middleware stack.
 *
 * - AppError (operational): trusted message/code/details go to the client.
 * - Anything else: logged server-side; client gets a generic 500 so
 *   internals never leak.
 * Never include stack traces in HTTP responses.
 */
const globalErrorHandler = (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  let statusCode = error?.statusCode || AppError.INTERNAL_SERVER_ERROR;
  let message = error?.message || "Internal server error";
  let code = error?.code;
  let details = error?.details;

  // JWT errors
  if (error?.name === "JsonWebTokenError") {
    statusCode = AppError.UNAUTHORIZED;
    message = "Unauthorized";
    code = "INVALID_TOKEN";
    details = undefined;
  } else if (error?.name === "TokenExpiredError") {
    statusCode = AppError.UNAUTHORIZED;
    message = "Token expired";
    code = "TOKEN_EXPIRED";
    details = undefined;
  }

  // Multer/upload errors
  if (error?.name === "MulterError" || /file type/i.test(error?.message || "")) {
    statusCode = AppError.BAD_REQUEST;
    message = error?.message || "Invalid upload";
    code = "UPLOAD_ERROR";
    details = undefined;
  }

  // MySQL/common DB errors
  if (error?.code === "ER_NO_DEFAULT_FOR_FIELD") {
    statusCode = AppError.BAD_REQUEST;
    message = "Missing required field";
    code = error.code;
    details = undefined;
  } else if (error?.code === "ER_DUP_ENTRY") {
    statusCode = AppError.CONFLICT;
    message = "Duplicate value";
    code = error.code;
    details = undefined;
  } else if (error?.code === "ER_NO_REFERENCED_ROW_2" || error?.code === "ER_ROW_IS_REFERENCED_2") {
    statusCode = AppError.BAD_REQUEST;
    message = "Invalid related record";
    code = error.code;
    details = undefined;
  }

  if (!(error instanceof AppError) && statusCode >= 500) {
    console.error(
      `[unhandledError] id=${req.requestId} ${req.method} ${req.originalUrl} code=${error?.code || ""}`,
      error?.message || error
    );
    message = "Internal server error";
    code = "INTERNAL_ERROR";
    details = undefined;
  }

  const payload = {
    status: `${statusCode}`.startsWith("4") ? "fail" : "error",
    message,
  };
  if (code) payload.code = code;
  if (details) payload.details = details;
  if (req?.requestId) payload.requestId = req.requestId;

  return res.status(statusCode).json(payload);
};

module.exports = globalErrorHandler;

