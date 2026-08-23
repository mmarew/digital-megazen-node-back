const { Joi, id } = require("./shared.schema");

const createBusiness = Joi.object({
  businessName: Joi.string().trim().min(1).max(200).required(),
  createdDate: Joi.string().trim().max(30),
});

const getBusiness = Joi.object({});

const deleteBusiness = Joi.object({
  businessId: id().required(),
  userPassword: Joi.string().max(72).required(),
});

const updateBusinessName = Joi.object({
  businessname: Joi.string().trim().min(1).max(200).required(),
  targetBusinessId: id().required(),
});

const removeEmployeersBusiness = Joi.object({
  businessId: id().required(),
  userPassword: Joi.string().max(72).required(),
});

module.exports = {
  createBusiness,
  getBusiness,
  deleteBusiness,
  updateBusinessName,
  removeEmployeersBusiness,
};
