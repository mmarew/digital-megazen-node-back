const SalesService = require("../Services/Sales.service");

const send = (res, result, notFoundText) => {
  if (result.Message === "Error") {
    if (result.Error === notFoundText) {
      return res.status(404).json(result);
    }
    return res.status(400).json(result);
  }
  return res.status(200).json(result);
};

const listSales = async (req, res) => {
  const result = await SalesService.listSales(req.query);
  return send(res, result);
};

const getSale = async (req, res) => {
  const result = await SalesService.getSaleById(
    req.params.id,
    req.query.businessId
  );
  return send(res, result, "sale not found");
};

const createSale = async (req, res) => {
  const result = await SalesService.createSale({
    ...req.body,
    registeredBy: req.userID,
    attachedFilesName: req.file?.filename || req.body.attachedFilesName,
  });
  if (result.Message === "Success") {
    return res.status(201).json(result);
  }
  return send(res, result);
};

const updateSale = async (req, res) => {
  const result = await SalesService.updateSale(
    req.params.id,
    req.body.businessId,
    {
      ...req.body,
      ...(req.file?.filename ? { attachedFilesName: req.file.filename } : {}),
    }
  );
  return send(res, result, "sale not found");
};

const deleteSale = async (req, res) => {
  const businessId = req.query.businessId || req.body.businessId;
  const result = await SalesService.deleteSale(
    req.params.id,
    businessId,
    req.userID
  );
  return send(res, result, "sale not found");
};

module.exports = { listSales, getSale, createSale, updateSale, deleteSale };
