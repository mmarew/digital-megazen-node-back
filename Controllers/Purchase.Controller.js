const PurchaseService = require("../Services/Purchase.service");

const send = (res, result, notFoundText) => {
  if (result.Message === "Error") {
    if (result.Error === notFoundText) {
      return res.status(404).json(result);
    }
    return res.status(400).json(result);
  }
  return res.status(200).json(result);
};

const listPurchases = async (req, res) => {
  const result = await PurchaseService.listPurchases(req.query);
  return send(res, result);
};

const getPurchase = async (req, res) => {
  const result = await PurchaseService.getPurchaseById(
    req.params.id,
    req.query.businessId
  );
  return send(res, result, "purchase not found");
};

const createPurchase = async (req, res) => {
  const result = await PurchaseService.createPurchase({
    ...req.body,
    registeredBy: req.userID,
    attachedFilesName: req.file?.filename || req.body.attachedFilesName,
  });
  if (result.Message === "Success") {
    return res.status(201).json(result);
  }
  return send(res, result);
};

const updatePurchase = async (req, res) => {
  const result = await PurchaseService.updatePurchase(
    req.params.id,
    req.body.businessId,
    {
      ...req.body,
      ...(req.file?.filename ? { attachedFilesName: req.file.filename } : {}),
    }
  );
  return send(res, result, "purchase not found");
};

const deletePurchase = async (req, res) => {
  const businessId = req.query.businessId || req.body.businessId;
  const result = await PurchaseService.deletePurchase(
    req.params.id,
    businessId,
    req.userID
  );
  return send(res, result, "purchase not found");
};

module.exports = {
  listPurchases,
  getPurchase,
  createPurchase,
  updatePurchase,
  deletePurchase,
};
