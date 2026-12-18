const express = require("express");
const {
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const controller = require("../Controllers/Balance.Controller");
const {
  listBalance,
  balanceScoped,
  stockSummary,
  createAdjustment,
  updateBalance,
} = require("../Validations/Balance.schema");

const router = express.Router();

// Static paths must come before /Balance/:id.
router.get(
  "/Balance/stock",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(stockSummary, "query"),
  controller.getStockSummary
);

router.get(
  "/Balance/check",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(balanceScoped, "query"),
  controller.checkStock
);

router.post(
  "/Balance/rebuild",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(balanceScoped),
  controller.rebuildStock
);

router.get(
  "/Balance",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(listBalance, "query"),
  controller.listBalance
);

router.get(
  "/Balance/:id",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(balanceScoped, "query"),
  controller.getBalance
);

// Manual stock adjustment (sourceType = 'adjustment').
router.post(
  "/Balance",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(createAdjustment),
  controller.createAdjustment
);

router.put(
  "/Balance/:id",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(updateBalance),
  controller.updateBalance
);

router.delete(
  "/Balance/:id",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(balanceScoped, "query"),
  controller.deleteBalance
);

module.exports = router;
