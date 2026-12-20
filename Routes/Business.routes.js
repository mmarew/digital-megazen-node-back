const {
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdmin,
  authMiddlewareIsAdminForTarget,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const controllerData = require("../Controllers/Business.controllers");
const { requireCustomer } = require("../middleware/RoleAuth");
const { validator } = require("../middleware/Validator");
const {
  createBusiness,
  getBusiness,
  openBusiness,
  deleteBusiness,
  updateBusinessName,
  removeEmployeersBusiness,
} = require("../Validations/Business.schema");

let {
  createBusiness: createBusinessController,
  getBusiness: getBusinessController,
  openBusiness: openBusinessController,
  deleteBusiness: deleteBusinessController,
  updateBusinessName: updateBusinessNameController,
  removeEmployeersBusinessController,
} = controllerData;

const Router = require("express").Router();
Router.post(
  "/business/createbusiness",
  authMiddleware,
  requireCustomer,
  validator(createBusiness),
  createBusinessController
);
Router.get(
  "/business/getBusiness",
  authMiddleware,
  requireCustomer,
  validator(getBusiness, "query"),
  getBusinessController
);
Router.get(
  "/business/open",
  authMiddleware,
  requireCustomer,
  validator(openBusiness, "query"),
  openBusinessController
);
Router.post(
  "/business/deleteBusines",
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdmin,
  validator(deleteBusiness),
  deleteBusinessController
);
Router.put(
  "/business/updateBusinessName",
  authMiddleware,
  authMiddlewareIsAdminForTarget,
  validator(updateBusinessName),
  updateBusinessNameController
);
Router.post(
  "/removeEmployeersBusiness/",
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdminOrEmployee,
  validator(removeEmployeersBusiness),
  removeEmployeersBusinessController
);

module.exports = Router;
