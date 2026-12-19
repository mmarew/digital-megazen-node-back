// 07 — Wallet, manual and SantimPay deposits, plans, pricing, subscriptions.
const path = require("path");
const fs = require("fs");
const http = require("http");
const { execFileSync } = require("child_process");
const { v4: uuidv4 } = require("uuid");
const jwt = require("jsonwebtoken");
const { usersData, runId } = require("../constants");
const { api, assertEq, check } = require("../Utils");
const { query } = require("../db");
const Config = require("../../Config/app.config");
const { ROLES } = require("../../Config/roles");
const { signES256 } = require("../../Utils/SantimPayService");

const BACKEND_DIR = path.resolve(__dirname, "../..");
const localDate = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
};

const grant = (userUniqueId, roleName) => {
  execFileSync(
    process.execPath,
    [path.join(BACKEND_DIR, "Scripts/grantRole.js"), "--user-unique-id", userUniqueId, "--role", roleName],
    { cwd: BACKEND_DIR, env: process.env, stdio: "pipe" }
  );
};

const userUniqueIdOf = async (userId) => {
  const rows = await query(`SELECT uniqueId FROM usersTable WHERE userId = ? LIMIT 1`, [userId]);
  return rows[0].uniqueId;
};

const findRole = async (userId, roleUniqueId, token) => {
  const res = await api("GET", "/UserRoles", {
    token,
    query: { userUniqueId: await userUniqueIdOf(userId), roleUniqueId },
  });
  assertEq(res.status, 200, "list user roles status");
  return (res.data.data || []).find((r) => r.roleUniqueId === roleUniqueId);
};

const makeReceiptForm = (fields) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  form.append("receipt", new Blob(["fake receipt"], { type: "image/png" }), "receipt.png");
  return form;
};

const signWebhook = (payload) =>
  signES256({ ...payload, merId: Config.SANTIMPAY.MERCHANT_ID }, Config.SANTIMPAY.PRIVATE_KEY);

