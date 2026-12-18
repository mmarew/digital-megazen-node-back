const { Joi, id, amount, date } = require("./shared.schema");

const listPurchases = Joi.object({
  businessId: id().required(),
  purchaseId: id(),
  productId: id(),
  mainProductId: id(),
  fromDate: date(),
  toDate: date(),
  paymentType: Joi.string().trim().lowercase().valid("cash", "debt", "all").default("all"),
  search: Joi.string().trim().max(300),
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
});

const getPurchase = Joi.object({
  businessId: id().required(),
});

const purchaseFields = {
  businessId: id().required(),
  ProductId: id().required(),
  mainProductId: id().allow(null),
  registeredTimeDaily: date().required(),
  purchaseQty: amount(),
  brokenQty: amount(),
  unitCost: amount(),
  purchasePaymentType: Joi.string().trim().max(50),
  debtDueDate: date(),
  debtStatus: Joi.string().trim().valid("initial", "partially paid", "fully paid"),
  Description: Joi.string().trim().max(2000),
  itemDetailInfo: Joi.string().allow("", null),
  attachedFilesName: Joi.string().max(4000).allow("", null),
};

const createPurchase = Joi.object({ ...purchaseFields });

const updatePurchase = Joi.object({
  businessId: id().required(),
  ProductId: id(),
  mainProductId: id().allow(null),
  registeredTimeDaily: date(),
  purchaseQty: amount(),
  brokenQty: amount(),
  unitCost: amount(),
  purchasePaymentType: Joi.string().trim().max(50),
  debtDueDate: date(),
  debtStatus: Joi.string().trim().valid("initial", "partially paid", "fully paid"),
  Description: Joi.string().trim().max(2000),
  itemDetailInfo: Joi.string().allow("", null),
  attachedFilesName: Joi.string().max(4000).allow("", null),
});

const deletePurchase = Joi.object({
  businessId: id().required(),
});

module.exports = {
  listPurchases,
  getPurchase,
  createPurchase,
  updatePurchase,
  deletePurchase,
};
