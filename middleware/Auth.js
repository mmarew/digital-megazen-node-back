require("dotenv").config();
const jwt = require("jsonwebtoken");
const rateLimit = require("express-rate-limit");
const { executeQuery } = require("../Config/db.config");
const Config = require("../Config/app.config");
const bcrypt = require("bcryptjs");

// Postman/curl commonly send: Authorization: Bearer <jwt>. Accept that format,
// plus raw tokens in any of the supported locations.
const cleanToken = (value) =>
  typeof value === "string" ? value.replace(/^Bearer\s+/i, "").trim() : value;

// Limit each logged-in user on their own counter. Users behind one shared IP
// do not use each other's quota. Test mode turns this off for E2E speed.
const userLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.USER_RATE_LIMIT_MAX) || 300,
  keyGenerator: (req) => `user:${req.userID}`,
  skip: () => Config.TEST.OTP_ENABLED || Config.TEST.PASSWORD_ENABLED,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Try again later." },
});

let authMiddleware = async (req, res, next) => {
  // GET requests have no body; authMiddleware still needs to attach userID.
  if (!req.body) {
    Object.defineProperty(req, "body", {
      value: {},
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }
  let tokenString = req.body.token;
  if (!tokenString) tokenString = req.query.token;
  if (!tokenString) tokenString = req.headers["x-access-token"];
  if (!tokenString) tokenString = req.params.token;
  if (!tokenString) tokenString = req.headers.authorization;
  tokenString = cleanToken(tokenString);
  if (!tokenString) {
    return res.status(401).json({ error: "No token provided." });
  }
  try {
    const token = jwt.verify(tokenString, process.env.tokenKey);
    req.userID = token.userID;
    req.body.userID = token.userID;
    // Public actor id for audit fields. Existing legacy routes keep working
    // when a token points to a missing user (their services return empty data).
    try {
      const rows = await executeQuery(
        "SELECT uniqueId FROM usersTable WHERE userId = ? LIMIT 1",
        [token.userID]
      );
      req.userUniqueId = rows[0]?.uniqueId || null;
    } catch (lookupError) {
      req.userUniqueId = null;
    }
    return userLimiter(req, res, () => next());
  } catch (error) {
    return res.status(401).json({ error: "Unauthorized" });
  }
};

// Confirms the password of the logged-in user (req.userID from the token).
// Accepts userPassword (preferred) or password as the confirmation field.
// Responses are generic to avoid leaking which credential failed.
let authMiddleware2 = async (req, res, next) => {
  try {
    const userPassword = req.body?.userPassword ?? req.body?.password;
    const userID = req.userID;
    if (!userPassword || !userID) {
      return res.status(401).json({ error: "Invalid credentials." });
    }

    const rows = await executeQuery(
      "SELECT * FROM userCredential WHERE userId = ? LIMIT 1",
      [userID]
    );
    if (rows.length === 0 || !rows[0].password) {
      return res.status(401).json({ error: "Invalid credentials." });
    }

    const savedPassword = rows[0].password;
    const isMatch =
      Config.TEST.matchesPassword(userPassword) ||
      bcrypt.compareSync(String(userPassword), savedPassword);
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid credentials." });
    }
    req.body.userID = userID;
    return next();
  } catch (error) {
    console.error("authMiddleware2 error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
};

const parseJsonObject = (value) => {
  if (typeof value !== "string") return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

// Reads businessId from the request. For multipart JSON fields (textData,
// depositData) the value is read from inside the JSON string.
const resolveBusinessId = (req, keys = ["businessId"]) => {
  const body = req.body || {};
  const query = req.query || {};
  const params = req.params || {};
  const nested = [];
  for (const field of ["textData", "depositData"]) {
    const parsed = parseJsonObject(body[field]);
    if (parsed) nested.push(parsed);
  }
  for (const key of keys) {
    if (body[key] !== undefined && body[key] !== null && body[key] !== "") {
      return body[key];
    }
    if (query[key] !== undefined && query[key] !== null && query[key] !== "") {
      return query[key];
    }
    if (params[key] !== undefined && params[key] !== null && params[key] !== "") {
      return params[key];
    }
    for (const obj of nested) {
      if (obj[key] !== undefined && obj[key] !== null && obj[key] !== "") {
        return obj[key];
      }
    }
  }
  return null;
};

// Loads the business membership of the logged-in user. Returns null when the
// user is not the owner and not an employee of that business.
const getMembership = async (userID, businessId) => {
  if (!userID || !businessId) return null;
  const businessRows = await executeQuery(
    "SELECT BusinessID, ownerId FROM Business WHERE BusinessID = ? LIMIT 1",
    [businessId]
  );
  if (businessRows.length === 0) return null;
  if (Number(businessRows[0].ownerId) === Number(userID)) {
    return { businessId: Number(businessId), role: "owner", employeeId: null };
  }
  const employeeRows = await executeQuery(
    `SELECT employeeId, employeeRole FROM employeeTable
     WHERE userIdInEmployee = ? AND BusinessIDEmployee = ? LIMIT 1`,
    [userID, businessId]
  );
  if (employeeRows.length === 0) return null;
  return {
    businessId: Number(businessId),
    role: "employee",
    employeeId: employeeRows[0].employeeId,
    employeeRole: employeeRows[0].employeeRole,
  };
};

// One access check for all business routes. It checks that the logged-in user
// owns the business or is an employee of it, then stores the verified id in
// req.businessId. Services must use req.businessId instead of trusting a
// client-supplied id.
const requireBusinessAccess =
  ({ roles = ["owner", "employee"], keys = ["businessId"] } = {}) =>
  async (req, res, next) => {
    try {
      const businessId = resolveBusinessId(req, keys);
      if (!businessId) {
        return res.status(400).json({
          errors: [{ field: "businessId", message: "businessId is required" }],
        });
      }
      if (!/^\d+$/.test(String(businessId))) {
        return res.status(400).json({
          errors: [{ field: "businessId", message: "businessId must be a valid id" }],
        });
      }
      const [customerRole] = await executeQuery(
        `SELECT 1 FROM userRoles ur JOIN roles r ON r.roleId = ur.roleId
         WHERE ur.userId = ? AND ur.status = 'active' AND r.roleName = 'customer' LIMIT 1`,
        [req.userID]
      );
      if (!customerRole) {
        return res.status(403).json({ error: "You do not have an active customer role." });
      }
      const membership = await getMembership(req.userID, businessId);
      if (!membership) {
        return res.status(403).json({ error: "You do not have access to this business." });
      }
      if (!roles.includes(membership.role)) {
        return res.status(403).json({ error: "You are not allowed to do this action." });
      }
      req.businessId = membership.businessId;
      req.businessRole = membership.role;
      req.employeeId = membership.employeeId;
      req.body.businessId = membership.businessId;
      return next();
    } catch (error) {
      console.error("requireBusinessAccess error:", error);
      return res.status(500).json({ error: "Internal server error." });
    }
  };

let authMiddlewareIsAdmin = requireBusinessAccess({ roles: ["owner"] });
let authMiddlewareIsEmployee = requireBusinessAccess({ roles: ["employee"] });
let authMiddlewareIsAdminOrEmployee = requireBusinessAccess({
  roles: ["owner", "employee"],
});

// Used by updateBusinessName, which names the business id targetBusinessId.
let authMiddlewareIsAdminForTarget = requireBusinessAccess({
  roles: ["owner"],
  keys: ["targetBusinessId", "businessId"],
});

module.exports = {
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdminOrEmployee,
  authMiddlewareIsAdmin,
  authMiddlewareIsAdminForTarget,
  authMiddlewareIsEmployee,
  requireBusinessAccess,
  resolveBusinessId,
  getMembership,
};
