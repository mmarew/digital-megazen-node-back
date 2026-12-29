const eirmsService = require("../Services/eirms.service");

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

const getConfig = asyncHandler(async (req, res) => {
  const data = await eirmsService.getConfig(req.businessId);
  return res.status(200).json({ Message: "Success", ...data });
});

const upsertConfig = asyncHandler(async (req, res) => {
  const data = await eirmsService.upsertConfig(req.businessId, req.body);
  return res.status(200).json({ Message: "Success", ...data });
});

const testConfigConnection = asyncHandler(async (req, res) => {
  const data = await eirmsService.testConfigConnection(req.businessId);
  return res.status(200).json({ Message: "Success", data });
});

const checkout = asyncHandler(async (req, res) => {
  const result = await eirmsService.checkout({
    businessId: req.businessId,
    userId: req.userID,
    payload: req.body,
  });
  return res.status(201).json({ Message: "Success", data: result });
});

const listInvoices = asyncHandler(async (req, res) => {
  const data = await eirmsService.listInvoices(req.businessId, req.query);
  return res.status(200).json({ Message: "Success", ...data });
});

const getInvoiceById = asyncHandler(async (req, res) => {
  const data = await eirmsService.getInvoiceById(
    req.businessId,
    Number(req.params.invoiceId)
  );
  return res.status(200).json({ Message: "Success", data });
});

const retryInvoice = asyncHandler(async (req, res) => {
  const data = await eirmsService.retryInvoice(
    req.businessId,
    Number(req.params.invoiceId),
    req.userID
  );
  return res.status(200).json({ Message: "Success", data });
});

const verifyInvoice = asyncHandler(async (req, res) => {
  const data = await eirmsService.verifyInvoice({
    businessId: req.businessId,
    invoiceId: Number(req.params.invoiceId),
    irn: req.body?.irn,
  });
  return res.status(200).json({ Message: "Success", data });
});

const cancelInvoice = asyncHandler(async (req, res) => {
  const data = await eirmsService.cancelInvoice({
    businessId: req.businessId,
    invoiceId: Number(req.params.invoiceId),
    reasonCode: req.body.reasonCode,
    remark: req.body.remark,
  });
  return res.status(200).json({ Message: "Success", data });
});

const issueSalesReceipt = asyncHandler(async (req, res) => {
  const data = await eirmsService.issueSalesReceipt({
    businessId: req.businessId,
    invoiceId: Number(req.params.invoiceId),
    userId: req.userID,
    payload: req.body,
  });
  return res.status(201).json({ Message: "Success", data });
});

const handleBulkCallback = asyncHandler(async (req, res) => {
  const data = await eirmsService.handleBulkCallback(req.body);
  return res.status(200).json({ Message: "Success", ...data });
});

module.exports = {
  getConfig,
  upsertConfig,
  testConfigConnection,
  checkout,
  listInvoices,
  getInvoiceById,
  retryInvoice,
  verifyInvoice,
  cancelInvoice,
  issueSalesReceipt,
  handleBulkCallback,
};
