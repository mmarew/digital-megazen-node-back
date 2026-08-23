const { authMiddleware, authMiddleware2 } = require("../middleware/Auth");
const controllerData = require("../Controllers/Business.controllers");
const { validator } = require("../middleware/Validator");
const {
  createBusiness,
  getBusiness,
  deleteBusiness,
  updateBusinessName,
  removeEmployeersBusiness,
} = require("../Validations/Business.schema");

let {
  createBusiness: createBusinessController,
  getBusiness: getBusinessController,
  deleteBusiness: deleteBusinessController,
  updateBusinessName: updateBusinessNameController,
  removeEmployeersBusinessController,
} = controllerData;

const Router = require("express").Router();
Router.post(
  "/business/createbusiness",
  authMiddleware,
  validator(createBusiness),
  createBusinessController
);
Router.post(
  "/business/getBusiness",
  authMiddleware,
  validator(getBusiness),
  getBusinessController
);
Router.post(
  "/business/deleteBusines",
  authMiddleware,
  authMiddleware2,
  validator(deleteBusiness),
  deleteBusinessController
);
Router.post(
  "/business/updateBusinessName",
  authMiddleware,
  validator(updateBusinessName),
  updateBusinessNameController
);
Router.post(
  "/removeEmployeersBusiness/",
  authMiddleware,
  authMiddleware2,
  validator(removeEmployeersBusiness),
  removeEmployeersBusinessController
);

module.exports = Router;
