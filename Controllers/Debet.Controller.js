let serviceData = require("../Services/Debt.Service");

let getDebtData = async (req, res) => {
  const responces = await serviceData.getDebtData({ ...req.body, ...req.query });
  if (responces.Message == "Success") return res.json(responces);
  return res.status(400).json(responces);
};
let confirmDebtPayment = async (req, res) => {
  req.body.attachedFilesName = req?.file?.filename || "No file";
  const responces = await serviceData.confirmDebtPayment({
    ...req.body,
    userID: req.userID,
  });
  if (responces.Message == "Success") return res.json(responces);
  return res.status(400).json(responces);
};
let deletePaidMoneyData = async (req, res) => {
  const responces = await serviceData.deletePaidMoneyData(req.body);
  if (responces.Message == "Success") return res.json(responces);
  return res.status(400).json(responces);
};
let deleteDebtData = async (req, res) => {
  const responces = await serviceData.deleteDebtData({
    ...req.body,
    userID: req.userID,
  });
  if (responces.Message == "Success") return res.json(responces);
  return res.status(400).json(responces);
};
module.exports = {
  getDebtData,
  confirmDebtPayment,
  deletePaidMoneyData,
  deleteDebtData,
};
