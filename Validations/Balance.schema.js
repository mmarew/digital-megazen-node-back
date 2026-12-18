const { Joi, id, date } = require("./shared.schema");

const signedNumber = () =>
  Joi.alternatives()
    .empty(["", null, "null", "undefined"])
    .try(Joi.number(), Joi.string().trim().regex(/^-?\d+(\.\d+)?$/))
    .messages({ "alternatives.match": "{{#label}} must be a valid number" });

const listBalance = Joi.object({
  businessId: id().required(),
  productId: id(),
  mainProductId: id(),
  fromDate: date(),
  toDate: date(),
  sourceType: Joi.string()
    .trim()
    .lowercase()
    .valid("all", "sale", "purchase", "broken", "adjustment")
    .default("all"),
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
});

const balanceScoped = Joi.object({
  businessId: id().required(),
});

const stockSummary = Joi.object({
  businessId: id().required(),
  productId: id(),
  mainProductId: id(),
});

const createAdjustment = Joi.object({
  businessId: id().required(),
  ProductId: id().required(),
  mainProductId: id().allow(null),
  movementDate: date(),
  qtyChange: signedNumber().required(),
  note: Joi.string().trim().max(500),
});

const updateBalance = Joi.object({
  businessId: id().required(),
  qtyChange: signedNumber(),
  movementDate: date(),
  note: Joi.string().trim().max(500),
});

module.exports = {
  listBalance,
  balanceScoped,
  stockSummary,
  createAdjustment,
  updateBalance,
};
