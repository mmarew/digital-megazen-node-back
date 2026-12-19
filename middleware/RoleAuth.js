const { pool } = require("../Config/db.config");
const { AppError } = require("../Utility/AppError");

// Reads active roles from the database. Never trust a role in the token.
const getActiveRoles = async (userId) => {
  if (!userId) return [];
  const [rows] = await pool.query(
    `SELECT r.roleId, r.roleUniqueId, r.roleName
     FROM userRoles ur
     JOIN roles r ON r.roleId = ur.roleId
     WHERE ur.userId = ? AND ur.status = 'active'`,
    [userId]
  );
  return rows;
};

const hasActiveRole = async (userId, roleName) => {
  const roles = await getActiveRoles(userId);
  return roles.some((r) => r.roleName === roleName);
};

const requireAnyRole = (roleNames) => async (req, res, next) => {
  try {
    if (!req.userID) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    const roles = await getActiveRoles(req.userID);
    const allowed = roleNames.some((name) => roles.some((r) => r.roleName === name));
    if (!allowed) {
      return res.status(403).json({ error: "You are not allowed to do this action." });
    }
    req.activeRoles = roles;
    return next();
  } catch (error) {
    console.error("requireAnyRole error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
};

const requireRole = (roleName) => requireAnyRole([roleName]);
const requireAdmin = requireAnyRole(["admin", "super_admin"]);
const requireSuperAdmin = requireRole("super_admin");
const requireCustomer = requireRole("customer");

// Internal only: verify the seeded system account has an active system role.
const getSystemActor = async () => {
  const { SYSTEM_ACCOUNT_UNIQUE_ID, ROLES } = require("../Config/roles");
  const [rows] = await pool.query(
    `SELECT u.userId, u.uniqueId
     FROM usersTable u
     JOIN userRoles ur ON ur.userId = u.userId
     WHERE u.uniqueId = ? AND ur.roleId = ? AND ur.status = 'active'
     LIMIT 1`,
    [SYSTEM_ACCOUNT_UNIQUE_ID, ROLES.SYSTEM.roleId]
  );
  if (rows.length === 0) {
    throw new AppError("System actor is not active.", AppError.INTERNAL_SERVER_ERROR);
  }
  return { userId: rows[0].userId, uniqueId: rows[0].uniqueId };
};

module.exports = {
  getActiveRoles,
  hasActiveRole,
  requireRole,
  requireAnyRole,
  requireAdmin,
  requireSuperAdmin,
  requireCustomer,
  getSystemActor,
};
