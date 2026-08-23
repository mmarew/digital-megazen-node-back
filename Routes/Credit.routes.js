const express = require("express");
const { authMiddleware, authMiddleware2 } = require("../middleware/Auth");
const controllerData = require("../Controllers/Credit.controller");
const router = express.Router();
require("dotenv").config();
const upload = require("../Utility/FiledataManager");
const { validator } = require("../middleware/Validator");
const {
  getCreditList,
  updatePartiallyPaidInfo,
  confirmPayments,
} = require("../Validations/Credit.schema.js");
router.get(
  "/Credit/getUsersCreditList",
  upload.single("collectedCreditFile"),
  authMiddleware,
  validator(getCreditList, "query"),
  controllerData.getCreditList
);

router.post(
  "/updatePartiallyPaidInfo",
  authMiddleware,
  authMiddleware2,
  validator(updatePartiallyPaidInfo),
  controllerData.updatePartiallyPaidInfo
);

router.put(
  "/confirmPayments",
  upload.single("collectedCreditFile"),
  authMiddleware,
  validator(confirmPayments),
  controllerData.confirmPayments
);

module.exports = router;
