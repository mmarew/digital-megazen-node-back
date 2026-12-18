// 01 — Registration, Login, verifyLogin, password reset cycle
const jwt = require("jsonwebtoken");
require("dotenv").config({ path: require("path").resolve(__dirname, "../../.env") });
const { usersData } = require("../constants");
const { api, assertEq, check, matrix } = require("../Utils");
const { query } = require("../db");

const signToken = (userID) => jwt.sign({ userID }, process.env.tokenKey);

const decodeJwt = (token) =>
  JSON.parse(Buffer.from(token.split(".")[1], "base64").toString());

// The public pin-list endpoint was removed for security. Tests read the pin
// straight from the database, like an SMS provider would receive it.
const fetchPin = async (phoneNumber) => {
  const rows = await query(
    `SELECT uc.passwordResetPin AS passwordResetPin
     FROM userCredential uc
     JOIN usersTable ut ON ut.userId = uc.userId
     WHERE ut.phoneNumber = ? LIMIT 1`,
    [phoneNumber]
  );
  if (rows.length === 0 || !rows[0].passwordResetPin) {
    throw new Error(`pin not found for ${phoneNumber}`);
  }
  return String(rows[0].passwordResetPin);
};

const runAuthTests = async () => {
  console.log("\n━━━ 01 · AUTH ━━━");
  const owner = usersData.owner;
  const employee = usersData.employee;

  // ── Registration ────────────────────────────────────────────────────────
  await matrix({
    name: "RegisterUsers",
    path: "/RegisterUsers/",
    valid: {
      fullName: owner.fullName,
      registerPhone: owner.registerPhone,
      registerPassword: owner.registerPassword,
    },
    runValid: false, // valid case is exercised explicitly below
    mutations: [
      { name: "missing fullName", remove: ["fullName"] },
      { name: "missing phone", remove: ["registerPhone"] },
      { name: "missing password", remove: ["registerPassword"] },
      { name: "empty password", set: { registerPassword: "" } },
      { name: "short phone", set: { registerPhone: "09" } },
    ],
  });

  await check("RegisterUsers — owner registers successfully", async () => {
    const res = await api("POST", "/RegisterUsers/", {
      body: {
        fullName: owner.fullName,
        registerPhone: owner.registerPhone,
        registerPassword: owner.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "Message");
    assertEq(typeof res.data.token, "string", "token type");
    const payload = decodeJwt(res.data.token);
    assertEq(typeof payload.userID, "number", "userID in token");
    owner.token = res.data.token;
    owner.userID = payload.userID;
  });

  await check("RegisterUsers — duplicate phone is rejected", async () => {
    const res = await api("POST", "/RegisterUsers/", {
      body: {
        fullName: owner.fullName,
        registerPhone: owner.registerPhone,
        registerPassword: owner.registerPassword,
      },
    });
    assertEq(res.status, 400, "status");
    assertEq(res.data.Message, "Error", "Message");
  });

  await check("RegisterUsers — employee registers successfully", async () => {
    const res = await api("POST", "/RegisterUsers/", {
      body: {
        fullName: employee.fullName,
        registerPhone: employee.registerPhone,
        registerPassword: employee.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    employee.token = res.data.token;
    employee.userID = decodeJwt(res.data.token).userID;
  });

  // ── Login ───────────────────────────────────────────────────────────────
  await matrix({
    name: "Login",
    path: "/Login/",
    valid: {
      phoneNumber: owner.registerPhone,
      Password: owner.registerPassword,
    },
    mutations: [
      { name: "missing password", remove: ["Password"] },
      { name: "empty password", set: { Password: "" } },
      { name: "wrong password", set: { Password: "definitely-wrong" } },
      {
        name: "unregistered phone",
        replace: { phoneNumber: "0999999999", Password: "whatever1" },
      },
    ],
  });

  await check("Login — valid credentials return token", async () => {
    const res = await api("POST", "/Login/", {
      body: {
        phoneNumber: owner.registerPhone,
        Password: owner.registerPassword,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "Message");
    assertEq(decodeJwt(res.data.token).userID, owner.userID, "userID claim");
    owner.token = res.data.token; // refresh
  });

  // ── verifyLogin / getMyProfile ──────────────────────────────────────────
  await check("verifyLogin — token resolves to alreadyConnected", async () => {
    const res = await api("POST", "/Login/verifyLogin/", {
      token: owner.token,
      body: { userID: owner.userID },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data, "alreadyConnected", "data");
  });

  await matrix({
    name: "verifyLogin",
    path: "/Login/verifyLogin/",
    token: owner.token,
    valid: { userID: owner.userID },
    // authMiddleware overwrites req.body.userID with the JWT identity, so
    // spoofed body values are ignored — worth pinning as a security property
    mutations: [
      {
        name: "spoofed userID ignored — token identity wins",
        set: { userID: usersData.employee.userID },
        expectStatus: 200,
        verify: (data) => {
          assertEq(data.data, "alreadyConnected", "data");
          assertEq(data.result[0].userId, owner.userID, "owner identity used");
        },
      },
      {
        name: "unknown token identity → dataNotFound",
        token: signToken(999999999),
        replace: {},
        expectStatus: 200,
        verify: (data) => assertEq(data.data, "dataNotFound", "data"),
      },
    ],
  });

  await check("getMyProfile — returns the owner row", async () => {
    const res = await api("POST", "/getMyProfile/", {
      token: owner.token,
      body: { userID: owner.userID },
    });
    assertEq(res.status, 200, "status");
    assertEq(Array.isArray(res.data.data), true, "data array");
    assertEq(res.data.data[0].phoneNumber, owner.registerPhone, "phone");
  });

  await matrix({
    name: "getMyProfile",
    path: "/getMyProfile/",
    token: owner.token,
    valid: { userID: owner.userID },
    mutations: [
      {
        name: "spoofed userID ignored — returns owner row",
        set: { userID: usersData.employee.userID },
        expectStatus: 200,
        verify: (data) =>
          assertEq(data.data[0].phoneNumber, owner.registerPhone, "owner row"),
      },
      {
        name: "unknown identity → empty list",
        token: signToken(999999999),
        replace: {},
        expectStatus: 200,
        verify: (data) =>
          assertEq(
            Array.isArray(data.data) && data.data.length === 0,
            true,
            "empty array"
          ),
      },
    ],
  });

  // ── Password reset cycle (on the OWNER account) ─────────────────────────
  await check("forgetRequest — issues reset pin", async () => {
    const res = await api("POST", "/forgetRequest", {
      body: { phoneNumber: owner.registerPhone },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "Message");
    assertEq(typeof res.data.uniqueId, "string", "uniqueId");
    owner.forgetUniqueId = res.data.uniqueId;
  });

  await check("forgetRequest — unknown phone rejected", async () => {
    const res = await api("POST", "/forgetRequest", {
      body: { phoneNumber: "0999999999" },
    });
    assertEq(res.status, 400, "status");
    assertEq(res.data.Message, "Error", "Message");
  });

  let pinCode = null;
  await check("requestPasswordReset — pin retrievable over HTTP", async () => {
    pinCode = await fetchPin(owner.registerPhone);
  });

  await check("verifyPin — wrong pin rejected", async () => {
    const res = await api("POST", "/verifyPin", {
      body: {
        phoneNumber: owner.registerPhone,
        pincode: "000000",
        forgetUniqueId: owner.forgetUniqueId,
      },
    });
    assertEq(res.status, 400, "status");
    assertEq(res.data.Message, "Error", "Message");
  });

  await check("verifyPin — correct pin accepted", async () => {
    const res = await api("POST", "/verifyPin", {
      body: {
        phoneNumber: owner.registerPhone,
        pincode: pinCode,
        forgetUniqueId: owner.forgetUniqueId,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "Message");
    assertEq(res.data.data, "correctPin", "data");
  });

  await check(
    "updateChangeInpassword — mismatched retyped password rejected by validator",
    async () => {
      const res = await api("POST", "/updateChangeInpassword/", {
        body: {
          phoneNumber: owner.registerPhone,
          password: { password: "newPass123", retypedPassword: "other456" },
          forgetUniqueId: owner.forgetUniqueId,
        },
      });
      assertEq(res.status, 400, "status");
      assertEq(Array.isArray(res.data.errors), true, "errors array");
    }
  );

  await check("updateChangeInpassword — password changes", async () => {
    const res = await api("POST", "/updateChangeInpassword/", {
      body: {
        phoneNumber: owner.registerPhone,
        password: {
          password: "brandNewPass1",
          retypedPassword: "brandNewPass1",
        },
        forgetUniqueId: owner.forgetUniqueId,
      },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.Message, "Success", "Message");
  });

  await check("Login — works with the NEW password", async () => {
    const res = await api("POST", "/Login/", {
      body: { phoneNumber: owner.registerPhone, Password: "brandNewPass1" },
    });
    assertEq(res.data.Message, "Success", "Message");
    owner.token = res.data.token;
  });

  // restore original password so later suites + cleanup stay consistent
  await check(
    "password restored to original for remaining suites",
    async () => {
      const f = await api("POST", "/forgetRequest", {
        body: { phoneNumber: owner.registerPhone },
      });
      owner.forgetUniqueId = f.data.uniqueId;
      const pin = await fetchPin(owner.registerPhone);
      const v = await api("POST", "/verifyPin", {
        body: {
          phoneNumber: owner.registerPhone,
          pincode: pin,
          forgetUniqueId: owner.forgetUniqueId,
        },
      });
      assertEq(v.data.Message, "Success", "verifyPin restore");
      const u = await api("POST", "/updateChangeInpassword/", {
        body: {
          phoneNumber: owner.registerPhone,
          password: {
            password: owner.registerPassword,
            retypedPassword: owner.registerPassword,
          },
          forgetUniqueId: owner.forgetUniqueId,
        },
      });
      assertEq(u.data.Message, "Success", "restore change");
      const l = await api("POST", "/Login/", {
        body: {
          phoneNumber: owner.registerPhone,
          Password: owner.registerPassword,
        },
      });
      assertEq(l.data.Message, "Success", "login after restore");
      owner.token = l.data.token;
    }
  );
};

module.exports = { runAuthTests };
