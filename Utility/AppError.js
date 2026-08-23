const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INTERNAL_SERVER_ERROR: 500,
};

class AppError extends Error {
  constructor(messageOrObj, statusCode = HTTP_STATUS.BAD_REQUEST) {
    let message;
    let code;
    let details;

    if (typeof messageOrObj === "object" && messageOrObj !== null) {
      message = messageOrObj.message || "Validation failed";
      code = messageOrObj.code;
      details = messageOrObj.details;
    } else {
      message = messageOrObj;
    }

    super(message);

    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith("4") ? "fail" : "error";
    this.isOperational = true;
    this.code = code;
    this.details = details;

    Error.captureStackTrace(this, this.constructor);
  }
}

Object.assign(AppError, HTTP_STATUS);

module.exports = { AppError, HTTP_STATUS };
