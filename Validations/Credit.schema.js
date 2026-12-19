const { Joi, id, amount, date, jsonStringOf } = require("./shared.schema");

const getCreditList = Joi.object({
  businessId: id().required(),
  fromDate: Joi.alternatives()
    .try(Joi.string().valid("notInDateRange"), date())
    .required(),
  toDate: Joi.alternatives()
    .try(Joi.string().valid("notInDateRange"), date())
    .required(),
  creditSearchTarget: Joi.string().trim().max(60),
  searchTarget: Joi.string().trim().max(80),
  ProductId: id(),
});

const updatePartiallyPaidInfo = Joi.object({
  businessId: id().required(),
  DeletableInfo: Joi.array()
    .items(
      Joi.object({
        collectionId: id().required(),
        collectionAttachedFiles: Joi.string().max(1000),
      }).unknown(true),
    )
    .min(1)
    .required(),
  userPassword: Joi.string().max(72).required(),
});

const confirmPayments = Joi.object({
  textData: jsonStringOf({
    businessId: id().required(),
    creditPaymentDate: date().required(),
    collectedAmount: amount().required(),
    data: Joi.object({
      dailySalesId: id().required(),
      ProductId: id().required(),
      creditsalesQty: amount().required(),
      unitPrice: amount().required(),
    })
      .unknown(true)
      .required(),
  }).required(),
});

module.exports = { getCreditList, updatePartiallyPaidInfo, confirmPayments };
