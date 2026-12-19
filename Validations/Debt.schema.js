const { Joi, id, amount, date, jsonStringOf } = require("./shared.schema");

const getDebtData = Joi.object({
  businessId: id().required(),
  searchTarget: Joi.string().trim().max(60),
});

const confirmDebtPayment = Joi.object({
  depositData: jsonStringOf({
    paidAmount: amount().required(),
    paidDate: date().required(),
    Descriptions: Joi.string().trim().max(500),
    businessId: id().required(),
    paymentType: Joi.string().trim().max(50),
    dailySalesId: id().required(),
  }).required(),
});

const deleteDebtData = Joi.object({
  businessId: id().required(),
  userPassword: Joi.string().max(72).required(),
  deletableItem: Joi.object({
    dailySalesId: id().required(),
  })
    .unknown(true)
    .required(),
});

const deletePaidMoneyData = Joi.object({
  businessId: id().required(),
  paymentId: id().required(),
  dailySalesId: id().required(),
  attachedDebtPaymbentFilesName: Joi.string().max(1000),
  userPassword: Joi.string().max(72).required(),
});

module.exports = {
  getDebtData,
  confirmDebtPayment,
  deleteDebtData,
  deletePaidMoneyData,
};
