const express = require("express");
const {
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const controllerData = require("../Controllers/Debet.Controller");
const router = express.Router();
const Upload = require("../Utility/FiledataManager");
const { validator } = require("../middleware/Validator");
const {
  getDebtData,
  confirmDebtPayment,
  deleteDebtData,
  deletePaidMoneyData,
} = require("../Validations/Debt.schema");

router.get(
  "/debt/getDebtData",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getDebtData, "query"),
  controllerData.getDebtData
);
router.put(
  "/debt/confirmDebtPayment",
  authMiddleware,
  Upload.single("newAttachedFiles"),
  authMiddlewareIsAdminOrEmployee,
  validator(confirmDebtPayment),
  controllerData.confirmDebtPayment
);
router.delete(
  "/debt/deleteDebtData",
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdminOrEmployee,
  validator(deleteDebtData),
  controllerData.deleteDebtData
);

router.post(
  "/debt/deletePaidMoneyData",
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdminOrEmployee,
  validator(deletePaidMoneyData),
  controllerData.deletePaidMoneyData
);
module.exports = router;
