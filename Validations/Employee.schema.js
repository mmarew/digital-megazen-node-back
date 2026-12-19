const { Joi, id } = require("./shared.schema");

const getBusinessEmployee = Joi.object({
  businessId: id().required(),
});

const searchEmployee = Joi.object({
  employeeNameToBeSearched: Joi.string().trim().min(1).max(200).required(),
  businessId: id().required(),
});

const addEmployee = Joi.object({
  userId: id().required(),
  businessId: id().required(),
});

const removeEmployees = Joi.object({
  employeeId: id().required(),
  businessId: id().required(),
  userPassword: Joi.string().max(72).required(),
});

const addEmployeesRoles = Joi.object({
  employeeId: id().required(),
  businessId: id().required(),
  roles: Joi.alternatives()
    .try(Joi.array().max(50), Joi.string().max(300))
    .required()
    .messages({
      "alternatives.match": "roles must be an array",
    }),
});

module.exports = {
  getBusinessEmployee,
  searchEmployee,
  addEmployee,
  removeEmployees,
  addEmployeesRoles,
};
