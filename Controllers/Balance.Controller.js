const BalanceService = require("../Services/Balance.service");

const send = (res, result, notFoundText) => {
  if (result.Message === "Error") {
    if (result.Error === notFoundText) {
      return res.status(404).json(result);
    }
    return res.status(400).json(result);
  }
  return res.status(200).json(result);
};

const listBalance = async (req, res) => {
  const result = await BalanceService.listBalance(req.query);
  return send(res, result);
};

const getStockSummary = async (req, res) => {
  const result = await BalanceService.getStockSummary(req.query);
  return send(res, result);
};

const getBalance = async (req, res) => {
  const result = await BalanceService.getBalanceById(
    req.params.id,
    req.query.businessId
  );
  return send(res, result, "balance row not found");
};

const createAdjustment = async (req, res) => {
  const result = await BalanceService.createAdjustment({
    ...req.body,
    userID: req.userID,
  });
  if (result.Message === "Success") {
    return res.status(201).json(result);
  }
  return send(res, result);
};

const updateBalance = async (req, res) => {
  const result = await BalanceService.updateBalance(
    req.params.id,
    req.body.businessId,
    req.body
  );
  return send(res, result, "balance row not found");
};

const deleteBalance = async (req, res) => {
  const businessId = req.query.businessId || req.body.businessId;
  const result = await BalanceService.deleteBalance(req.params.id, businessId);
  return send(res, result, "balance row not found");
};

const checkStock = async (req, res) => {
  const result = await BalanceService.checkStock(req.query.businessId);
  return send(res, result);
};

const rebuildStock = async (req, res) => {
  const result = await BalanceService.rebuildStock(req.body.businessId);
  return send(res, result);
};

module.exports = {
  listBalance,
  getStockSummary,
  getBalance,
  createAdjustment,
  updateBalance,
  deleteBalance,
  checkStock,
  rebuildStock,
};
