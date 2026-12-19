const { v4: uuidv4 } = require("uuid");
const { pool, withDbLock } = require("../Config/db.config");
const { AppError } = require("../Utility/AppError");
const { planPublic, pricingPublic, subscriptionPublic } = require("../Utils/publicIds");
const { appendLedger, getBalanceForUpdate, getCurrentBalance } = require("./customerBalance.service");

const PLAN_SELECT = `
  SELECT p.*, cu.uniqueId AS createdByUniqueId, uu.uniqueId AS updatedByUniqueId
  FROM subscriptionPlan p
  LEFT JOIN usersTable cu ON cu.userId = p.createdBy
  LEFT JOIN usersTable uu ON uu.userId = p.updatedBy
`;
const PRICING_SELECT = `
  SELECT sp.*, p.planUniqueId, p.planCode,
         cu.uniqueId AS createdByUniqueId, uu.uniqueId AS updatedByUniqueId
  FROM subscriptionPricing sp
  JOIN subscriptionPlan p ON p.planId = sp.planId
  LEFT JOIN usersTable cu ON cu.userId = sp.createdBy
  LEFT JOIN usersTable uu ON uu.userId = sp.updatedBy
`;
const SUBSCRIPTION_SELECT = `
  SELECT s.*, u.uniqueId AS customerUniqueId,
         sp.pricingUniqueId, pu.uniqueId AS purchasedByUniqueId,
         cu.uniqueId AS cancelledByUniqueId
  FROM customerSubscription s
  JOIN usersTable u ON u.userId = s.customerId
  JOIN subscriptionPricing sp ON sp.pricingId = s.pricingId
  LEFT JOIN usersTable pu ON pu.userId = s.purchasedBy
  LEFT JOIN usersTable cu ON cu.userId = s.cancelledBy
`;

const fetchPlanPublic = async (executor, planUniqueId) => {
  const [[row]] = await executor.query(`${PLAN_SELECT} WHERE p.planUniqueId = ? LIMIT 1`, [planUniqueId]);
  return row ? planPublic(row) : null;
};
const fetchPricingPublic = async (executor, pricingUniqueId) => {
  const [[row]] = await executor.query(`${PRICING_SELECT} WHERE sp.pricingUniqueId = ? LIMIT 1`, [pricingUniqueId]);
  return row ? pricingPublic(row) : null;
};
const fetchSubscriptionPublic = async (executor, subscriptionUniqueId) => {
  const [[row]] = await executor.query(`${SUBSCRIPTION_SELECT} WHERE s.subscriptionUniqueId = ? LIMIT 1`, [subscriptionUniqueId]);
  return row ? subscriptionPublic(row) : null;
};

const getPlanByCode = async (executor, planCode) => {
  const [[row]] = await executor.query(
    `SELECT * FROM subscriptionPlan WHERE planCode = ? LIMIT 1`,
    [planCode]
  );
  return row || null;
};

const getActiveSubscription = async (executor, customerId, { forUpdate = false } = {}) => {
  const [[row]] = await executor.query(
    `SELECT s.*, p.maxBusinesses, p.maxProducts, p.maxEmployees,
            p.maxSalesPerMonth, p.maxPurchasesPerMonth, p.planUniqueId
     FROM customerSubscription s
     JOIN subscriptionPlan p ON p.planCode = s.planCode
     WHERE s.customerId = ? AND s.status = 'active'
       AND s.startDate <= NOW() AND s.endDate >= NOW()
     ORDER BY s.endDate DESC LIMIT 1 ${forUpdate ? "FOR UPDATE" : ""}`,
    [customerId]
  );
  return row || null;
};

const syncBusinessPlan = async (conn, customerId) => {
  const active = await getActiveSubscription(conn, customerId);
  if (active) {
    await conn.query(
      `UPDATE Business SET plan = ?, planExpiresAt = ? WHERE ownerId = ?`,
      [active.planCode, active.endDate, customerId]
    );
  } else {
    await conn.query(
      `UPDATE Business SET plan = 'trial', planExpiresAt = NULL WHERE ownerId = ?`,
      [customerId]
    );
  }
};

