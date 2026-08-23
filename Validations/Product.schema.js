const { Joi, id, amount, date, jsonStringOf } = require("./shared.schema");

const addProducts = Joi.object({
  businessId: id().required(),
  productName: Joi.string().trim().min(1).max(300).required(),
  productRegistrationDate: date().required(),
  productUnitCost: amount().required(),
  productUnitPrice: amount().required(),
  minimumQty: amount().required(),
});

const deleteProducts = Joi.object({
  businessId: id().required(),
  ProductId: id().required(),
  mainProductId: id().allow(null),
  userPassword: Joi.string().max(72).required(),
});

const searchProducts = Joi.object({
  businessId: id().required(),
});

const updateProducts = Joi.object({
  businessId: id().required(),
  id: id().required(),
  productName: Joi.string().trim().min(1).max(300).required(),
  productPrice: amount().required(),
  productCost: amount().required(),
  minimumQty: amount().required(),
});

const getRegistrableProducts = Joi.object({
  businessId: id().required(),
  searchInput: Joi.string().trim().max(300).allow(""),
  Target: Joi.string().trim().max(60),
});

const getRegisteredProducts = Joi.object({
  businessId: id().required(), // consumed by authMiddlewareIsAdminOrEmployee
  BusinessId: id().required(), // consumed by the service (capital B)
});

const registerEmployeersProducts = Joi.object({
  tranactionProducts: Joi.object().required(),
  EmployeersProduct: Joi.array().items(Joi.object()).min(1).required(),
});

module.exports = {
  addProducts,
  deleteProducts,
  searchProducts,
  updateProducts,
  getRegistrableProducts,
  getRegisteredProducts,
  registerEmployeersProducts,
};
