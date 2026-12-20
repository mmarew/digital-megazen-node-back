const businessService = require("../Services/business.service");
let createBusiness = async (req, res) => {
  let result = await businessService.createBusiness(req.body);
  let { Message } = result;
  if (Message == "Error") res.status(result.statusCode || 400).json(result);
  else res.json(result);
};
let getBusiness = async (req, res) => {
  const userID = req.userID || req.body?.userID;
  try {
    let result = await businessService.getBusiness(userID);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
};
let openBusiness = async (req, res) => {
  const userID = req.userID || req.body?.userID;
  const businessUUID = req.query?.businessuuid;
  if (!userID || !businessUUID) {
    return res.status(400).json({ error: "Bad Request" });
  }
  try {
    const result = await businessService.getBusinessByUUID(businessUUID, userID);
    if (!result) {
      return res.status(403).json({ error: "Forbidden" });
    }
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
};

let deleteBusiness = async (req, res) => {
  try {
    let result = await businessService.deleteBusiness(req.body);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
};
let updateBusinessName = async (req, res) => {
  // authMiddleware has already verified the token (body/header/query/Bearer).
  try {
    let result = await businessService.updateBusinessName(req.body);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
};
let removeEmployeersBusinessController = async (req, res) => {
  try {
    let result = await businessService.removeEmployeersBusiness(req.body);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
};
module.exports = {
  removeEmployeersBusinessController,
  createBusiness,
  getBusiness,
  openBusiness,
  deleteBusiness,
  updateBusinessName,
};
