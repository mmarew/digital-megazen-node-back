const express = require("express");
const {
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdmin,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const controllerData = require("../Controllers/Credit.controller");
const router = express.Router();
const upload = require("../Utility/FiledataManager");
const { validator } = require("../middleware/Validator");
const {
  getCreditList,
  updatePartiallyPaidInfo,
  confirmPayments,
} = require("../Validations/Credit.schema.js");

router.get(
  "/Credit/getUsersCreditList",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getCreditList, "query"),
  controllerData.getCreditList
);

router.post(
  "/updatePartiallyPaidInfo",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  authMiddleware2,
  validator(updatePartiallyPaidInfo),
  controllerData.updatePartiallyPaidInfo
);

router.put(
  "/confirmPayments",
  authMiddleware,
  upload.single("collectedCreditFile"),
  authMiddlewareIsAdminOrEmployee,
  validator(confirmPayments),
  controllerData.confirmPayments
);

module.exports = router;