const createTrialForFirstBusiness = async (conn, customerId, purchasedBy) => {
  const [[existing]] = await conn.query(
    `SELECT COUNT(*) AS total FROM customerSubscription WHERE customerId = ?`,
    [customerId]
  );
  if (Number(existing.total) > 0) return null;
  const [[plan]] = await conn.query(
    `SELECT * FROM subscriptionPlan WHERE planCode = 'trial' LIMIT 1`
  );
  if (!plan) throw new AppError("Trial plan is not configured.", AppError.INTERNAL_SERVER_ERROR);
  const [[pricing]] = await conn.query(
    `SELECT * FROM subscriptionPricing WHERE planId = ? ORDER BY pricingId ASC LIMIT 1`,
    [plan.planId]
  );
  if (!pricing) throw new AppError("Trial pricing is not configured.", AppError.INTERNAL_SERVER_ERROR);
  const subscriptionUniqueId = uuidv4();
  // Start one second in the past so MySQL DATETIME rounding never stores a
  // startDate in the future and blocks the new trial immediately.
  const start = new Date(Date.now() - 1000);
  const end = new Date(start.getTime() + Number(pricing.durationDays) * 86400000);
  await conn.query(
    `INSERT INTO customerSubscription
      (subscriptionUniqueId, customerId, pricingId, planCode, planName, pricePaid,
       currency, durationDays, startDate, endDate, status, purchasedBy, createdAt, updatedAt)
     VALUES (?,?,?,?,?,0,?,?,?,?,'active',?,NOW(),NOW())`,
    [subscriptionUniqueId, customerId, pricing.pricingId, plan.planCode, plan.planName,
     pricing.currency, pricing.durationDays, start, end, purchasedBy]
  );
  await syncBusinessPlan(conn, customerId);
  return subscriptionUniqueId;
};

// ── Customer plan and subscription reads ────────────────────────────────────

const listPublicPlans = async () => {
  const [plans] = await pool.query(`${PLAN_SELECT} WHERE p.isActive = 1 ORDER BY p.planId ASC`);
  const [pricing] = await pool.query(
    `${PRICING_SELECT}
     WHERE sp.isActive = 1 AND p.isActive = 1
       AND sp.effectiveFrom <= CURDATE()
       AND (sp.effectiveTo IS NULL OR sp.effectiveTo >= CURDATE())
     ORDER BY sp.planId ASC, sp.price ASC`
  );
  const byPlan = new Map();
  for (const row of pricing) {
    const list = byPlan.get(row.planUniqueId) || [];
    list.push(pricingPublic(row));
    byPlan.set(row.planUniqueId, list);
  }
  return {
    data: plans.map((row) => ({
      ...planPublic(row),
      pricing: byPlan.get(row.planUniqueId) || [],
    })),
  };
};

const getMySubscription = async (userId) => {
  const [users] = await pool.query(
    `SELECT userId, uniqueId FROM usersTable WHERE userId = ? LIMIT 1`,
    [userId]
  );
  if (users.length === 0) throw new AppError("User not found.", AppError.NOT_FOUND);
  const customer = users[0];
  await pool.query(
    `UPDATE customerSubscription SET status='expired', updatedAt=NOW()
     WHERE customerId = ? AND status='active' AND endDate < NOW()`,
    [customer.userId]
  );
  const active = await getActiveSubscription(pool, customer.userId);
  let subscription = null;
  let daysLeft = 0;
  let planLimits = null;
  if (active) {
    subscription = await fetchSubscriptionPublic(pool, active.subscriptionUniqueId);
    daysLeft = Math.max(0, Math.ceil((new Date(active.endDate).getTime() - Date.now()) / 86400000));
    planLimits = {
      planCode: active.planCode,
      planName: active.planName,
      maxBusinesses: Number(active.maxBusinesses),
      maxProducts: Number(active.maxProducts),
      maxEmployees: Number(active.maxEmployees),
      maxSalesPerMonth: Number(active.maxSalesPerMonth),
      maxPurchasesPerMonth: Number(active.maxPurchasesPerMonth),
    };
  }
  const walletBalance = await getCurrentBalance(pool, customer.userId);
  return {
    data: {
      customerUniqueId: customer.uniqueId,
      subscription,
      planLimits,
      daysLeft,
      walletBalance,
      currency: "ETB",
    },
  };
};

const getMyHistory = async (userId) => {
  const [rows] = await pool.query(
    `${SUBSCRIPTION_SELECT} WHERE s.customerId = ? ORDER BY s.startDate DESC, s.subscriptionId DESC`,
    [userId]
  );
  return { data: rows.map(subscriptionPublic) };
};

