const express = require("express");
const router = express.Router();
const {
  authMiddleware,
  authMiddleware2,
  authMiddlewareIsAdmin,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth.js");
const {
  deleteProductsController,
  searchProductsController,
  addProductsController,
  updateProductsController,
  getRegistrableProducts: getRegistrableProductsController,
  getRegisteredProductsController,
} = require("../Controllers/Products.Controller.js");
const { validator } = require("../middleware/Validator");
const { enforcePlanLimit } = require("../middleware/PlanLimits");
const {
  addProducts,
  deleteProducts,
  searchProducts,
  updateProducts,
  getRegistrableProducts,
  getRegisteredProducts,
} = require("../Validations/Product.schema.js");

router.post(
  "/products/addProducts",
  authMiddleware,
  authMiddlewareIsAdmin,
  enforcePlanLimit("products"),
  validator(addProducts),
  addProductsController
);
router.post(
  "/products/deleteProducts/",
  authMiddleware,
  authMiddlewareIsAdmin,
  authMiddleware2,
  validator(deleteProducts),
  deleteProductsController
);
router.get(
  "/products/searchProducts/",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(searchProducts, "query"),
  searchProductsController
);
router.post(
  "/products/updateProducts",
  authMiddleware,
  authMiddlewareIsAdmin,
  validator(updateProducts),
  updateProductsController
);
router.post(
  "/products/getRegistrableProducts",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getRegistrableProducts),
  getRegistrableProductsController
);
router.post(
  "/products/getRegisteredProducts/",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(getRegisteredProducts),
  getRegisteredProductsController
);

module.exports = router;
