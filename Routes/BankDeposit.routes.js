const Router = require("express").Router();
const Upload = require("../Utility/FiledataManager");
const controller = require("../Controllers/Bankdeposit.Controller");
const {
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const {
  registerDeposit,
  getDeposit,
  updateDeposit,
  deleteDeposit,
} = require("../Validations/BankDeposit.schema");

Router.post(
  "/bankDeposit/registerDeposit",
  authMiddleware,
  Upload.single("selectedFile"),
  authMiddlewareIsAdminOrEmployee,
  validator(registerDeposit),
  controller.registerDeposit
);
Router.get(
  "/bankDeposit/getDeposit",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getDeposit, "query"),
  controller.getDeposit
);
Router.put(
  "/bankDeposit/updateDeposit",
  authMiddleware,
  Upload.single("newAttachedFiles"),
  authMiddlewareIsAdminOrEmployee,
  validator(updateDeposit),
  controller.updateDeposit
);
Router.delete(
  "/bankDeposit/deleteDeposit/",
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdminOrEmployee,
  validator(deleteDeposit),
  controller.deleteDeposit
);
module.exports = Router;