const buySubscription = async (userId, body) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [users] = await conn.query(
      `SELECT userId FROM usersTable WHERE userId = ? LIMIT 1`,
      [userId]
    );
    if (users.length === 0) throw new AppError("User not found.", AppError.NOT_FOUND);

    const [[pricing]] = await conn.query(
      `SELECT sp.*, p.planCode, p.planName, p.planUniqueId, p.isFree, p.isActive AS planActive
       FROM subscriptionPricing sp JOIN subscriptionPlan p ON p.planId = sp.planId
       WHERE sp.pricingUniqueId = ? LIMIT 1 FOR UPDATE`,
      [body.pricingUniqueId]
    );
    if (!pricing) throw new AppError("Pricing not found.", AppError.NOT_FOUND);
    if (!pricing.isActive || !pricing.planActive || pricing.planCode === "trial" || pricing.isFree) {
      throw new AppError("This pricing is not available for purchase.", AppError.BAD_REQUEST);
    }
    const now = new Date();
    const effFrom = new Date(pricing.effectiveFrom);
    const effTo = pricing.effectiveTo ? new Date(pricing.effectiveTo) : null;
    if (effFrom > now || (effTo && effTo < new Date(now.toDateString()))) {
      throw new AppError("This pricing is not available for purchase.", AppError.BAD_REQUEST);
    }

    const currentBalance = await getBalanceForUpdate(conn, userId);

    const [[paidActive]] = await conn.query(
      `SELECT subscriptionId FROM customerSubscription
       WHERE customerId = ? AND status='active' AND planCode <> 'trial' AND endDate >= NOW()
       LIMIT 1 FOR UPDATE`,
      [userId]
    );
    if (paidActive) {
      throw new AppError("You already have an active or scheduled paid plan.", AppError.CONFLICT);
    }

    const [[trial]] = await conn.query(
      `SELECT subscriptionId, endDate FROM customerSubscription
       WHERE customerId = ? AND status='active' AND planCode='trial'
         AND startDate <= NOW() AND endDate >= NOW()
       ORDER BY endDate DESC LIMIT 1 FOR UPDATE`,
      [userId]
    );
    let startDate;
    if (trial) {
      startDate = new Date(new Date(trial.endDate).getTime() + 86400000);
    } else {
      // Avoid DATETIME rounding into the future; the plan must be active now.
      startDate = new Date(Date.now() - 1000);
    }
    const endDate = new Date(startDate.getTime() + Number(pricing.durationDays) * 86400000);
    const price = Number(pricing.price);
    if (Math.round(currentBalance * 100) < Math.round(price * 100)) {
      throw new AppError({ message: "Not enough balance.", code: "INSUFFICIENT_BALANCE" }, 402);
    }

    const subscriptionUniqueId = uuidv4();
    await conn.query(
      `INSERT INTO customerSubscription
        (subscriptionUniqueId, customerId, pricingId, planCode, planName, pricePaid,
         currency, durationDays, startDate, endDate, status, purchasedBy, createdAt, updatedAt)
       VALUES (?,?,?,?,?,?,?,?,?,?,'active',?,NOW(),NOW())`,
      [subscriptionUniqueId, userId, pricing.pricingId, pricing.planCode, pricing.planName,
       price, pricing.currency, pricing.durationDays, startDate, endDate, userId]
    );
    const entry = await appendLedger(conn, {
      customerId: userId,
      transactionType: "Subscription",
      transactionUniqueId: subscriptionUniqueId,
      amount: -price,
      note: `${pricing.planName} (${pricing.durationDays} days)`,
      createdBy: userId,
    });
    if (startDate.getTime() <= Date.now()) {
      await syncBusinessPlan(conn, userId);
    }
    await conn.commit();
    return {
      data: {
        subscription: await fetchSubscriptionPublic(pool, subscriptionUniqueId),
        newBalance: entry.netBalance,
      },
    };
  } catch (error) {
    await conn.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      throw new AppError("This purchase is already processed.", AppError.CONFLICT);
    }
    throw error;
  } finally {
    conn.release();
  }
};

// ── Admin plan and pricing management ───────────────────────────────────────

const listAdminPlans = async () => {
  const [plans] = await pool.query(`${PLAN_SELECT} ORDER BY p.planId ASC`);
  const [pricing] = await pool.query(`${PRICING_SELECT} ORDER BY sp.planId ASC, sp.effectiveFrom DESC`);
  const byPlan = new Map();
  for (const row of pricing) {
    const list = byPlan.get(row.planUniqueId) || [];
    list.push(pricingPublic(row));
    byPlan.set(row.planUniqueId, list);
  }
  return {
    data: plans.map((row) => ({ ...planPublic(row), pricing: byPlan.get(row.planUniqueId) || [] })),
  };
};

