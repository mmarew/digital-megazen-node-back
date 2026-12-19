const { pool } = require("../Config/db.config");
const { getActiveSubscription, getPlanByCode } = require("../Services/subscription.service");

const countFor = async (limitKey, businessId) => {
  switch (limitKey) {
    case "products": {
      const [[row]] = await pool.query(
        `SELECT COUNT(*) AS total FROM products
         WHERE businessId = ? AND Status IN ('active','active_but_updated')`,
        [businessId]
      );
      return Number(row.total);
    }
    case "employees": {
      const [[row]] = await pool.query(
        `SELECT COUNT(*) AS total FROM employeeTable WHERE BusinessIDEmployee = ?`,
        [businessId]
      );
      return Number(row.total);
    }
    case "sales": {
      const [[row]] = await pool.query(
        `SELECT COUNT(*) AS total FROM salesTransaction
         WHERE businessId = ? AND registeredTimeDaily >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`,
        [businessId]
      );
      return Number(row.total);
    }
    case "purchases": {
      const [[row]] = await pool.query(
        `SELECT COUNT(*) AS total FROM purchaseTransaction
         WHERE businessId = ? AND registeredTimeDaily >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`,
        [businessId]
      );
      return Number(row.total);
    }
    default:
      return 0;
  }
};

const limitFor = (limitKey, plan) => {
  switch (limitKey) {
    case "products":
      return Number(plan.maxProducts);
    case "employees":
      return Number(plan.maxEmployees);
    case "sales":
      return Number(plan.maxSalesPerMonth);
    case "purchases":
      return Number(plan.maxPurchasesPerMonth);
    default:
      return Number.MAX_SAFE_INTEGER;
  }
};

// Blocks a create action when the business plan is expired or the resource
// count reached the plan limit. Must run after authMiddlewareIsAdmin(OrEmployee)
// so req.businessId is verified.
const enforcePlanLimit = (limitKey) => async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT ownerId FROM Business WHERE BusinessID = ? LIMIT 1`,
      [req.businessId]
    );
    if (rows.length === 0) {
      return res.status(403).json({ error: "You do not have access to this business." });
    }
    const activeSub = await getActiveSubscription(pool, rows[0].ownerId);
    if (!activeSub) {
      return res.status(402).json({
        error: "Your subscription has ended. Buy a plan to continue adding data.",
        code: "SUBSCRIPTION_REQUIRED",
      });
    }
    const plan = (await getPlanByCode(pool, activeSub.planCode)) || activeSub;
    const used = await countFor(limitKey, req.businessId);
    const limit = limitFor(limitKey, plan);
    if (used >= limit) {
      return res.status(402).json({
        error: `Your ${plan.planName} plan limit is reached (${used}/${limit}). Upgrade your plan to add more.`,
        code: "PLAN_LIMIT_REACHED",
      });
    }
    return next();
  } catch (error) {
    console.error("enforcePlanLimit error:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
};

module.exports = { enforcePlanLimit };
