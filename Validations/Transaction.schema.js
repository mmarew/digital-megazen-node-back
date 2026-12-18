const { Joi, id, amount, date, booleanish, jsonStringOf } = require(
  "./shared.schema",
);

const registerSingleSalesTransaction = Joi.object({
  items: jsonStringOf({
    productsUnitCost: amount().allow(null),
    productsUnitPrice: amount().allow(null),
    mainProductId: id().allow(null),
  }).required(),
  businessId: id().required(),
  selectedDate: date().required(),
  ProductId: id().allow(null),
  purchaseQty: amount().required(),
  salesQty: amount().required(),
  brokenQty: amount().required(),
  salesType: Joi.string().trim().max(50),
  unitPrice: amount(),
  useNewPrice: booleanish(),
  useNewCost: booleanish(),
  newUnitCost: amount(),
  creditPaymentDate: date(),
  purchasePaymentType: Joi.string().trim().max(50),
  debtDueDate: date(),
  Description: Joi.string().trim().max(500),
});

const transactionFilters = {
  transactionType: Joi.string()
    .trim()
    .lowercase()
    .valid("sales", "sale", "sell", "purchase", "buy", "all", "both", "unknown")
    .default("all"),
  paymentType: Joi.string()
    .trim()
    .lowercase()
    .valid("cash", "credit", "debt", "all")
    .default("all"),
  limit: Joi.number().integer().min(1).max(100).default(10),
  page: Joi.number().integer().min(1).max(10000).default(1),
};

const getDailyTransaction = Joi.object({
  businessId: id().required(),
  searchTarget: Joi.string().trim().max(80).required(),
  currentDates: date(),
  fromDate: date(),
  toDate: date(),
  productName: Joi.string().trim().max(300),
  productId: id(),
  ...transactionFilters,
});

// GET counterpart used by the split Sales/Purchase tables. Same service as
// getDailyTransaction, but the direction/payment filters are explicit.
const getTransactions = Joi.object({
  businessId: id().required(),
  searchTarget: Joi.string().trim().max(80).default("recent"),
  currentDates: date(),
  fromDate: date(),
  toDate: date(),
  productName: Joi.string().trim().max(300),
  productId: id(),
  ...transactionFilters,
});

const deleteDailyTransaction = Joi.object({
  dailySalesId: id().required(),
  businessId: id().required(),
  registeredTimeDaily: date().required(),
  mainProductId: id().allow(null),
  ProductId: id().allow(null),
  userPassword: Joi.string().max(72).required(),
});

const getMultipleItemsTransaction = Joi.object({
  businessId: id().required(),
  fromDate: date().required(),
  toDate: date().required(),
});

const getBusinessTransactions = Joi.object({
  business: jsonStringOf({ BusinessID: id().required() }).required(),
});

const updateDailyTransactions = Joi.object({
  dailySalesId: id().required(),
  businessId: id().required(),
  registeredTimeDaily: date().required(),
  mainProductId: id().allow(null),
  ProductId: id().allow(null),
  itemDetailInfo: jsonStringOf({ unitCost: amount().allow(null) }).required(),
  purchaseQty: amount(),
  salesQty: amount(),
  creditsalesQty: amount(),
  brokenQty: amount(),
  unitPrice: amount(),
  unitCost: amount(),
  salesTypeValues: Joi.string().trim().max(50),
  creditPaymentDate: date(),
  purchasePaymentType: Joi.string().trim().max(50),
  debtDueDate: date(),
  Description: Joi.string().trim().max(500),
});

// Minimal shape for endpoints whose service functions are currently
// missing — still enforces what the auth middlewares require.
const businessScopedOnly = Joi.object({
  businessId: id().required(),
});

module.exports = {
  registerSingleSalesTransaction,
  getDailyTransaction,
  getTransactions,
  deleteDailyTransaction,
  getMultipleItemsTransaction,
  getBusinessTransactions,
  updateDailyTransactions,
  businessScopedOnly,
};
