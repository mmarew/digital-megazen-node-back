const express = require("express");
const rateLimit = require("express-rate-limit");
const Config = require("../Config/app.config");
const Upload = require("../Utility/FiledataManager");
const { authMiddleware } = require("../middleware/Auth");
const { requireCustomer, requireAdmin, requireSuperAdmin } = require("../middleware/RoleAuth");
const { validator } = require("../middleware/Validator");
const depositController = require("../Controllers/CustomerDeposit.controller");
const balanceController = require("../Controllers/CustomerBalance.controller");
const subscriptionController = require("../Controllers/Subscription.controller");
const {
  createManualDeposit,
  initiateDeposit,
  listMyDeposits,
  listAdminDeposits,
  depositParam,
  rejectDeposit,
  walletQuery,
  adjustBalance,
  buySubscription,
  createPlan,
  updatePlan,
  listPricingQuery,
  createPricing,
  updatePricing,
  cancelSubscription,
  subscriptionParam,
} = require("../Validations/Billing.schema");

const Router = express.Router();

const moneyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  keyGenerator: (req) => (req.userID ? `user:${req.userID}` : req.ip),
  skip: () => Config.TEST.OTP_ENABLED || Config.TEST.PASSWORD_ENABLED,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Try again later." },
});

// Customer routes
Router.get("/Subscription/plans", authMiddleware, requireCustomer, subscriptionController.listPublicPlans);
Router.get("/Subscription/me", authMiddleware, requireCustomer, subscriptionController.getMySubscription);
Router.get("/Subscription/history", authMiddleware, requireCustomer, subscriptionController.getMyHistory);
Router.post(
  "/Subscription/buy",
  authMiddleware,
  requireCustomer,
  moneyLimiter,
  validator(buySubscription),
  subscriptionController.buySubscription
);

Router.get(
  "/CustomerDeposit",
  authMiddleware,
  requireCustomer,
  validator(listMyDeposits, "query"),
  depositController.listMyDeposits
);
Router.post(
  "/CustomerDeposit",
  authMiddleware,
  requireCustomer,
  moneyLimiter,
  Upload.single("receipt"),
  validator(createManualDeposit),
  depositController.createManualDeposit
);
Router.post(
  "/CustomerDeposit/initiate",
  authMiddleware,
  requireCustomer,
  moneyLimiter,
  validator(initiateDeposit),
  depositController.initiateDeposit
);

Router.get(
  "/CustomerBalance",
  authMiddleware,
  requireCustomer,
  validator(walletQuery, "query"),
  balanceController.getMyWallet
);

// Admin routes
Router.get("/Admin/SubscriptionPlan", authMiddleware, requireAdmin, subscriptionController.listAdminPlans);
Router.post(
  "/Admin/SubscriptionPlan",
  authMiddleware,
  requireSuperAdmin,
  validator(createPlan),
  subscriptionController.createPlan
);
Router.put(
  "/Admin/SubscriptionPlan",
  authMiddleware,
  requireSuperAdmin,
  validator(updatePlan),
  subscriptionController.updatePlan
);

Router.get(
  "/Admin/SubscriptionPricing",
  authMiddleware,
  requireAdmin,
  validator(listPricingQuery, "query"),
  subscriptionController.listAdminPricing
);
Router.post(
  "/Admin/SubscriptionPricing",
  authMiddleware,
  requireSuperAdmin,
  validator(createPricing),
  subscriptionController.createPricing
);
Router.put(
  "/Admin/SubscriptionPricing",
  authMiddleware,
  requireSuperAdmin,
  validator(updatePricing),
  subscriptionController.updatePricing
);

Router.get(
  "/Admin/CustomerDeposits",
  authMiddleware,
  requireAdmin,
  validator(listAdminDeposits, "query"),
  depositController.listAllDeposits
);
Router.post(
  "/Admin/CustomerDeposits/:depositUniqueId/approve",
  authMiddleware,
  requireAdmin,
  validator(depositParam, "params"),
  depositController.approveDeposit
);
Router.post(
  "/Admin/CustomerDeposits/:depositUniqueId/reject",
  authMiddleware,
  requireAdmin,
  validator(depositParam, "params"),
  validator(rejectDeposit),
  depositController.rejectDeposit
);

Router.post(
  "/Admin/CustomerBalances/adjust",
  authMiddleware,
  requireAdmin,
  validator(adjustBalance),
  balanceController.adminAdjust
);

Router.post(
  "/Admin/Subscriptions/:subscriptionUniqueId/cancel",
  authMiddleware,
  requireAdmin,
  validator(subscriptionParam, "params"),
  validator(cancelSubscription),
  subscriptionController.cancelSubscription
);

// Public SantimPay webhook. Signature is verified inside the service.
Router.post("/PaymentWebhook/santimpay", depositController.santimPayWebhook);

module.exports = Router;
