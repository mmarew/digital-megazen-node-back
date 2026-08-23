// debt / getDebtData;
const express = require("express");
const { authMiddleware, authMiddleware2 } = require("../middleware/Auth");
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

require("dotenv").config();
router.get(
  "/debt/getDebtData",
  authMiddleware,
  validator(getDebtData, "query"),
  controllerData.getDebtData
);
router.put(
  "/debt/confirmDebtPayment",
  Upload.single("newAttachedFiles"),
  authMiddleware,
  validator(confirmDebtPayment),
  controllerData.confirmDebtPayment
);
router.delete(
  "/debt/deleteDebtData",
  authMiddleware,
  validator(deleteDebtData),
  controllerData.deleteDebtData
);

router.post(
  "/debt/deletePaidMoneyData",
  authMiddleware,
  authMiddleware2,
  validator(deletePaidMoneyData),
  controllerData.deletePaidMoneyData
);
module.exports = router;
