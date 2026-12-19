const {
  getBusinessEmployeeController,
  searchEmployeeController,
  addEmployeeController,
  removeEmployeesController,
  addEmployeesRoles,
} = require("../Controllers/Employee.Controller");
const {
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdmin,
} = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const { enforcePlanLimit } = require("../middleware/PlanLimits");
const {
  getBusinessEmployee,
  searchEmployee,
  addEmployee,
  removeEmployees,
  addEmployeesRoles: addEmployeesRolesSchema,
} = require("../Validations/Employee.schema");

let Router = require("express").Router();
Router.post(
  "/getBusinessEmployee",
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(getBusinessEmployee),
  getBusinessEmployeeController
);
Router.post(
  "/searchEmployee/",
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(searchEmployee),
  searchEmployeeController
);
Router.post(
  "/addEmployee/",
  authMiddleware,
  authMiddlewareIsAdmin,
  enforcePlanLimit("employees"),
  validator(addEmployee),
  addEmployeeController
);
Router.post(
  "/removeEmployees/",
  authMiddleware,
  authMiddlewareIsAdmin,
  authMiddleware2,
  validator(removeEmployees),
  removeEmployeesController
);
Router.post(
  "/Employees/addEmployeesRoles/",
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(addEmployeesRolesSchema),
  addEmployeesRoles
);

module.exports = Router;
