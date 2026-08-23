const express = require("express");
const {
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdmin,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const {
  searchExpByName: searchExpByNameController,
  getExpencesLists: getExpencesListsController,
  deleteExpenceItem: deleteExpenceItemController,
  getExpTransactions: getExpTransactionsController,
  AddExpencesItems: AddExpencesItemsController,
  registerExpenseTransaction: registerExpenseTransactionController,
  updateMyExpensesList: updateMyExpensesListController,
  updateExpencesItem: updateExpencesItemController,
  deleteExpenceTransaction: deleteExpenceTransactionController,
} = require("../Controllers/Expences.controller");
const Upload = require("../Utility/FiledataManager");
const router = express.Router();
const { validator } = require("../middleware/Validator");
const {
  searchExpByName,
  getExpencesLists,
  deleteExpenceItem,
  getExpTransactions,
  AddExpencesItems,
  registerExpenseTransaction,
  updateMyExpensesList,
  updateExpencesItem,
  deleteExpenceTransaction,
} = require("../Validations/Expences.schema.js");
router.post("/", () => {});
router.get("/", () => {});
router.post(
  "/Expences/deleteExpenceTransaction/",
  authMiddleware,
  authMiddlewareIsAdmin,
  authMiddleware2,
  validator(deleteExpenceTransaction),
  deleteExpenceTransactionController
);

router.post(
  "/Expences/AddExpencesItems/",
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(AddExpencesItems),
  AddExpencesItemsController
);
router.post(
  "/Expences/updateMyexpencesList",
  Upload.single("newlyAttachedFile"),
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(updateMyExpensesList),
  updateMyExpensesListController
);
router.post(
  "/Expences/deleteExpencesItem",
  authMiddleware,
  authMiddlewareIsAdmin,
  authMiddleware2,
  validator(deleteExpenceItem),
  deleteExpenceItemController
);
router.post(
  `/Expences/registerExpenceTransaction/`,
  Upload.single("attachedFiles"),
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(registerExpenseTransaction),
  registerExpenseTransactionController
);
router.get(
  "/Expences/getExpTransactions",
  authMiddleware,
  validator(getExpTransactions, "query"),
  getExpTransactionsController
);
router.post(
  "/deleteExpenceItem",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  authMiddleware2,
  validator(deleteExpenceItem),
  deleteExpenceItemController
);
router.get(
  "/getExpencesLists/",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getExpencesLists, "query"),
  getExpencesListsController
);

router.post(
  "/searchExpByName",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(searchExpByName),
  searchExpByNameController
);
router.post(
  "/updateExpencesItem/",
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(updateExpencesItem),
  updateExpencesItemController
);

module.exports = router;
