const depositService = require("../Services/customerDeposit.service");
const wrapAsync = require("../Utility/wrapAsync");

const createManualDeposit = wrapAsync(async (req, res) => {
  const result = await depositService.createManualDeposit(req.userID, req.body, req.file);
  res.status(201).json(result);
});

const initiateDeposit = wrapAsync(async (req, res) => {
  const result = await depositService.initiateGatewayDeposit(req.userID, req.body);
  res.status(201).json(result);
});

const listMyDeposits = wrapAsync(async (req, res) => {
  res.json(await depositService.listMyDeposits(req.userID, req.query));
});

const listAllDeposits = wrapAsync(async (req, res) => {
  res.json(await depositService.listAllDeposits(req.query));
});

const approveDeposit = wrapAsync(async (req, res) => {
  const result = await depositService.approveDeposit(
    { userId: req.userID, uniqueId: req.userUniqueId },
    req.params.depositUniqueId
  );
  res.json(result);
});

const rejectDeposit = wrapAsync(async (req, res) => {
  const result = await depositService.rejectDeposit(
    { userId: req.userID, uniqueId: req.userUniqueId },
    req.params.depositUniqueId,
    req.body.reason
  );
  res.json(result);
});

const santimPayWebhook = wrapAsync(async (req, res) => {
  const signedToken = req.headers["signed-token"] || req.headers["Signed-Token"];
  const result = await depositService.handleSantimPayWebhook(req.body || {}, signedToken);
  res.json(result);
});

module.exports = {
  createManualDeposit,
  initiateDeposit,
  listMyDeposits,
  listAllDeposits,
  approveDeposit,
  rejectDeposit,
  santimPayWebhook,
};
