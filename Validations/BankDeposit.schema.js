const { Joi, id, amount, date, jsonStringOf } = require("./shared.schema");

const registerDeposit = Joi.object({
  textData: jsonStringOf({
    depositedDate: date().required(),
    businessId: id().required(),
    accountNumber: Joi.string().trim().min(1).max(50).required(),
    depositedAmount: amount().required(),
    clientSideUniqueId: Joi.string().trim().min(1).max(100).required(),
    depositsDescriptions: Joi.string().trim().min(1).max(500).required(),
  }).required(),
});

const getDeposit = Joi.object({
  businessId: id().required(),
  searchTarget: Joi.string().trim().max(60),
  fromDate: date(),
  toDate: date(),
});

const updateDeposit = Joi.object({
  depositData: jsonStringOf({
    businessId: id().required(),
    bankDepositsId: id().required(),
    depositedAmount: amount().required(),
    accountNumber: Joi.string().trim().min(1).max(50).required(),
    depositsDescriptions: Joi.string().trim().min(1).max(500).required(),
    depositedDate: date().required(),
  }).required(),
});

const deleteDeposit = Joi.object({
  businessId: id().required(),
  bankDepositsId: id().required(),
  userPassword: Joi.string().max(72).required(),
});

module.exports = { registerDeposit, getDeposit, updateDeposit, deleteDeposit };
