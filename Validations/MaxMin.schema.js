const { Joi, id, date } = require("./shared.schema");

const getMaximumSales = Joi.object({
  businessId: id().required(),
  DateRange: Joi.object({
    fromDate: date().required(),
    toDate: date().required(),
  })
    .unknown(true)
    .required(),
});

const GetMinimumQty = Joi.object({
  businessId: id().required(),
});

module.exports = { getMaximumSales, GetMinimumQty };
