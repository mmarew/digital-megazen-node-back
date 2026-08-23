/**
 * Express 4 does not forward rejected promises from async handlers to the
 * error pipeline. Wrap async route handlers/middleware with this so errors
 * reach the GlobalErrorHandler instead of hanging the request.
 *
 *   router.get("/x", authMiddleware, wrapAsync(asyncHandler));
 */
const wrapAsync = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

module.exports = wrapAsync;
