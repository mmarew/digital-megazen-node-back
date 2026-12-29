const express = require("express");
const {
  authMiddleware,
  authMiddlewareIsAdmin,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const { enforcePlanLimit } = require("../middleware/PlanLimits");
const controller = require("../Controllers/Eirms.controller");
const schema = require("../Validations/Eirms.schema");

const router = express.Router();

router.get(
  "/eirms/config",
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(schema.businessIdQuery, "query"),
  controller.getConfig
);

router.put(
  "/eirms/config",
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(schema.upsertConfig),
  controller.upsertConfig
);

router.post(
  "/eirms/config/test",
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(schema.businessIdBody),
  controller.testConfigConnection
);

router.post(
  "/eirms/checkout",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  enforcePlanLimit("sales"),
  validator(schema.checkout),
  controller.checkout
);

router.get(
  "/eirms/invoices",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(schema.listInvoices, "query"),
  controller.listInvoices
);

router.get(
  "/eirms/invoices/:invoiceId",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(schema.businessIdQuery, "query"),
  controller.getInvoiceById
);

router.post(
  "/eirms/invoices/:invoiceId/retry",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(schema.businessIdBody),
  controller.retryInvoice
);

router.post(
  "/eirms/invoices/:invoiceId/verify",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(schema.verifyInvoice),
  controller.verifyInvoice
);

router.post(
  "/eirms/invoices/:invoiceId/cancel",
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(schema.cancelInvoice),
  controller.cancelInvoice
);

router.post(
  "/eirms/invoices/:invoiceId/receipts",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(schema.issueReceipt),
  controller.issueSalesReceipt
);

router.post(
  "/eirms/callback",
  validator(schema.bulkCallback),
  controller.handleBulkCallback
);

module.exports = router;
