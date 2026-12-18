const { Joi, id, amount, date } = require("./shared.schema");

const listSales = Joi.object({
  businessId: id().required(),
  saleId: id(),
  productId: id(),
  mainProductId: id(),
  fromDate: date(),
  toDate: date(),
  paymentType: Joi.string().trim().lowercase().valid("cash", "credit", "all").default("all"),
  search: Joi.string().trim().max(300),
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
});

const getSale = Joi.object({
  businessId: id().required(),
});

const saleFields = {
  businessId: id().required(),
  ProductId: id().required(),
  mainProductId: id().allow(null),
  registeredTimeDaily: date().required(),
  cashQty: amount(),
  creditQty: amount(),
  brokenQty: amount(),
  unitPrice: amount(),
  salesTypeValues: Joi.string().trim().max(50),
  creditPaymentDate: date(),
  Description: Joi.string().trim().max(2000),
  itemDetailInfo: Joi.string().allow("", null),
  attachedFilesName: Joi.string().max(4000).allow("", null),
};

const createSale = Joi.object({
  ...saleFields,
  allowNegativeStock: Joi.alternatives()
    .try(Joi.boolean(), Joi.string().trim().lowercase().valid("true", "false"))
    .default(false),
});

const updateSale = Joi.object({
  businessId: id().required(),
  ProductId: id(),
  mainProductId: id().allow(null),
  registeredTimeDaily: date(),
  cashQty: amount(),
  creditQty: amount(),
  brokenQty: amount(),
  unitPrice: amount(),
  salesTypeValues: Joi.string().trim().max(50),
  creditPaymentDate: date(),
  Description: Joi.string().trim().max(2000),
  itemDetailInfo: Joi.string().allow("", null),
  attachedFilesName: Joi.string().max(4000).allow("", null),
});

const deleteSale = Joi.object({
  businessId: id().required(),
});

module.exports = { listSales, getSale, createSale, updateSale, deleteSale };
