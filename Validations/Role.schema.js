const { Joi, uuid } = require("./shared.schema");

const uuidParams = (keys) =>
  Joi.object(Object.fromEntries(keys.map((key) => [key, uuid().required()])));

const grantUserRole = Joi.object({
  userUniqueId: uuid().required(),
  roleUniqueId: uuid().required(),
});

const listUserRoles = Joi.object({
  userUniqueId: uuid(),
  roleUniqueId: uuid(),
  status: Joi.string().valid("active", "inactive", "suspend"),
  search: Joi.string().trim().max(100).custom((value, helpers) => {
    if (/[*%_]/.test(value)) {
      return helpers.message("search must not contain wildcard characters");
    }
    return value;
  }),
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

const changeUserRoleStatus = Joi.object({
  status: Joi.string().valid("active", "inactive", "suspend").required(),
  reason: Joi.string().trim().max(500).allow("", null).default(null),
}).custom((value, helpers) => {
  if (value.status === "suspend" && !value.reason) {
    return helpers.message("reason is required when status is suspend");
  }
  return value;
});

const userRoleParam = uuidParams(["userRoleUniqueId"]);

const listQuery = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

module.exports = {
  grantUserRole,
  listUserRoles,
  changeUserRoleStatus,
  userRoleParam,
  listQuery,
};
