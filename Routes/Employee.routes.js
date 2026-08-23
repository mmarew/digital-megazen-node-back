const {
  getBusinessEmployeeController,
  searchEmployeeController,
  addEmployeeController,
  removeEmployeesController,
  addEmployeesRoles,
} = require("../Controllers/Employee.Controller");
const { authMiddleware, authMiddleware2 } = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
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
  validator(getBusinessEmployee),
  getBusinessEmployeeController
);
Router.post(
  "/searchEmployee/",
  authMiddleware,
  validator(searchEmployee),
  searchEmployeeController
);
Router.post(
  "/addEmployee/",
  authMiddleware,
  validator(addEmployee),
  addEmployeeController
);
Router.post(
  "/removeEmployees/",
  authMiddleware,
  authMiddleware2,
  validator(removeEmployees),
  removeEmployeesController
);
Router.post(
  "/Employees/addEmployeesRoles/",
  authMiddleware,
  validator(addEmployeesRolesSchema),
  addEmployeesRoles
);
// addEmployee, removeEmployees; addEmployeeController,
//   removeEmployeesController,
module.exports = Router;
