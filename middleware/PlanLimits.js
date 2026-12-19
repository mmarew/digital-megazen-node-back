const { pool } = require("../Config/db.config");
const { getPlan } = require("../Config/plans");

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
      return plan.maxProducts;
    case "employees":
      return plan.maxEmployees;
    case "sales":
      return plan.maxSalesPerMonth;
    case "purchases":
      return plan.maxPurchasesPerMonth;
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
      `SELECT plan, planExpiresAt FROM Business WHERE BusinessID = ? LIMIT 1`,
      [req.businessId]
    );
    if (rows.length === 0) {
      return res.status(403).json({ error: "You do not have access to this business." });
    }
    const { plan: planName, planExpiresAt } = rows[0];
    if (planName === "trial" && planExpiresAt && new Date(planExpiresAt) < new Date()) {
      return res.status(402).json({
        error: "Your trial has ended. Choose a plan to continue adding data.",
        code: "TRIAL_EXPIRED",
      });
    }
    const plan = getPlan(planName);
    const used = await countFor(limitKey, req.businessId);
    const limit = limitFor(limitKey, plan);
    if (used >= limit) {
      return res.status(402).json({
        error: `Your ${plan.name} plan limit is reached (${used}/${limit}). Upgrade your plan to add more.`,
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