const runBillingTests = async () => {
  console.log("\n━━━ 07 · BILLING ━━━");
  const owner = usersData.owner;
  const employee = usersData.employee;
  owner.uniqueId = await userUniqueIdOf(owner.userID);
  employee.uniqueId = await userUniqueIdOf(employee.userID);
  // Idempotent bootstrap so this suite also works when run with `runner 07`.
  grant(owner.uniqueId, "super_admin");
  grant(employee.uniqueId, "admin");

  let wallet = 0;
  let starterPricing = null;
  let firstDeposit = null;
  let rejectedDeposit = null;
  let createdPlan = null;
  let createdPricing = null;
  let ownerSubscription = null;

  await check("GET /Subscription/plans returns active plans and dated prices", async () => {
    const res = await api("GET", "/Subscription/plans", { token: owner.token });
    assertEq(res.status, 200, "status");
    const plans = res.data.data || [];
    const codes = plans.map((p) => p.planCode).sort();
    assertEq(codes.includes("starter") && codes.includes("pro") && codes.includes("trial"), true, "seeded plans");
    const starter = plans.find((p) => p.planCode === "starter");
    assertEq(starter.pricing.length, 3, "starter price rows");
    starterPricing = starter.pricing.find((p) => p.durationDays === 30);
    assertEq(starterPricing.price, 500, "starter 30 day price");
    assertEq(starterPricing.pricingUniqueId.length, 36, "pricing UUID");
    assertEq(Object.keys(starter).some((k) => /Id$/.test(k) && k !== "planUniqueId" && k !== "createdByUniqueId" && k !== "updatedByUniqueId"), false, "no numeric ids");
  });

  await check("GET /Subscription/me returns trial plan, limits, days left, and zero wallet", async () => {
    const res = await api("GET", "/Subscription/me", { token: owner.token });
    assertEq(res.status, 200, "status");
    const data = res.data.data;
    assertEq(data.subscription.planCode, "trial", "trial plan");
    assertEq(data.subscription.status, "active", "active");
    assertEq(data.planLimits.maxProducts, 50, "trial limits from DB");
    assertEq(data.daysLeft > 0, true, "days left");
    assertEq(data.walletBalance, 0, "wallet empty");
    ownerSubscription = data.subscription;
  });

  await check("customer submits a manual deposit with a receipt", async () => {
    const res = await api("POST", "/CustomerDeposit", {
      token: owner.token,
      query: { token: owner.token },
      form: makeReceiptForm({ amount: "1000", reference: `ref-a-${runId}` }),
    });
    assertEq(res.status, 201, "status");
    firstDeposit = res.data.data;
    assertEq(firstDeposit.status, "requested", "requested status");
    assertEq(firstDeposit.amount, 1000, "amount");
    assertEq(firstDeposit.depositUniqueId.length, 36, "deposit UUID");
    assertEq(firstDeposit.depositId, undefined, "no numeric id");
  });

  await check("customer submits a second manual deposit for rejection", async () => {
    const res = await api("POST", "/CustomerDeposit", {
      token: owner.token,
      query: { token: owner.token },
      form: makeReceiptForm({ amount: "50", reference: `ref-b-${runId}` }),
    });
    assertEq(res.status, 201, "status");
    rejectedDeposit = res.data.data;
  });

  await check("GET /CustomerDeposit lists only the caller's deposits", async () => {
    const ownerList = await api("GET", "/CustomerDeposit", { token: owner.token });
    assertEq(ownerList.status, 200, "owner list");
    const mine = ownerList.data.data || [];
    assertEq(mine.some((d) => d.depositUniqueId === firstDeposit.depositUniqueId), true, "owner sees own deposit");
    assertEq(mine.every((d) => d.depositId === undefined && d.customerId === undefined), true, "public ids only");
    const empList = await api("GET", "/CustomerDeposit", { token: employee.token });
    assertEq((empList.data.data || []).some((d) => d.depositUniqueId === firstDeposit.depositUniqueId), false, "other customer cannot see it");
  });

  await check("admin list filters by customerUniqueId and returns public fields", async () => {
    const res = await api("GET", "/Admin/CustomerDeposits", {
      token: employee.token,
      query: { customerUniqueId: owner.uniqueId, status: "requested" },
    });
    assertEq(res.status, 200, "status");
    const rows = res.data.data || [];
    assertEq(rows.some((d) => d.depositUniqueId === firstDeposit.depositUniqueId), true, "admin sees deposit");
    assertEq(rows.every((d) => d.depositId === undefined && d.customerId === undefined), true, "public ids only");
  });

  await check("customer-only user cannot approve or adjust money", async () => {
    const employeeAdmin = await findRole(employee.userID, ROLES.ADMIN.roleUniqueId, owner.token);
    await api("PATCH", `/UserRoles/${employeeAdmin.userRoleUniqueId}/status`, {
      token: owner.token,
      body: { status: "suspend", reason: "test pure customer" },
    });
    const approve = await api("POST", `/Admin/CustomerDeposits/${firstDeposit.depositUniqueId}/approve`, {
      token: employee.token,
      body: {},
    });
    assertEq(approve.status, 403, "approve blocked");
    const adjust = await api("POST", "/Admin/CustomerBalances/adjust", {
      token: employee.token,
      body: { customerUniqueId: owner.uniqueId, amount: 100, reason: "not allowed" },
    });
    assertEq(adjust.status, 403, "adjust blocked");
    await api("PATCH", `/UserRoles/${employeeAdmin.userRoleUniqueId}/status`, {
      token: owner.token,
      body: { status: "active" },
    });
  });

  await check("admin approves manual deposit once and credits wallet", async () => {
    const res = await api("POST", `/Admin/CustomerDeposits/${firstDeposit.depositUniqueId}/approve`, {
      token: employee.token,
      body: {},
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data.status, "approved", "approved");
    assertEq(Boolean(res.data.data.reviewedByUniqueId), true, "reviewer public uuid");
    const again = await api("POST", `/Admin/CustomerDeposits/${firstDeposit.depositUniqueId}/approve`, {
      token: employee.token,
      body: {},
    });
    assertEq(again.status, 409, "second approve blocked");
    wallet = 1000;
    const walletRes = await api("GET", "/CustomerBalance", { token: owner.token });
    assertEq(walletRes.data.data.balance, wallet, "balance");
    const ledger = walletRes.data.data.ledger || [];
    assertEq(ledger.length, 1, "one ledger row");
    assertEq(ledger[0].transactionUniqueId, firstDeposit.depositUniqueId, "ledger points to deposit UUID");
  });

  await check("admin rejects the second manual deposit with reason and no credit", async () => {
    const bad = await api("POST", `/Admin/CustomerDeposits/${rejectedDeposit.depositUniqueId}/reject`, {
      token: employee.token,
      body: { reason: "" },
    });
    assertEq(bad.status, 400, "reason required");
    const res = await api("POST", `/Admin/CustomerDeposits/${rejectedDeposit.depositUniqueId}/reject`, {
      token: employee.token,
      body: { reason: "receipt does not match statement" },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data.status, "rejected", "rejected");
    const walletRes = await api("GET", "/CustomerBalance", { token: owner.token });
    assertEq(walletRes.data.data.balance, wallet, "balance unchanged");
  });

  await check("admin adjustment adds a signed ledger row and blocks overdraft", async () => {
    const res = await api("POST", "/Admin/CustomerBalances/adjust", {
      token: employee.token,
      body: { customerUniqueId: owner.uniqueId, amount: -100, reason: "test adjustment" },
    });
    assertEq(res.status, 201, "status");
    wallet -= 100;
    const over = await api("POST", "/Admin/CustomerBalances/adjust", {
      token: employee.token,
      body: { customerUniqueId: owner.uniqueId, amount: -100000, reason: "too much" },
    });
    assertEq(over.status, 402, "overdraft blocked");
    const walletRes = await api("GET", "/CustomerBalance", { token: owner.token });
    assertEq(walletRes.data.data.balance, wallet, "balance after adjustment");
    assertEq((walletRes.data.data.ledger || []).every((r) => r.balanceId === undefined), true, "public ledger ids only");
  });

  await check("customer buys a paid plan from wallet; it queues after the active trial", async () => {
    const res = await api("POST", "/Subscription/buy", {
      token: owner.token,
      body: { pricingUniqueId: starterPricing.pricingUniqueId },
    });
    assertEq(res.status, 201, "status");
    const sub = res.data.data.subscription;
    assertEq(sub.planCode, "starter", "plan");
    assertEq(sub.pricePaid, 500, "price");
    assertEq(new Date(sub.startDate) > new Date(ownerSubscription.endDate), true, "starts after trial");
    wallet -= 500;
    assertEq(res.data.data.newBalance, wallet, "new balance");

    const second = await api("POST", "/Subscription/buy", {
      token: owner.token,
      body: { pricingUniqueId: starterPricing.pricingUniqueId },
    });
    assertEq(second.status, 409, "one active or queued paid plan");

    const me = await api("GET", "/Subscription/me", { token: owner.token });
    assertEq(me.data.data.subscription.planCode, "trial", "trial still current");
    const history = await api("GET", "/Subscription/history", { token: owner.token });
    assertEq((history.data.data || []).length, 2, "trial + paid history");
  });

  await check("buy with not enough balance returns 402", async () => {
    const res = await api("POST", "/Subscription/buy", {
      token: employee.token,
      body: { pricingUniqueId: starterPricing.pricingUniqueId },
    });
    assertEq(res.status, 402, "status");
    assertEq(res.data.code, "INSUFFICIENT_BALANCE", "code");
  });

  await check("admin can read plans but only super_admin can create or update them", async () => {
    const list = await api("GET", "/Admin/SubscriptionPlan", { token: employee.token });
    assertEq(list.status, 200, "admin read");
    const body = {
      planCode: `test_${runId}`,
      planName: `Test Plan ${runId}`,
      description: "created by E2E",
      isFree: false,
      isActive: true,
      maxBusinesses: 2,
      maxProducts: 100,
      maxEmployees: 3,
      maxSalesPerMonth: 500,
      maxPurchasesPerMonth: 500,
    };
    const denied = await api("POST", "/Admin/SubscriptionPlan", {
      token: employee.token,
      body,
    });
    assertEq(denied.status, 403, "admin cannot create plan");
    const created = await api("POST", "/Admin/SubscriptionPlan", {
      token: owner.token,
      body,
    });
    assertEq(created.status, 201, "super admin creates plan");
    createdPlan = created.data.data;
    assertEq(createdPlan.planUniqueId.length, 36, "plan UUID");
    const updated = await api("PUT", "/Admin/SubscriptionPlan", {
      token: owner.token,
      body: { planUniqueId: createdPlan.planUniqueId, planName: `Updated Plan ${runId}` },
    });
    assertEq(updated.status, 200, "update plan");
    assertEq(updated.data.data.planName, `Updated Plan ${runId}`, "updated name");
  });

  await check("super_admin adds a price, overlap is rejected, and old price can be closed", async () => {
    const priceBody = {
      planUniqueId: createdPlan.planUniqueId,
      price: 100,
      durationDays: 30,
      effectiveFrom: localDate(0),
    };
    const created = await api("POST", "/Admin/SubscriptionPricing", {
      token: owner.token,
      body: priceBody,
    });
    assertEq(created.status, 201, "create price");
    createdPricing = created.data.data;
    assertEq(createdPricing.pricingUniqueId.length, 36, "pricing UUID");
    const overlap = await api("POST", "/Admin/SubscriptionPricing", {
      token: owner.token,
      body: priceBody,
    });
    assertEq(overlap.status, 409, "overlap rejected");
    const closed = await api("PUT", "/Admin/SubscriptionPricing", {
      token: owner.token,
      body: { pricingUniqueId: createdPricing.pricingUniqueId, effectiveTo: localDate(1), isActive: false },
    });
    assertEq(closed.status, 200, "close price");
    assertEq(closed.data.data.isActive, false, "closed");
    const list = await api("GET", "/Admin/SubscriptionPricing", {
      token: employee.token,
      query: { planUniqueId: createdPlan.planUniqueId },
    });
    assertEq(list.status, 200, "admin reads pricing");
    assertEq((list.data.data || []).length, 1, "one price row");
  });

  await check("admin cancels a subscription with reason and no refund", async () => {
    const history = await api("GET", "/Subscription/history", { token: owner.token });
    const paid = (history.data.data || []).find((s) => s.planCode === "starter");
    const bad = await api("POST", `/Admin/Subscriptions/${paid.subscriptionUniqueId}/cancel`, {
      token: employee.token,
      body: { reason: "" },
    });
    assertEq(bad.status, 400, "reason required");
    const res = await api("POST", `/Admin/Subscriptions/${paid.subscriptionUniqueId}/cancel`, {
      token: employee.token,
      body: { reason: "test cancel" },
    });
    assertEq(res.status, 200, "cancel status");
    assertEq(res.data.data.status, "cancelled", "cancelled");
    const walletRes = await api("GET", "/CustomerBalance", { token: owner.token });
    assertEq(walletRes.data.data.balance, wallet, "no automatic refund");
  });

  let mockServer = null;
  let gatewayDeposit = null;
  let gatewayTxnId = null;

  await check("SantimPay checkout creates a PENDING deposit with returned URL", async () => {
    mockServer = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => { raw += chunk; });
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ url: "https://checkout.santimpay.test/pay/abc" }));
      });
    });
    await new Promise((resolve) => mockServer.listen(2099, "127.0.0.1", resolve));
    const res = await api("POST", "/CustomerDeposit/initiate", {
      token: owner.token,
      body: { amount: 10 },
    });
    assertEq(res.status, 201, "status");
    gatewayDeposit = res.data.data;
    assertEq(gatewayDeposit.status, "PENDING", "PENDING");
    assertEq(gatewayDeposit.checkoutUrl, "https://checkout.santimpay.test/pay/abc", "checkout URL");
    assertEq(gatewayDeposit.depositUniqueId.length, 36, "UUID");
  });

  await check("SantimPay checkout rejects amount below 5 ETB", async () => {
    const res = await api("POST", "/CustomerDeposit/initiate", {
      token: owner.token,
      body: { amount: 4.99 },
    });
    assertEq(res.status, 400, "status");
  });

  await check("webhook rejects missing and invalid signatures", async () => {
    const body = {
      txnId: `txn-${runId}-1`,
      thirdPartyId: gatewayDeposit.depositUniqueId,
      Status: "COMPLETED",
      amount: 9.5,
      totalAmount: 10,
      currency: "ETB",
      paymentVia: "telebilr",
      message: "paid",
    };
    const missing = await api("POST", "/PaymentWebhook/santimpay", { body });
    assertEq(missing.status, 401, "missing token");
    const token = signWebhook(body);
    const tampered = await api("POST", "/PaymentWebhook/santimpay", {
      body: { ...body, totalAmount: 999 },
      headers: { "Signed-Token": token, "Content-Type": "application/json" },
    });
    assertEq(tampered.status, 401, "body tamper rejected");
  });

  await check("valid webhook settles gross amount once and credits wallet", async () => {
    gatewayTxnId = `txn-${runId}-1`;
    const body = {
      txnId: gatewayTxnId,
      thirdPartyId: gatewayDeposit.depositUniqueId,
      Status: "COMPLETED",
      amount: 9.5,
      totalAmount: 10,
      currency: "ETB",
      paymentVia: "telebirr",
      message: "paid",
    };
    const res = await api("POST", "/PaymentWebhook/santimpay", {
      body,
      headers: { "Signed-Token": signWebhook(body), "Content-Type": "application/json" },
    });
    assertEq(res.status, 200, "status");
    assertEq(res.data.data.status, "COMPLETED", "completed");
    assertEq(res.data.data.updated, true, "updated");
    wallet += 10;
    const duplicate = await api("POST", "/PaymentWebhook/santimpay", {
      body,
      headers: { "Signed-Token": signWebhook(body), "Content-Type": "application/json" },
    });
    assertEq(duplicate.status, 200, "duplicate status");
    assertEq(duplicate.data.data.updated, false, "duplicate no-op");
    const walletRes = await api("GET", "/CustomerBalance", { token: owner.token });
    assertEq(walletRes.data.data.balance, wallet, "credited once");
  });

  await check("amount mismatch fails closed; late success on FAILED credits once", async () => {
    const initiate = await api("POST", "/CustomerDeposit/initiate", {
      token: owner.token,
      body: { amount: 20 },
    });
    assertEq(initiate.status, 201, "initiate");
    const depositId = initiate.data.data.depositUniqueId;
    const badBody = {
      txnId: `txn-${runId}-2bad`,
      thirdPartyId: depositId,
      Status: "COMPLETED",
      amount: 19,
      totalAmount: 19,
      currency: "ETB",
      paymentVia: "telebirr",
      message: "wrong amount",
    };
    const mismatch = await api("POST", "/PaymentWebhook/santimpay", {
      body: badBody,
      headers: { "Signed-Token": signWebhook(badBody), "Content-Type": "application/json" },
    });
    assertEq(mismatch.status, 200, "mismatch response");
    assertEq(mismatch.data.data.status, "FAILED", "failed closed");
    const before = await api("GET", "/CustomerBalance", { token: owner.token });
    assertEq(before.data.data.balance, wallet, "no credit on mismatch");

    const goodBody = {
      ...badBody,
      txnId: `txn-${runId}-2good`,
      amount: 20,
      totalAmount: 20,
      message: "late success",
    };
    const late = await api("POST", "/PaymentWebhook/santimpay", {
      body: goodBody,
      headers: { "Signed-Token": signWebhook(goodBody), "Content-Type": "application/json" },
    });
    assertEq(late.status, 200, "late success status");
    assertEq(late.data.data.status, "COMPLETED", "completed");
    wallet += 20;
    const after = await api("GET", "/CustomerBalance", { token: owner.token });
    assertEq(after.data.data.balance, wallet, "late success credited once");
  });

  await check("one external transaction cannot settle two deposits", async () => {
    const initiate = await api("POST", "/CustomerDeposit/initiate", {
      token: owner.token,
      body: { amount: 5 },
    });
    const depositId = initiate.data.data.depositUniqueId;
    const body = {
      txnId: gatewayTxnId,
      thirdPartyId: depositId,
      Status: "COMPLETED",
      amount: 5,
      totalAmount: 5,
      currency: "ETB",
      paymentVia: "telebirr",
      message: "reuse txn",
    };
    const res = await api("POST", "/PaymentWebhook/santimpay", {
      body,
      headers: { "Signed-Token": signWebhook(body), "Content-Type": "application/json" },
    });
    assertEq(res.status, 409, "duplicate txn rejected");
    const walletRes = await api("GET", "/CustomerBalance", { token: owner.token });
    assertEq(walletRes.data.data.balance, wallet, "no extra credit");
  });

  await check("webhook never changes a manual deposit", async () => {
    const body = {
      txnId: `txn-${runId}-manual`,
      thirdPartyId: rejectedDeposit.depositUniqueId,
      Status: "COMPLETED",
      amount: 50,
      totalAmount: 50,
      currency: "ETB",
      paymentVia: "telebirr",
      message: "forged manual",
    };
    const res = await api("POST", "/PaymentWebhook/santimpay", {
      body,
      headers: { "Signed-Token": signWebhook(body), "Content-Type": "application/json" },
    });
    assertEq(res.status, 200, "no-op status");
    assertEq(res.data.data.updated, false, "manual deposit untouched");
    const walletRes = await api("GET", "/CustomerBalance", { token: owner.token });
    assertEq(walletRes.data.data.balance, wallet, "no credit");
  });

  await check("stop the mock SantimPay server", async () => {
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
  });

  await check("clean up test plan and receipt files", async () => {
    if (createdPlan) {
      await query(
        `DELETE sp FROM subscriptionPricing sp JOIN subscriptionPlan p ON p.planId = sp.planId
         WHERE p.planUniqueId = ?`,
        [createdPlan.planUniqueId]
      );
      await query(`DELETE FROM subscriptionPlan WHERE planUniqueId = ?`, [createdPlan.planUniqueId]);
    }
    for (const file of [firstDeposit?.receiptFileName, rejectedDeposit?.receiptFileName]) {
      if (!file) continue;
      try {
        fs.unlinkSync(path.join(BACKEND_DIR, "uploads", file));
      } catch {
        // already removed
      }
    }
  });
};

module.exports = { runBillingTests };
