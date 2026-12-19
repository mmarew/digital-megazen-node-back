// 05 — Tenant isolation, role checks, plan limits, password confirmation.
const { usersData, business } = require("../constants");
const { api, assertEq, check } = require("../Utils");
const { query } = require("../db");

const runTenancyTests = async () => {
  console.log("\n━━━ 05 · TENANCY & PLANS ━━━");
  const owner = usersData.owner;
  const employee = usersData.employee;
  const ownBusinessId = business.businessId;
  let employeeBusinessId = null;

  await check("employee owns a separate business for cross-tenant tests", async () => {
    const res = await api("GET", "/business/getBusiness", { token: employee.token });
    assertEq(res.status, 200, "status");
    const other = (res.data.myBusiness || []).find(
      (b) => b.BusinessID !== ownBusinessId
    );
    if (!other) throw new Error("employee-owned business not found");
    employeeBusinessId = other.BusinessID;
    assertEq(other.plan, "trial", "new business plan");
  });

  await check("owner business reports trial plan", async () => {
    const res = await api("GET", "/business/getBusiness", { token: owner.token });
    const mine = (res.data.myBusiness || []).find(
      (b) => b.BusinessID === ownBusinessId
    );
    assertEq(mine?.plan, "trial", "plan");
  });

  await check("cross-tenant Sales read is blocked", async () => {
    const res = await api("GET", "/Sales", {
      token: owner.token,
      query: { businessId: employeeBusinessId },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant Ledger read is blocked", async () => {
    const res = await api("GET", "/Ledger", {
      token: owner.token,
      query: { businessId: employeeBusinessId },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant sale create is blocked", async () => {
    const res = await api("POST", "/Sales", {
      token: owner.token,
      body: { businessId: employeeBusinessId },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant business rename is blocked", async () => {
    const res = await api("PUT", "/business/updateBusinessName", {
      token: owner.token,
      body: {
        targetBusinessId: employeeBusinessId,
        businessname: "hacked_name",
      },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant business delete is blocked", async () => {
    const res = await api("POST", "/business/deleteBusines", {
      token: owner.token,
      body: {
        businessId: employeeBusinessId,
        userPassword: owner.registerPassword,
      },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant employee list is blocked", async () => {
    const res = await api("POST", "/getBusinessEmployee", {
      token: owner.token,
      body: { businessId: employeeBusinessId },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant archive list is blocked", async () => {
    const res = await api("GET", "/Archive", {
      token: owner.token,
      query: { businessId: employeeBusinessId },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant balance stock read is blocked", async () => {
    const res = await api("GET", "/Balance/stock", {
      token: owner.token,
      query: { businessId: employeeBusinessId },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant bank deposit read is blocked", async () => {
    const res = await api("GET", "/bankDeposit/getDeposit", {
      token: owner.token,
      query: {
        businessId: employeeBusinessId,
        fromDate: "2020-01-01",
        toDate: "2030-01-01",
      },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant credit list is blocked", async () => {
    const res = await api("GET", "/Credit/getUsersCreditList", {
      token: owner.token,
      query: {
        businessId: employeeBusinessId,
        fromDate: "notInDateRange",
        toDate: "notInDateRange",
      },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant debt list is blocked", async () => {
    const res = await api("GET", "/debt/getDebtData", {
      token: owner.token,
      query: { businessId: employeeBusinessId },
    });
    assertEq(res.status, 403, "status");
  });

  await check("cross-tenant expense list is blocked", async () => {
    const res = await api("GET", "/getExpencesLists/", {
      token: owner.token,
      query: { businessId: employeeBusinessId },
    });
    assertEq(res.status, 403, "status");
  });

  await check("employee cannot rename the business", async () => {
    const res = await api("PUT", "/business/updateBusinessName", {
      token: employee.token,
      body: {
        targetBusinessId: ownBusinessId,
        businessname: "employee_rename",
      },
    });
    assertEq(res.status, 403, "status");
  });

  await check("employee cannot add products", async () => {
    const res = await api("POST", "/products/addProducts", {
      token: employee.token,
      body: {
        businessId: ownBusinessId,
        productName: "blockedProduct",
        productRegistrationDate: "2026-01-01",
        productUnitCost: 1,
        productUnitPrice: 2,
        minimumQty: 1,
      },
    });
    assertEq(res.status, 403, "status");
  });

  await check("employee cannot list employees", async () => {
    const res = await api("POST", "/getBusinessEmployee", {
      token: employee.token,
      body: { businessId: ownBusinessId },
    });
    assertEq(res.status, 403, "status");
  });

  await check("employee cannot remove an employee", async () => {
    const res = await api("POST", "/removeEmployees/", {
      token: employee.token,
      body: {
        businessId: ownBusinessId,
        employeeId: employee.employeeId || 1,
        userPassword: employee.registerPassword,
      },
    });
    assertEq(res.status, 403, "status");
  });

  await check("password confirmation is tied to the token user", async () => {
    const res = await api("POST", "/updateUsers", {
      token: owner.token,
      body: {
        userID: employee.userID,
        userPassword: employee.registerPassword,
        fullName: owner.fullName,
        phoneNumber: owner.registerPhone,
        newPassword: "noChangeOnPassword",
      },
    });
    assertEq(res.status, 401, "status");
  });

  await check("expired trial blocks new sales with 402", async () => {
    const subs = await query(
      `SELECT subscriptionId, endDate FROM customerSubscription
       WHERE customerId = ? AND planCode = 'trial' AND status = 'active'
       ORDER BY subscriptionId DESC LIMIT 1`,
      [owner.userID]
    );
    if (subs.length === 0) throw new Error("owner trial subscription not found");
    const originalEnd = subs[0].endDate;
    await query(
      `UPDATE customerSubscription SET endDate = DATE_SUB(NOW(), INTERVAL 1 DAY)
       WHERE subscriptionId = ?`,
      [subs[0].subscriptionId]
    );
    try {
      const res = await api("POST", "/Sales", {
        token: owner.token,
        body: { businessId: ownBusinessId },
      });
      assertEq(res.status, 402, "status");
      assertEq(res.data.code, "SUBSCRIPTION_REQUIRED", "code");
    } finally {
      await query(
        `UPDATE customerSubscription SET endDate = ? WHERE subscriptionId = ?`,
        [originalEnd, subs[0].subscriptionId]
      );
    }
  });

  await check("owner still reaches own business routes", async () => {
    const res = await api("GET", "/Sales", {
      token: owner.token,
      query: { businessId: ownBusinessId },
    });
    assertEq(res.status, 200, "status");
  });
};

module.exports = { runTenancyTests };
