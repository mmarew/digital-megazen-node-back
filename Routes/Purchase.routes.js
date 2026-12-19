const express = require("express");
const {
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const Upload = require("../Utility/FiledataManager");
const { enforcePlanLimit } = require("../middleware/PlanLimits");
const controller = require("../Controllers/Purchase.Controller");
const {
  listPurchases,
  getPurchase,
  createPurchase,
  updatePurchase,
  deletePurchase,
} = require("../Validations/Purchase.schema");

const router = express.Router();

router.get(
  "/Purchase",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(listPurchases, "query"),
  controller.listPurchases
);

router.get(
  "/Purchase/:id",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getPurchase, "query"),
  controller.getPurchase
);

router.post(
  "/Purchase",
  authMiddleware,
  Upload.single("selectedFile"),
  authMiddlewareIsAdminOrEmployee,
  enforcePlanLimit("purchases"),
  validator(createPurchase),
  controller.createPurchase
);

router.put(
  "/Purchase/:id",
  authMiddleware,
  Upload.single("newlyAttachedFile"),
  authMiddlewareIsAdminOrEmployee,
  validator(updatePurchase),
  controller.updatePurchase
);

router.delete(
  "/Purchase/:id",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(deletePurchase, "query"),
  controller.deletePurchase
);

module.exports = router;
