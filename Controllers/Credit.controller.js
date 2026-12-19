const serviceData = require("../Services/credit.service");

const getCreditListFromService = async (request, response) => {
  try {
    const data = await serviceData.getCreditList(request);
    response.json(data);
  } catch (error) {
    response.status(500).json({ error: "Internal Server Error" });
  }
};
const updatePartiallyPaidInfo = async (request, response) => {
  const Results = await serviceData.updatePartiallyPaidInfo(request.body);
  if (Results.Type === "error") return response.status(500).json(Results);
  if (Results.Message === "Error") return response.status(400).json(Results);
  return response.json(Results);
};
const confirmPayments = async (request, response) => {
  const fileName = request.file?.filename;
  request.body.attachedFilesName = fileName || "No file";
  const Results = await serviceData.confirmPayments({
    ...request.body,
    userID: request.userID,
  });
  if (Results.Type === "error") return response.status(500).json(Results);
  if (Results.Message === "Error") return response.status(400).json(Results);
  return response.json(Results);
};
module.exports = {
  confirmPayments,
  getCreditList: getCreditListFromService,
  updatePartiallyPaidInfo,
};
