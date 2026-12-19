const subscriptionService = require("../Services/subscription.service");
const wrapAsync = require("../Utility/wrapAsync");

const listPublicPlans = wrapAsync(async (req, res) => {
  res.json(await subscriptionService.listPublicPlans());
});

const getMySubscription = wrapAsync(async (req, res) => {
  res.json(await subscriptionService.getMySubscription(req.userID));
});

const getMyHistory = wrapAsync(async (req, res) => {
  res.json(await subscriptionService.getMyHistory(req.userID));
});

const buySubscription = wrapAsync(async (req, res) => {
  const result = await subscriptionService.buySubscription(req.userID, req.body);
  res.status(201).json(result);
});

const listAdminPlans = wrapAsync(async (req, res) => {
  res.json(await subscriptionService.listAdminPlans());
});

const createPlan = wrapAsync(async (req, res) => {
  const result = await subscriptionService.createPlan(
    { userId: req.userID, uniqueId: req.userUniqueId },
    req.body
  );
  res.status(201).json(result);
});

const updatePlan = wrapAsync(async (req, res) => {
  const result = await subscriptionService.updatePlan(
    { userId: req.userID, uniqueId: req.userUniqueId },
    req.body
  );
  res.json(result);
});

const listAdminPricing = wrapAsync(async (req, res) => {
  res.json(await subscriptionService.listAdminPricing(req.query));
});

const createPricing = wrapAsync(async (req, res) => {
  const result = await subscriptionService.createPricing(
    { userId: req.userID, uniqueId: req.userUniqueId },
    req.body
  );
  res.status(201).json(result);
});

const updatePricing = wrapAsync(async (req, res) => {
  const result = await subscriptionService.updatePricing(
    { userId: req.userID, uniqueId: req.userUniqueId },
    req.body
  );
  res.json(result);
});

const cancelSubscription = wrapAsync(async (req, res) => {
  const result = await subscriptionService.cancelSubscription(
    { userId: req.userID, uniqueId: req.userUniqueId },
    req.params.subscriptionUniqueId,
    req.body.reason
  );
  res.json(result);
});

module.exports = {
  listPublicPlans,
  getMySubscription,
  getMyHistory,
  buySubscription,
  listAdminPlans,
  createPlan,
  updatePlan,
  listAdminPricing,
  createPricing,
  updatePricing,
  cancelSubscription,
};
