const express = require("express");
const {
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const Upload = require("../Utility/FiledataManager");
const { enforcePlanLimit } = require("../middleware/PlanLimits");
const controller = require("../Controllers/Sales.Controller");
const {
  listSales,
  getSale,
  createSale,
  updateSale,
  deleteSale,
} = require("../Validations/Sales.schema");

const router = express.Router();

router.get(
  "/Sales",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(listSales, "query"),
  controller.listSales
);

router.get(
  "/Sales/:id",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getSale, "query"),
  controller.getSale
);

router.post(
  "/Sales",
  authMiddleware,
  Upload.single("selectedFile"),
  authMiddlewareIsAdminOrEmployee,
  enforcePlanLimit("sales"),
  validator(createSale),
  controller.createSale
);

router.put(
  "/Sales/:id",
  authMiddleware,
  Upload.single("newlyAttachedFile"),
  authMiddlewareIsAdminOrEmployee,
  validator(updateSale),
  controller.updateSale
);

router.delete(
  "/Sales/:id",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(deleteSale, "query"),
  controller.deleteSale
);

module.exports = router;
