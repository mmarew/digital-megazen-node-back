const { pool } = require("../Config/db.config");

// Fixed UUIDs keep seed rows stable across restarts. Plan codes and limits
// match CUSTOMER_DEPOSIT_SUBSCRIPTION_PLAN.md.
const PLAN_SEED = [
  {
    planUniqueId: "95ea4212-2e42-462e-8bc2-9558f643f1c7",
    planCode: "trial",
    planName: "Trial",
    description: "Free 14-day trial for a new customer.",
    isFree: 1,
    maxBusinesses: 1,
    maxProducts: 50,
    maxEmployees: 2,
    maxSalesPerMonth: 200,
    maxPurchasesPerMonth: 200,
  },
  {
    planUniqueId: "62116b64-8ad0-4997-8bc7-f3b1f5ecb82c",
    planCode: "starter",
    planName: "Starter",
    description: "Starter plan for one business.",
    isFree: 0,
    maxBusinesses: 1,
    maxProducts: 500,
    maxEmployees: 5,
    maxSalesPerMonth: 2000,
    maxPurchasesPerMonth: 2000,
  },
  {
    planUniqueId: "80508423-0218-495e-9c6f-7c84ac701441",
    planCode: "pro",
    planName: "Pro",
    description: "Pro plan for growing customers.",
    isFree: 0,
    maxBusinesses: 5,
    maxProducts: 10000,
    maxEmployees: 25,
    maxSalesPerMonth: 50000,
    maxPurchasesPerMonth: 50000,
  },
];

const PRICING_SEED = [
  { pricingUniqueId: "151c61b3-608c-45ca-8595-3e099e493bc1", planCode: "trial", price: 0, durationDays: 14, daysToEnd: 14 },
  { pricingUniqueId: "0f572131-6182-4b98-ac84-ac1e15bb92f5", planCode: "starter", price: 500, durationDays: 30 },
  { pricingUniqueId: "8a3062c5-5c05-43b4-b2c3-29c9c178f4b5", planCode: "starter", price: 1350, durationDays: 90 },
  { pricingUniqueId: "fd740ee9-acfb-4022-9280-f3ec518c5e02", planCode: "starter", price: 4800, durationDays: 365 },
  { pricingUniqueId: "572d0e14-9723-4d8d-8fe5-b3ee9438b456", planCode: "pro", price: 1500, durationDays: 30 },
  { pricingUniqueId: "c56c51f4-8a86-46d7-bb96-a6bff5173c24", planCode: "pro", price: 4000, durationDays: 90 },
  { pricingUniqueId: "a312aa79-070b-40dd-8f0e-8f12cbe14ac7", planCode: "pro", price: 14000, durationDays: 365 },
];

const seedPlans = async () => {
  for (const plan of PLAN_SEED) {
    await pool.query(
      `INSERT IGNORE INTO subscriptionPlan
        (planUniqueId, planCode, planName, description, isFree, isActive,
         maxBusinesses, maxProducts, maxEmployees, maxSalesPerMonth, maxPurchasesPerMonth)
       VALUES (?,?,?,?,?,1,?,?,?,?,?)`,
      [
        plan.planUniqueId, plan.planCode, plan.planName, plan.description, plan.isFree,
        plan.maxBusinesses, plan.maxProducts, plan.maxEmployees,
        plan.maxSalesPerMonth, plan.maxPurchasesPerMonth,
      ]
    );
  }

  for (const pricing of PRICING_SEED) {
    const [plans] = await pool.query(
      `SELECT planId FROM subscriptionPlan WHERE planCode = ? LIMIT 1`,
      [pricing.planCode]
    );
    if (plans.length === 0) continue;
    await pool.query(
      `INSERT IGNORE INTO subscriptionPricing
        (pricingUniqueId, planId, price, currency, durationDays, effectiveFrom, effectiveTo, isActive)
       VALUES (?,?,?,?,?,CURDATE(),${pricing.daysToEnd ? "DATE_ADD(CURDATE(), INTERVAL ? DAY)" : "NULL"},1)`,
      pricing.daysToEnd
        ? [pricing.pricingUniqueId, plans[0].planId, pricing.price, "ETB", pricing.durationDays, pricing.daysToEnd]
        : [pricing.pricingUniqueId, plans[0].planId, pricing.price, "ETB", pricing.durationDays]
    );
  }
};

module.exports = { seedPlans, PLAN_SEED, PRICING_SEED };
