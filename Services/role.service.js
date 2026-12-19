const { v4: uuidv4 } = require("uuid");
const { pool } = require("../Config/db.config");
const { AppError } = require("../Utility/AppError");
const { ROLES } = require("../Config/roles");

const PUBLIC_ROLE_SELECT = `
  SELECT ur.userRoleId, ur.userRoleUniqueId, ur.status, ur.statusReason,
         ur.createdAt, ur.updatedAt,
         u.uniqueId AS userUniqueId, u.employeeName AS userName, u.phoneNumber AS userPhoneNumber,
         r.roleUniqueId, r.roleName,
         cu.uniqueId AS createdByUniqueId, uu.uniqueId AS updatedByUniqueId
  FROM userRoles ur
  JOIN usersTable u ON u.userId = ur.userId
  JOIN roles r ON r.roleId = ur.roleId
  LEFT JOIN usersTable cu ON cu.userId = ur.createdBy
  LEFT JOIN usersTable uu ON uu.userId = ur.updatedBy
`;

const mapUserRole = (row) => ({
  userRoleUniqueId: row.userRoleUniqueId,
  userUniqueId: row.userUniqueId,
  userName: row.userName,
  userPhoneNumber: row.userPhoneNumber,
  roleUniqueId: row.roleUniqueId,
  roleName: row.roleName,
  status: row.status,
  statusReason: row.statusReason,
  createdByUniqueId: row.createdByUniqueId || null,
  updatedByUniqueId: row.updatedByUniqueId || null,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const getPublicUserRole = async (executor, userRoleUniqueId) => {
  const [rows] = await executor.query(
    `${PUBLIC_ROLE_SELECT} WHERE ur.userRoleUniqueId = ? LIMIT 1`,
    [userRoleUniqueId]
  );
  return rows[0] ? mapUserRole(rows[0]) : null;
};

const listRoles = async () => {
  const [rows] = await pool.query(
    `SELECT roleUniqueId, roleName, roleDescription FROM roles ORDER BY roleId ASC`
  );
  return { data: rows.map((r) => ({
    roleUniqueId: r.roleUniqueId,
    roleName: r.roleName,
    roleDescription: r.roleDescription,
  })) };
};

const listMyRoles = async (userId) => {
  const [rows] = await pool.query(
    `${PUBLIC_ROLE_SELECT} WHERE ur.userId = ? ORDER BY r.roleId ASC`,
    [userId]
  );
  return { data: rows.map((r) => ({
    userRoleUniqueId: r.userRoleUniqueId,
    roleUniqueId: r.roleUniqueId,
    roleName: r.roleName,
    status: r.status,
    statusReason: r.statusReason,
  })) };
};

const listUserRoles = async (query = {}) => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 20;
  const offset = (page - 1) * limit;
  const where = [];
  const params = [];
  if (query.userUniqueId) {
    where.push("u.uniqueId = ?");
    params.push(query.userUniqueId);
  }
  if (query.roleUniqueId) {
    where.push("r.roleUniqueId = ?");
    params.push(query.roleUniqueId);
  }
  if (query.status) {
    where.push("ur.status = ?");
    params.push(query.status);
  }
  if (query.search) {
    where.push("(u.employeeName LIKE ? OR u.phoneNumber LIKE ? OR r.roleName LIKE ? OR ur.statusReason LIKE ?)");
    const like = `%${query.search}%`;
    params.push(like, like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [[countRow]] = await pool.query(
    `SELECT COUNT(*) AS total FROM userRoles ur
     JOIN usersTable u ON u.userId = ur.userId
     JOIN roles r ON r.roleId = ur.roleId ${whereSql}`,
    params
  );
  const [rows] = await pool.query(
    `${PUBLIC_ROLE_SELECT} ${whereSql}
     ORDER BY ur.createdAt DESC, ur.userRoleId DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const total = Number(countRow.total) || 0;
  return {
    data: rows.map(mapUserRole),
    pagination: {
      currentPage: page,
      limit,
      totalItems: total,
      totalPages: Math.ceil(total / limit) || 0,
    },
  };
};

const getActorRoleNames = async (conn, actorUserId) => {
  const [rows] = await conn.query(
    `SELECT r.roleName FROM userRoles ur JOIN roles r ON r.roleId = ur.roleId
     WHERE ur.userId = ? AND ur.status = 'active'`,
    [actorUserId]
  );
  return rows.map((r) => r.roleName);
};

const assertCanManageRole = async (conn, actor, targetUser, targetRole, { bootstrap = false, action = "change" } = {}) => {
  if (bootstrap) {
    return;
  }
  if (targetRole.roleName === "system") {
    throw new AppError("The system role can only be changed by a server script.", AppError.FORBIDDEN);
  }
  const actorRoles = await getActorRoleNames(conn, actor.userId);
  const isSuper = actorRoles.includes("super_admin");
  const isAdmin = actorRoles.includes("admin");
  if (!isSuper && !isAdmin) {
    throw new AppError("You are not allowed to do this action.", AppError.FORBIDDEN);
  }
  if (!isSuper) {
    if (targetRole.roleName !== "customer") {
      throw new AppError("Only a super admin can manage this role.", AppError.FORBIDDEN);
    }
    if (Number(targetUser.userId) === Number(actor.userId)) {
      throw new AppError("You cannot change your own role.", AppError.FORBIDDEN);
    }
  }
};

const insertHistory = async (conn, {
  userRoleId, userRoleUniqueId, userId, userUniqueId, roleId, roleUniqueId,
  oldStatus, newStatus, reason, actor,
}) => {
  await conn.query(
    `INSERT INTO userRoleStatusHistory
      (historyUniqueId, userRoleId, userRoleUniqueId, userId, userUniqueId, roleId, roleUniqueId,
       oldStatus, newStatus, reason, changedBy, changedByUniqueId, changedAt)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NOW())`,
    [
      uuidv4(), userRoleId, userRoleUniqueId, userId, userUniqueId, roleId, roleUniqueId,
      oldStatus, newStatus, reason || null, actor ? actor.userId : null,
      actor ? actor.uniqueId : null,
    ]
  );
};

const protectLastSuperAdmin = async (conn, row) => {
  if (row.roleName !== "super_admin" || row.status !== "active") return;
  const [rows] = await conn.query(
    `SELECT ur.userRoleId FROM userRoles ur JOIN roles r ON r.roleId = ur.roleId
     WHERE r.roleName = 'super_admin' AND ur.status = 'active' FOR UPDATE`
  );
  if (rows.length <= 1) {
    throw new AppError("The last active super admin cannot be removed or suspended.", AppError.CONFLICT);
  }
};

const grantRole = async (actor, body, options = {}) => {
  const bootstrap = Boolean(options.bootstrap);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [users] = await conn.query(
      `SELECT userId, uniqueId FROM usersTable WHERE uniqueId = ? LIMIT 1 FOR UPDATE`,
      [body.userUniqueId]
    );
    if (users.length === 0) throw new AppError("User not found.", AppError.NOT_FOUND);
    const [roles] = await conn.query(
      `SELECT roleId, roleUniqueId, roleName FROM roles WHERE roleUniqueId = ? LIMIT 1`,
      [body.roleUniqueId]
    );
    if (roles.length === 0) throw new AppError("Role not found.", AppError.NOT_FOUND);
    const targetUser = users[0];
    const targetRole = roles[0];

    await assertCanManageRole(conn, actor, targetUser, targetRole, { bootstrap });

    const [existing] = await conn.query(
      `SELECT userRoleId, userRoleUniqueId, status FROM userRoles
       WHERE userId = ? AND roleId = ? FOR UPDATE`,
      [targetUser.userId, targetRole.roleId]
    );

    if (existing.length > 0) {
      const row = existing[0];
      // Bootstrap repairs an inactive/suspended bootstrap role; the normal API
      // returns the existing row and asks the caller to use the status route.
      if (bootstrap && row.status !== "active") {
        await protectLastSuperAdmin(conn, { ...row, roleName: targetRole.roleName });
        await conn.query(
          `UPDATE userRoles SET status='active', statusReason=?, updatedBy=?, updatedAt=NOW()
           WHERE userRoleId=?`,
          [options.reason || "bootstrap", actor ? actor.userId : null, row.userRoleId]
        );
        await insertHistory(conn, {
          userRoleId: row.userRoleId,
          userRoleUniqueId: row.userRoleUniqueId,
          userId: targetUser.userId,
          userUniqueId: targetUser.uniqueId,
          roleId: targetRole.roleId,
          roleUniqueId: targetRole.roleUniqueId,
          oldStatus: row.status,
          newStatus: "active",
          reason: options.reason || "bootstrap",
          actor,
        });
      }
      await conn.commit();
      return { data: await getPublicUserRole(pool, row.userRoleUniqueId) };
    }

    const userRoleUniqueId = uuidv4();
    const reason = options.reason || (bootstrap ? "bootstrap" : "granted");
    const [result] = await conn.query(
      `INSERT INTO userRoles
        (userRoleUniqueId, userId, roleId, status, statusReason, createdBy, updatedBy, createdAt, updatedAt)
       VALUES (?,?,?,'active',?,?,?,NOW(),NOW())`,
      [userRoleUniqueId, targetUser.userId, targetRole.roleId, null, actor ? actor.userId : null, actor ? actor.userId : null]
    );
    await insertHistory(conn, {
      userRoleId: result.insertId,
      userRoleUniqueId,
      userId: targetUser.userId,
      userUniqueId: targetUser.uniqueId,
      roleId: targetRole.roleId,
      roleUniqueId: targetRole.roleUniqueId,
      oldStatus: null,
      newStatus: "active",
      reason,
      actor,
    });
    await conn.commit();
    return { data: await getPublicUserRole(pool, userRoleUniqueId) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

const changeUserRoleStatus = async (actor, userRoleUniqueId, body) => {
  const { status, reason } = body;
  if (!["active", "inactive", "suspend"].includes(status)) {
    throw new AppError("status must be active, inactive, or suspend.", AppError.BAD_REQUEST);
  }
  if (status === "suspend" && !String(reason || "").trim()) {
    throw new AppError("reason is required when status is suspend.", AppError.BAD_REQUEST);
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      `SELECT ur.*, r.roleName, r.roleUniqueId, u.uniqueId AS userUniqueId
       FROM userRoles ur
       JOIN roles r ON r.roleId = ur.roleId
       JOIN usersTable u ON u.userId = ur.userId
       WHERE ur.userRoleUniqueId = ? FOR UPDATE`,
      [userRoleUniqueId]
    );
    if (rows.length === 0) throw new AppError("User role not found.", AppError.NOT_FOUND);
    const row = rows[0];

    await assertCanManageRole(
      conn,
      actor,
      { userId: row.userId, uniqueId: row.userUniqueId },
      { roleName: row.roleName },
      { bootstrap: false }
    );

    if (row.status === status) {
      await conn.commit();
      return { data: await getPublicUserRole(pool, userRoleUniqueId) };
    }

    if (row.roleName === "super_admin" && row.status === "active" && status !== "active") {
      await protectLastSuperAdmin(conn, row);
    }

    await conn.query(
      `UPDATE userRoles SET status = ?, statusReason = ?, updatedBy = ?, updatedAt = NOW()
       WHERE userRoleId = ?`,
      [status, reason || null, actor.userId, row.userRoleId]
    );
    await insertHistory(conn, {
      userRoleId: row.userRoleId,
      userRoleUniqueId: row.userRoleUniqueId,
      userId: row.userId,
      userUniqueId: row.userUniqueId,
      roleId: row.roleId,
      roleUniqueId: row.roleUniqueId,
      oldStatus: row.status,
      newStatus: status,
      reason: reason || null,
      actor,
    });
    await conn.commit();
    return { data: await getPublicUserRole(pool, userRoleUniqueId) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

const getUserRoleHistory = async (userRoleUniqueId) => {
  const exists = await getPublicUserRole(pool, userRoleUniqueId);
  if (!exists) throw new AppError("User role not found.", AppError.NOT_FOUND);
  const [rows] = await pool.query(
    `SELECT historyUniqueId, oldStatus, newStatus, reason, changedByUniqueId, changedAt
     FROM userRoleStatusHistory WHERE userRoleUniqueId = ?
     ORDER BY changedAt DESC, historyId DESC`,
    [userRoleUniqueId]
  );
  return {
    data: rows.map((r) => ({
      historyUniqueId: r.historyUniqueId,
      oldStatus: r.oldStatus,
      newStatus: r.newStatus,
      reason: r.reason,
      changedByUniqueId: r.changedByUniqueId || null,
      changedAt: r.changedAt,
    })),
  };
};

const grantByBootstrap = async ({ userUniqueId, roleUniqueId, roleName, reason }) => {
  let targetRoleUniqueId = roleUniqueId;
  if (!targetRoleUniqueId && roleName) {
    const found = Object.values(ROLES).find((r) => r.roleName === roleName);
    if (!found) throw new AppError("Role not found.", AppError.NOT_FOUND);
    targetRoleUniqueId = found.roleUniqueId;
  }
  return grantRole(null, { userUniqueId, roleUniqueId: targetRoleUniqueId }, {
    bootstrap: true,
    reason: reason || "bootstrap",
  });
};

module.exports = {
  listRoles,
  listMyRoles,
  listUserRoles,
  grantRole,
  changeUserRoleStatus,
  getUserRoleHistory,
  grantByBootstrap,
};