const createPlan = async (actor, body) => {
  const planUniqueId = uuidv4();
  try {
    await pool.query(
      `INSERT INTO subscriptionPlan
        (planUniqueId, planCode, planName, description, isFree, isActive,
         maxBusinesses, maxProducts, maxEmployees, maxSalesPerMonth, maxPurchasesPerMonth,
         createdBy, updatedBy, createdAt, updatedAt)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),NOW())`,
      [planUniqueId, body.planCode, body.planName, body.description || null,
       body.isFree ? 1 : 0, body.isActive === false ? 0 : 1,
       body.maxBusinesses, body.maxProducts, body.maxEmployees,
       body.maxSalesPerMonth, body.maxPurchasesPerMonth, actor.userId, actor.userId]
    );
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw new AppError("Plan code already exists.", AppError.CONFLICT);
    throw error;
  }
  return { data: await fetchPlanPublic(pool, planUniqueId) };
};

const updatePlan = async (actor, body) => {
  const [[plan]] = await pool.query(
    `SELECT planId FROM subscriptionPlan WHERE planUniqueId = ? LIMIT 1`,
    [body.planUniqueId]
  );
  if (!plan) throw new AppError("Plan not found.", AppError.NOT_FOUND);
  const fields = ["planName", "description", "isFree", "isActive",
    "maxBusinesses", "maxProducts", "maxEmployees", "maxSalesPerMonth", "maxPurchasesPerMonth"];
  const sets = [];
  const values = [];
  for (const key of fields) {
    if (body[key] !== undefined) {
      sets.push(`${key} = ?`);
      if (key === "isFree" || key === "isActive") values.push(body[key] ? 1 : 0);
      else values.push(body[key]);
    }
  }
  if (sets.length === 0) throw new AppError("No fields provided to update.", AppError.BAD_REQUEST);
  sets.push("updatedBy = ?", "updatedAt = NOW()");
  values.push(actor.userId, plan.planId);
  await pool.query(`UPDATE subscriptionPlan SET ${sets.join(", ")} WHERE planId = ?`, values);
  return { data: await fetchPlanPublic(pool, body.planUniqueId) };
};

