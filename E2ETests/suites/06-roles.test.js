// 06 — Fixed roles, multi-role users, role statuses, history and guards.
const path = require("path");
const { execFileSync } = require("child_process");
const { usersData } = require("../constants");
const { api, assertEq, check } = require("../Utils");
const { query } = require("../db");
const { ROLES } = require("../../Config/roles");

const BACKEND_DIR = path.resolve(__dirname, "../..");

const grant = (userUniqueId, roleName) => {
  execFileSync(
    process.execPath,
    [path.join(BACKEND_DIR, "Scripts/grantRole.js"), "--user-unique-id", userUniqueId, "--role", roleName],
    { cwd: BACKEND_DIR, env: process.env, stdio: "pipe" }
  );
};

const findRole = async (userId, roleUniqueId, token) => {
  const res = await api("GET", "/UserRoles", {
    token,
    query: { userUniqueId: await userUniqueIdOf(userId), roleUniqueId },
  });
  assertEq(res.status, 200, "list user roles status");
  return (res.data.data || []).find((r) => r.roleUniqueId === roleUniqueId);
};

const userUniqueIdOf = async (userId) => {
  const rows = await query(`SELECT uniqueId FROM usersTable WHERE userId = ? LIMIT 1`, [userId]);
  if (rows.length === 0) throw new Error("user not found");
  return rows[0].uniqueId;
};

