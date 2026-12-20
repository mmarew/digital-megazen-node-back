// 02 — Business lifecycle (create / read / rename)
const { usersData, business } = require("../constants");
const { api, assertEq, check, matrix } = require("../Utils");

const runBusinessTests = async () => {
  console.log("\n━━━ 02 · BUSINESS ━━━");
  const owner = usersData.owner;

  await matrix({
    name: "createBusiness",
    path: "/business/createbusiness",
    token: owner.token,
    valid: { businessName: business.businessName },
    runValid: false, // exercised explicitly below
    mutations: [
      { name: "missing businessName", remove: ["businessName"] },
      { name: "empty businessName", set: { businessName: "" } },
    ],
  });

  await check("createBusiness — creates the test business", async () => {
    const res = await api("POST", "/business/createbusiness", {
      token: owner.token,
      body: { businessName: business.businessName },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "Message");
  });

  await check("createBusiness — same name for same owner rejected", async () => {
    const res = await api("POST", "/business/createbusiness", {
      token: owner.token,
      body: { businessName: business.businessName },
    });
    assertEq(res.status, 400, "status");
    assertEq(res.data.Message, "Error", "Message");
  });

  await check(
    "createBusiness — different owners may share a display name (unique name suffixed)",
    async () => {
      const res = await api("POST", "/business/createbusiness", {
        token: usersData.employee.token, // employee owns no business yet
        body: { businessName: business.businessName },
      });
      assertEq(res.status, 200, "status");
    }
  );

  await check("getBusiness — lists created business with ids", async () => {
    const res = await api("GET", "/business/getBusiness", {
      token: owner.token,
    });
    assertEq(res.status, 200, "status");
    const mine = (res.data.myBusiness || []).find(
      (b) => b.BusinessID && b.BusinessName === business.businessName
    );
    if (!mine) throw new Error("created business not found in myBusiness");
    business.businessId = mine.BusinessID;
    business.businessUUID = mine.businessUUID;
    business.uniqueBusinessName = mine.uniqueBusinessName;
  });

  await check("openBusiness — uuid resolves to owned business", async () => {
    const res = await api("GET", "/business/open", {
      token: owner.token,
      query: { businessuuid: business.businessUUID },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.businessId, business.businessId, "businessId");
    assertEq(res.data.openedBusiness, "myBusiness", "openedBusiness");
  });

  await check("updateBusinessName — renames the business", async () => {
    const res = await api("PUT", "/business/updateBusinessName", {
      token: owner.token,
      body: {
        targetBusinessId: business.businessId,
        businessname: business.renamedBusinessName,
      },
    });
    assertEq(res.status, 200, "status");
    const list = await api("GET", "/business/getBusiness", {
      token: owner.token,
    });
    const renamed = (list.data.myBusiness || []).find(
      (b) => b.BusinessID === business.businessId
    );
    assertEq(renamed?.BusinessName, business.renamedBusinessName, "renamed name");
  });

  await check(
    "removeEmployeersBusiness — non-member reports NoDataLikeThis",
    async () => {
      const res = await api("POST", "/removeEmployeersBusiness/", {
        token: owner.token,
        body: {
          businessId: business.businessId,
          userPassword: owner.registerPassword,
        },
      });
      assertEq(res.status, 200, "status");
      assertEq(res.data.data, "NoDataLikeThis", "data");
    }
  );

  await matrix({
    name: "deleteBusines (wrong-password guard)",
    path: "/business/deleteBusines",
    token: owner.token,
    valid: {
      businessId: business.businessId,
      userPassword: "totally-wrong-pass",
    },
    runValid: false, // we do NOT actually delete the business here
    mutations: [
      { name: "wrong password → 401", expectStatus: 401 },
      {
        name: "missing userPassword → auth2 rejects",
        remove: ["userPassword"],
        expectStatus: 401,
      },
    ],
  });

  await check("protected routes reject requests without a token", async () => {
    const res = await api("GET", "/business/getBusiness");
    assertEq(res.status, 401, "status without token");
    const bad = await api("GET", "/business/getBusiness", { token: "garbage" });
    assertEq(bad.status, 401, "status with forged token");
  });
};

module.exports = { runBusinessTests };
