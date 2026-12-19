const { Joi, uuid, amount, date, booleanish } = require("./shared.schema");

const depositStatus = Joi.string().valid(
  "requested", "PENDING", "approved", "COMPLETED", "rejected", "FAILED"
);

const createManualDeposit = Joi.object({
  amount: amount().required().custom((value, helpers) => {
    if (Number(value) <= 0) return helpers.message("amount must be greater than zero");
    return value;
  }),
  reference: Joi.string().trim().min(1).max(100).required(),
  payerPhone: Joi.string().trim().max(30).allow("", null),
});

const initiateDeposit = Joi.object({
  amount: amount().required().custom((value, helpers) => {
    if (Number(value) < 5) return helpers.message("Minimum online deposit is 5 ETB");
    return value;
  }),
  payerPhone: Joi.string().trim().max(30).allow("", null),
});

const listMyDeposits = Joi.object({
  status: depositStatus,
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

const listAdminDeposits = Joi.object({
  status: depositStatus,
  method: Joi.string().valid("manual", "gateway"),
  customerUniqueId: uuid(),
  fromDate: date(),
  toDate: date(),
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

const depositParam = Joi.object({ depositUniqueId: uuid().required() });

const rejectDeposit = Joi.object({
  reason: Joi.string().trim().min(1).max(2000).required(),
});

const walletQuery = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

const adjustBalance = Joi.object({
  customerUniqueId: uuid().required(),
  amount: Joi.number().required().custom((value, helpers) => {
    if (!Number.isFinite(value) || value === 0) {
      return helpers.message("amount must be a non-zero number");
    }
    return value;
  }),
  reason: Joi.string().trim().min(1).max(500).required(),
});

const buySubscription = Joi.object({
  pricingUniqueId: uuid().required(),
});

const planBaseFields = {
  planName: Joi.string().trim().min(1).max(100),
  description: Joi.string().trim().max(1000).allow("", null),
  isFree: booleanish(),
  isActive: booleanish(),
  maxBusinesses: Joi.number().integer().min(0).max(1000000),
  maxProducts: Joi.number().integer().min(0).max(100000000),
  maxEmployees: Joi.number().integer().min(0).max(1000000),
  maxSalesPerMonth: Joi.number().integer().min(0).max(100000000),
  maxPurchasesPerMonth: Joi.number().integer().min(0).max(100000000),
};

const createPlan = Joi.object({
  planCode: Joi.string().trim().lowercase().pattern(/^[a-z0-9_]{2,30}$/).required(),
  planName: planBaseFields.planName.required(),
  description: planBaseFields.description,
  isFree: planBaseFields.isFree.default(false),
  isActive: planBaseFields.isActive.default(true),
  maxBusinesses: planBaseFields.maxBusinesses.required(),
  maxProducts: planBaseFields.maxProducts.required(),
  maxEmployees: planBaseFields.maxEmployees.required(),
  maxSalesPerMonth: planBaseFields.maxSalesPerMonth.required(),
  maxPurchasesPerMonth: planBaseFields.maxPurchasesPerMonth.required(),
});

const updatePlan = Joi.object({
  planUniqueId: uuid().required(),
  ...planBaseFields,
});

const listPricingQuery = Joi.object({
  planUniqueId: uuid(),
});

const createPricing = Joi.object({
  planUniqueId: uuid().required(),
  price: amount().required(),
  durationDays: Joi.number().integer().min(1).max(3650).required(),
  effectiveFrom: date().required(),
  effectiveTo: date().allow(null),
  isActive: booleanish().default(true),
});

const updatePricing = Joi.object({
  pricingUniqueId: uuid().required(),
  effectiveTo: date().allow(null),
  isActive: booleanish(),
});

const cancelSubscription = Joi.object({
  reason: Joi.string().trim().min(1).max(1000).required(),
});

const subscriptionParam = Joi.object({ subscriptionUniqueId: uuid().required() });

module.exports = {
  createManualDeposit,
  initiateDeposit,
  listMyDeposits,
  listAdminDeposits,
  depositParam,
  rejectDeposit,
  walletQuery,
  adjustBalance,
  buySubscription,
  createPlan,
  updatePlan,
  listPricingQuery,
  createPricing,
  updatePricing,
  cancelSubscription,
  subscriptionParam,
};
