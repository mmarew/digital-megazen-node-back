const { Joi, id, date } = require("./shared.schema");

const listLedger = Joi.object({
  businessId: id().required(),
  transactionType: Joi.string()
    .trim()
    .lowercase()
    .valid("all", "sales", "sale", "purchase", "purchases")
    .default("all"),
  paymentType: Joi.string()
    .trim()
    .lowercase()
    .valid("all", "cash", "credit", "debt")
    .default("all"),
  productId: id(),
  mainProductId: id(),
  fromDate: date(),
  toDate: date(),
  search: Joi.string().trim().max(300),
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
});

const ledgerScoped = Joi.object({
  businessId: id().required(),
});

module.exports = { listLedger, ledgerScoped };
