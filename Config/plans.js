// Subscription plans and limits. Billing is not connected yet; new businesses
// start on the trial plan. Change these numbers when paid plans go live.
const PLANS = {
  trial: {
    name: "Trial",
    trialDays: 14,
    maxBusinesses: 1,
    maxProducts: 50,
    maxEmployees: 2,
    maxSalesPerMonth: 200,
    maxPurchasesPerMonth: 200,
  },
  starter: {
    name: "Starter",
    maxBusinesses: 1,
    maxProducts: 500,
    maxEmployees: 5,
    maxSalesPerMonth: 2000,
    maxPurchasesPerMonth: 2000,
  },
  pro: {
    name: "Pro",
    maxBusinesses: 5,
    maxProducts: 10000,
    maxEmployees: 25,
    maxSalesPerMonth: 50000,
    maxPurchasesPerMonth: 50000,
  },
};

const DEFAULT_PLAN = "trial";

const getPlan = (planName) => PLANS[planName] || PLANS[DEFAULT_PLAN];

const getPlanLimits = (planName) => {
  const plan = getPlan(planName);
  return {
    name: plan.name,
    maxBusinesses: plan.maxBusinesses,
    maxProducts: plan.maxProducts,
    maxEmployees: plan.maxEmployees,
    maxSalesPerMonth: plan.maxSalesPerMonth,
    maxPurchasesPerMonth: plan.maxPurchasesPerMonth,
  };
};

const trialExpiryDate = () => {
  const date = new Date();
  date.setDate(date.getDate() + PLANS.trial.trialDays);
  return date;
};

module.exports = { PLANS, DEFAULT_PLAN, getPlan, getPlanLimits, trialExpiryDate };
