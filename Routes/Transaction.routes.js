const express = require("express");
const Upload = require("../Utility/FiledataManager");
let path = "/";
const {
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdminOrEmployee,
  authMiddlewareIsAdmin,
} = require("../middleware/Auth");
const {
  registerSingleSalesTransaction: registerSingleSalesTransactionController,
  getDailyTransaction: getDailyTransactionController,
  deleteDailyTransactionController,
  getSingleItemsTransactionController,
  getMultipleItemsTransactionController,
  getBusinessTransactionsController,
  deleteSales_purchaseController,
  registerTransactionController,
  ViewTransactionsController,
  updateTransactionsController,
  updateDailyTransactionsController,
} = require("../Controllers/Transaction.Controller");
const router = express.Router();
const { validator } = require("../middleware/Validator");
const {
  registerSingleSalesTransaction,
  getDailyTransaction,
  deleteDailyTransaction,
  getMultipleItemsTransaction,
  getBusinessTransactions,
  updateDailyTransactions,
} = require("../Validations/Transaction.schema.js");

router.put(
  "/Transaction/updateDailyTransactions",
  Upload.single("newlyAttachedFile"),
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(updateDailyTransactions),
  updateDailyTransactionsController
);

// Transaction;

router.post(
  "/Transaction/registerSinglesalesTransaction/",
  Upload.single("selectedFile"),
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(registerSingleSalesTransaction),
  registerSingleSalesTransactionController
);
router.post(
  "/Transaction/getDailyTransaction",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getDailyTransaction),
  getDailyTransactionController
);
router.post(
  "/Transaction/deleteDailyTransaction",
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdmin,
  validator(deleteDailyTransaction),
  deleteDailyTransactionController
);
router.get(
  "/getSingleItemsTransaction",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  getSingleItemsTransactionController
);

router.get(
  "/getMultipleItemsTransaction",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getMultipleItemsTransaction, "query"),
  getMultipleItemsTransactionController
);
router.get(
  "/getBusinessTransactions",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getBusinessTransactions, "query"),
  getBusinessTransactionsController
);
router.post(
  path + "deleteSales_purchase/",
  authMiddleware,
  authMiddlewareIsAdmin,
  authMiddleware2,
  deleteSales_purchaseController
);
router.post(
  path + "registerTransaction/",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  registerTransactionController
);

router.post(
  path + "ViewTransactions/",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  ViewTransactionsController
);
router.post(
  path + "updateTransactions/",
  authMiddleware,
  authMiddlewareIsAdmin,
  updateTransactionsController
);
module.exports = router;
