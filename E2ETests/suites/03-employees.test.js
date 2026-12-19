// 03 — Employee management (search / add / roles / remove+re-add)
const { usersData, business } = require("../constants");
const { api, assertEq, check } = require("../Utils");

const runEmployeeTests = async () => {
  console.log("\n━━━ 03 · EMPLOYEES ━━━");
  const owner = usersData.owner;
  const employee = usersData.employee;

  await check(
    "searchEmployee — finds registered employee by phone",
    async () => {
      const res = await api("POST", "/searchEmployee/", {
        token: owner.token,
        body: {
          employeeNameToBeSearched: employee.registerPhone,
          businessId: business.businessId,
        },
      });
      assertEq(res.status, 200, "status");
      const hit = (res.data.data?.result || []).find(
        (u) => u.phoneNumber === employee.registerPhone
      );
      if (!hit) throw new Error("employee not found in search results");
      assertEq(hit.userId, employee.userID, "userId match");
    }
  );

  await check("addEmployee — owner adds the employee", async () => {
    const res = await api("POST", "/addEmployee/", {
      token: owner.token,
      body: {
        userId: employee.userID,
        businessId: business.businessId,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data, "data is inserted correctly.", "data");
  });

  await check("addEmployee — duplicate membership detected", async () => {
    const res = await api("POST", "/addEmployee/", {
      token: owner.token,
      body: {
        userId: employee.userID,
        businessId: business.businessId,
      },
    });
    assertEq(res.data.data, "data is already registered before", "data");
  });

  await check(
    "getBusinessEmployee — employee listed with employeeId",
    async () => {
      const res = await api("POST", "/getBusinessEmployee", {
        token: owner.token,
        body: { businessId: business.businessId },
      });
      assertEq(res.status, 200, "status");
      const hit = (res.data.data || []).find(
        (e) => e.userIdInEmployee === employee.userID
      );
      if (!hit) throw new Error("employee missing from business list");
      employee.employeeId = hit.employeeId;
    }
  );

  await check("addEmployeesRoles — assigns Sales + Purchase", async () => {
    const res = await api("POST", "/Employees/addEmployeesRoles/", {
      token: owner.token,
      body: {
        employeeId: employee.employeeId,
        businessId: business.businessId,
        roles: ["Sales", "Purchase"],
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "Message");
  });

  await check(
    "getBusinessEmployee — roles persisted on the row",
    async () => {
      const res = await api("POST", "/getBusinessEmployee", {
        token: owner.token,
        body: { businessId: business.businessId },
      });
      const hit = (res.data.data || []).find(
        (e) => e.userIdInEmployee === employee.userID
      );
      const roles =
        typeof hit.employeeRole === "string"
          ? JSON.parse(hit.employeeRole || "[]")
          : hit.employeeRole || [];
      assertEq(
        roles.includes("Sales") && roles.includes("Purchase"),
        true,
        "roles stored"
      );
    }
  );

  // remove then re-add so later suites keep a role-bearing member
  await check("removeEmployees — deletes membership", async () => {
    const res = await api("POST", "/removeEmployees/", {
      token: owner.token,
      body: {
        employeeId: employee.employeeId,
        businessId: business.businessId,
        userPassword: owner.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Status, "deleted", "Status");
    const list = await api("POST", "/getBusinessEmployee", {
      token: owner.token,
      body: { businessId: business.businessId },
    });
    const stillThere = (list.data.data || []).some(
      (e) => e.userIdInEmployee === employee.userID
    );
    assertEq(stillThere, false, "membership gone");
  });

  await check("employee re-added after removal test", async () => {
    const add = await api("POST", "/addEmployee/", {
      token: owner.token,
      body: {
        userId: employee.userID,
        businessId: business.businessId,
      },
    });
    assertEq(add.data.data, "data is inserted correctly.", "re-added");
    const list = await api("POST", "/getBusinessEmployee", {
      token: owner.token,
      body: { businessId: business.businessId },
    });
    const hit = (list.data.data || []).find(
      (e) => e.userIdInEmployee === employee.userID
    );
    employee.employeeId = hit.employeeId;
    await api("POST", "/Employees/addEmployeesRoles/", {
      token: owner.token,
      body: {
        employeeId: employee.employeeId,
        businessId: business.businessId,
        roles: ["Sales", "Purchase"],
      },
    });
  });

  await check(
    "employee can authenticate protected routes with own token",
    async () => {
      const res = await api("GET", "/business/getBusiness", {
        token: employee.token,
      });
      assertEq(res.status, 200, "status");
      assertEq(
        (res.data.employeerBusiness || []).some(
          (b) => b.BusinessID === business.businessId
        ),
        true,
        "business visible to employee"
      );
    }
  );
};

module.exports = { runEmployeeTests };
