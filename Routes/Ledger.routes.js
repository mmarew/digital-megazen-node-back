const express = require("express");
const {
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const controller = require("../Controllers/Ledger.Controller");
const { listLedger, ledgerScoped } = require("../Validations/Ledger.schema");

const router = express.Router();

// Read-only audit view: sales and purchase rows together, built from the two
// new source tables and productBalance. Used by the "All" tab and admin
// transaction inspection.
router.get(
  "/Ledger",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(listLedger, "query"),
  controller.listLedger
);

router.get(
  "/Ledger/:id",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(ledgerScoped, "query"),
  controller.getLedgerRecord
);

module.exports = router;
