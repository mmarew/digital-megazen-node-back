const LedgerQueryService = require("../Services/LedgerQuery.service");

const listLedger = async (req, res) => {
  const result = await LedgerQueryService.listLedger(req.query);
  if (result.Message === "Error") {
    return res.status(400).json(result);
  }
  return res.status(200).json(result);
};

const getLedgerRecord = async (req, res) => {
  const result = await LedgerQueryService.getLedgerRecord(
    req.params.id,
    req.query.businessId
  );
  if (result.Message === "Error") {
    return res.status(404).json(result);
  }
  return res.status(200).json(result);
};

module.exports = { listLedger, getLedgerRecord };