const listAdminPricing = async (query = {}) => {
  const where = [];
  const params = [];
  if (query.planUniqueId) {
    where.push("p.planUniqueId = ?");
    params.push(query.planUniqueId);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [rows] = await pool.query(
    `${PRICING_SELECT} ${whereSql} ORDER BY sp.planId ASC, sp.effectiveFrom DESC`,
    params
  );
  return { data: rows.map(pricingPublic) };
};

const createPricing = async (actor, body) => {
  const [[plan]] = await pool.query(
    `SELECT planId FROM subscriptionPlan WHERE planUniqueId = ? LIMIT 1`,
    [body.planUniqueId]
  );
  if (!plan) throw new AppError("Plan not found.", AppError.NOT_FOUND);
  const effectiveFrom = body.effectiveFrom;
  const effectiveTo = body.effectiveTo || null;
  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw new AppError("effectiveTo must be on or after effectiveFrom.", AppError.BAD_REQUEST);
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [overlap] = await conn.query(
      `SELECT pricingId FROM subscriptionPricing
       WHERE planId = ? AND isActive = 1
         AND effectiveFrom <= COALESCE(?, '9999-12-31')
         AND (effectiveTo IS NULL OR effectiveTo >= ?)
       LIMIT 1 FOR UPDATE`,
      [plan.planId, effectiveTo, effectiveFrom]
    );
    if (overlap.length > 0) {
      throw new AppError("This price overlaps an active price for the same plan.", AppError.CONFLICT);
    }
    const pricingUniqueId = uuidv4();
    await conn.query(
      `INSERT INTO subscriptionPricing
        (pricingUniqueId, planId, price, currency, durationDays, effectiveFrom, effectiveTo,
         isActive, createdBy, updatedBy, createdAt, updatedAt)
       VALUES (?,?,?,?,?,?,?,?,?,?,NOW(),NOW())`,
      [pricingUniqueId, plan.planId, body.price, "ETB", body.durationDays,
       effectiveFrom, effectiveTo, body.isActive === false ? 0 : 1, actor.userId, actor.userId]
    );
    await conn.commit();
    return { data: await fetchPricingPublic(pool, pricingUniqueId) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

const updatePricing = async (actor, body) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[pricing]] = await conn.query(
      `SELECT pricingId, effectiveFrom, effectiveTo, isActive
       FROM subscriptionPricing WHERE pricingUniqueId = ? LIMIT 1 FOR UPDATE`,
      [body.pricingUniqueId]
    );
    if (!pricing) throw new AppError("Pricing not found.", AppError.NOT_FOUND);
    const sets = [];
    const values = [];
    if (body.effectiveTo !== undefined) {
      if (body.effectiveTo) {
        const fromStr = new Date(pricing.effectiveFrom).toISOString().slice(0, 10);
        if (body.effectiveTo < fromStr) {
          throw new AppError("effectiveTo must be on or after effectiveFrom.", AppError.BAD_REQUEST);
        }
      }
      sets.push("effectiveTo = ?");
      values.push(body.effectiveTo || null);
    }
    if (body.isActive !== undefined) {
      sets.push("isActive = ?");
      values.push(body.isActive ? 1 : 0);
    }
    if (sets.length === 0) throw new AppError("No fields provided to update.", AppError.BAD_REQUEST);
    sets.push("updatedBy = ?", "updatedAt = NOW()");
    values.push(actor.userId, pricing.pricingId);
    await conn.query(`UPDATE subscriptionPricing SET ${sets.join(", ")} WHERE pricingId = ?`, values);
    await conn.commit();
    return { data: await fetchPricingPublic(pool, body.pricingUniqueId) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

// ── Admin cancel and expiry job ─────────────────────────────────────────────

const cancelSubscription = async (actor, subscriptionUniqueId, reason) => {
  const cleanReason = String(reason || "").trim();
  if (!cleanReason) throw new AppError("reason is required.", AppError.BAD_REQUEST);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[sub]] = await conn.query(
      `SELECT * FROM customerSubscription WHERE subscriptionUniqueId = ? FOR UPDATE`,
      [subscriptionUniqueId]
    );
    if (!sub) throw new AppError("Subscription not found.", AppError.NOT_FOUND);
    if (sub.status !== "active") {
      throw new AppError("Subscription is not active.", AppError.CONFLICT);
    }
    await conn.query(
      `UPDATE customerSubscription
       SET status='cancelled', cancelledBy=?, cancelledAt=NOW(), cancelReason=?, updatedAt=NOW()
       WHERE subscriptionId=?`,
      [actor.userId, cleanReason, sub.subscriptionId]
    );
    await syncBusinessPlan(conn, sub.customerId);
    await conn.commit();
    return { data: await fetchSubscriptionPublic(pool, subscriptionUniqueId) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

// Runs in every Node process on a timer. A DB lock makes sure only one
// process at a time does the work, even across several servers.
const expireSubscriptions = async () => {
  const locked = await withDbLock("megazen_expiry_job", async () => {
    const { getSystemActor } = require("../middleware/RoleAuth");
    await getSystemActor(); // expiry job needs an active system role
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [due] = await conn.query(
        `SELECT subscriptionId, customerId FROM customerSubscription
         WHERE status='active' AND endDate < NOW() FOR UPDATE`
      );
      if (due.length === 0) {
        await conn.commit();
        return { data: { expired: 0 } };
      }
      const ids = due.map((r) => r.subscriptionId);
      await conn.query(
        `UPDATE customerSubscription SET status='expired', updatedAt=NOW()
         WHERE subscriptionId IN (?)`,
        [ids]
      );
      const customers = [...new Set(due.map((r) => r.customerId))];
      for (const customerId of customers) {
        await syncBusinessPlan(conn, customerId);
      }
      await conn.commit();
      return { data: { expired: ids.length } };
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  });
  if (!locked.locked) return { data: { expired: 0, skipped: true } };
  return locked.value;
};

module.exports = {
  getPlanByCode,
  getActiveSubscription,
  syncBusinessPlan,
  createTrialForFirstBusiness,
  listPublicPlans,
  getMySubscription,
  getMyHistory,
  buySubscription,
  listAdminPlans,
  createPlan,
  updatePlan,
  listAdminPricing,
  createPricing,
  updatePricing,
  cancelSubscription,
  expireSubscriptions,
  fetchSubscriptionPublic,
};
