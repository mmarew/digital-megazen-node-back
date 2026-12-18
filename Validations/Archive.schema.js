const { Joi, id } = require("./shared.schema");

const listArchives = Joi.object({
  businessId: id().required(),
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
});

const restoreArchive = Joi.object({
  businessId: id().required(),
});

module.exports = { listArchives, restoreArchive };