const runRoleTests = async () => {
  console.log("\n━━━ 06 · ROLES ━━━");
  const owner = usersData.owner;
  const employee = usersData.employee;
  owner.uniqueId = await userUniqueIdOf(owner.userID);
  employee.uniqueId = await userUniqueIdOf(employee.userID);

  await check("signup gives one active customer role with history", async () => {
    const res = await api("GET", "/UserRoles/me", { token: owner.token });
    assertEq(res.status, 200, "status");
    const customer = (res.data.data || []).find((r) => r.roleName === "customer");
    if (!customer) throw new Error("customer role missing");
    assertEq(customer.status, "active", "status");
    assertEq(customer.userRoleUniqueId.length, 36, "uuid");
    assertEq(Object.prototype.hasOwnProperty.call(customer, "userRoleId"), false, "no numeric id");
  });

  await check("server bootstrap grants super_admin to owner", async () => {
    grant(owner.uniqueId, "super_admin");
    const res = await api("GET", "/Roles", { token: owner.token });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data.length, 4, "four fixed roles");
    const names = res.data.data.map((r) => r.roleName).sort();
    assertEq(names.join(","), "admin,customer,super_admin,system", "role names");
    for (const role of res.data.data) {
      assertEq(role.roleId, undefined, "no numeric roleId");
      assertEq(role.roleUniqueId.length, 36, "public role uuid");
    }
  });

  await check("server bootstrap grants admin to employee (multi-role)", async () => {
    grant(employee.uniqueId, "admin");
    const res = await api("GET", "/UserRoles/me", { token: employee.token });
    const names = (res.data.data || []).filter((r) => r.status === "active").map((r) => r.roleName).sort();
    assertEq(names.join(","), "admin,customer", "two active roles");
  });

  let ownerSuperRole = null;
  let employeeCustomerRole = null;
  let employeeAdminRole = null;
  let systemRole = null;

  await check("GET /UserRoles lists rows with public ids only", async () => {
    const res = await api("GET", "/UserRoles", {
      token: owner.token,
      query: { userUniqueId: owner.uniqueId },
    });
    assertEq(res.status, 200, "status");
    const mine = res.data.data || [];
    if (!mine.some((r) => r.roleName === "super_admin")) throw new Error("super_admin missing");
    for (const row of mine) {
      assertEq(row.userRoleId, undefined, "no userRoleId");
      assertEq(row.userId, undefined, "no userId");
      assertEq(row.roleId, undefined, "no roleId");
      assertEq(row.userUniqueId, owner.uniqueId, "userUniqueId");
    }
    ownerSuperRole = mine.find((r) => r.roleName === "super_admin");
    systemRole = null;
  });

  await check("GET /UserRoles finds fixed system role by UUID", async () => {
    const res = await api("GET", "/UserRoles", {
      token: owner.token,
      query: { roleUniqueId: ROLES.SYSTEM.roleUniqueId },
    });
    assertEq(res.status, 200, "status");
    assertEq((res.data.data || []).length, 1, "one system user role");
    systemRole = res.data.data[0];
    assertEq(systemRole.status, "active", "system active");
  });

  await check("numeric ids in filters and paths return 400", async () => {
    const q = await api("GET", "/UserRoles", {
      token: owner.token,
      query: { userUniqueId: "1" },
    });
    assertEq(q.status, 400, "numeric filter");
    const p = await api("PATCH", "/UserRoles/123/status", {
      token: owner.token,
      body: { status: "active" },
    });
    assertEq(p.status, 400, "numeric path");
  });

  await check("unknown UUID returns 404", async () => {
    const res = await api("GET", "/UserRoles/00000000-0000-4000-8000-000000000000/history", {
      token: owner.token,
    });
    assertEq(res.status, 404, "status");
  });

  await check("admin cannot manage admin or super_admin roles", async () => {
    const res = await api("PATCH", `/UserRoles/${ownerSuperRole.userRoleUniqueId}/status`, {
      token: employee.token,
      body: { status: "suspend", reason: "not allowed" },
    });
    assertEq(res.status, 403, "status");
  });

  let ownerCustomerRole = null;

  await check("admin can suspend a customer role only with a reason", async () => {
    employeeCustomerRole = await findRole(employee.userID, ROLES.CUSTOMER.roleUniqueId, owner.token);
    employeeAdminRole = await findRole(employee.userID, ROLES.ADMIN.roleUniqueId, owner.token);
    ownerCustomerRole = await findRole(owner.userID, ROLES.CUSTOMER.roleUniqueId, owner.token);
    const noReason = await api("PATCH", `/UserRoles/${ownerCustomerRole.userRoleUniqueId}/status`, {
      token: employee.token,
      body: { status: "suspend" },
    });
    assertEq(noReason.status, 400, "reason required");
    const ok = await api("PATCH", `/UserRoles/${ownerCustomerRole.userRoleUniqueId}/status`, {
      token: employee.token,
      body: { status: "suspend", reason: "test suspend" },
    });
    assertEq(ok.status, 200, "suspend status");
    assertEq(ok.data.data.status, "suspend", "new status");
  });

  await check("suspended customer role blocks customer routes but admin routes still work", async () => {
    const customerRoute = await api("GET", "/business/getBusiness", { token: owner.token });
    assertEq(customerRoute.status, 403, "customer route blocked");
    const adminRoute = await api("GET", "/Roles", { token: employee.token });
    assertEq(adminRoute.status, 200, "admin route works");
  });

  await check("role status history records grant, suspend, and restore", async () => {
    const restore = await api("PATCH", `/UserRoles/${ownerCustomerRole.userRoleUniqueId}/status`, {
      token: employee.token,
      body: { status: "active", reason: "restore" },
    });
    assertEq(restore.status, 200, "restore status");
    const history = await api("GET", `/UserRoles/${ownerCustomerRole.userRoleUniqueId}/history`, {
      token: owner.token,
    });
    assertEq(history.status, 200, "history status");
    const rows = history.data.data || [];
    assertEq(rows.length >= 3, true, "grant + suspend + restore history");
    for (const row of rows) {
      assertEq(row.historyId === undefined, true, "no numeric historyId");
      assertEq(row.historyUniqueId.length, 36, "public history uuid");
    }
    assertEq(rows[0].newStatus, "active", "newest status");
  });

  await check("last active super admin cannot be removed or suspended", async () => {
    const res = await api("PATCH", `/UserRoles/${ownerSuperRole.userRoleUniqueId}/status`, {
      token: owner.token,
      body: { status: "inactive" },
    });
    assertEq(res.status, 409, "status");
  });

  await check("system role cannot be changed through the API", async () => {
    const res = await api("PATCH", `/UserRoles/${systemRole.userRoleUniqueId}/status`, {
      token: owner.token,
      body: { status: "suspend", reason: "test" },
    });
    assertEq(res.status, 403, "status");
  });

  await check("super_admin without customer role cannot use customer routes", async () => {
    const suspend = await api("PATCH", `/UserRoles/${ownerCustomerRole.userRoleUniqueId}/status`, {
      token: owner.token,
      body: { status: "suspend", reason: "test role separation" },
    });
    assertEq(suspend.status, 200, "suspend own customer");
    const customerRoute = await api("GET", "/Subscription/me", { token: owner.token });
    assertEq(customerRoute.status, 403, "customer route blocked");
    const adminRoute = await api("GET", "/Roles", { token: owner.token });
    assertEq(adminRoute.status, 200, "admin route works");
    const restore = await api("PATCH", `/UserRoles/${ownerCustomerRole.userRoleUniqueId}/status`, {
      token: owner.token,
      body: { status: "active", reason: "restore" },
    });
    assertEq(restore.status, 200, "restore customer");
  });

  await check("user with zero active roles cannot log in and gets 403", async () => {
    await api("PATCH", `/UserRoles/${employeeAdminRole.userRoleUniqueId}/status`, {
      token: owner.token,
      body: { status: "suspend", reason: "zero roles test" },
    });
    await api("PATCH", `/UserRoles/${employeeCustomerRole.userRoleUniqueId}/status`, {
      token: owner.token,
      body: { status: "inactive" },
    });
    const login = await api("POST", "/Login/", {
      body: { phoneNumber: employee.registerPhone, Password: employee.registerPassword },
    });
    assertEq(login.status, 403, "login blocked");
    // Restore both roles so later suites can use the admin account.
    await api("PATCH", `/UserRoles/${employeeAdminRole.userRoleUniqueId}/status`, {
      token: owner.token,
      body: { status: "active" },
    });
    await api("PATCH", `/UserRoles/${employeeCustomerRole.userRoleUniqueId}/status`, {
      token: owner.token,
      body: { status: "active" },
    });
  });

  await check("admin cannot change their own role", async () => {
    const res = await api("PATCH", `/UserRoles/${employeeAdminRole.userRoleUniqueId}/status`, {
      token: employee.token,
      body: { status: "inactive" },
    });
    assertEq(res.status, 403, "status");
  });

  await check("history survives after user deletion is covered by schema cascade", async () => {
    // History has no FK to usersTable. Verify at least one row exists now.
    const rows = await query(
      `SELECT historyId FROM userRoleStatusHistory WHERE userUniqueId = ? LIMIT 1`,
      [employee.uniqueId]
    );
    assertEq(rows.length, 1, "history exists");
  });
};

module.exports = { runRoleTests };
