const ArchiveService = require("../Services/Archive.service");

const listArchives = async (req, res) => {
  const result = await ArchiveService.listArchives(req.query);
  if (result.Message === "Error") return res.status(400).json(result);
  return res.status(200).json(result);
};

const restoreArchive = async (req, res) => {
  const businessId = req.query.businessId || req.body.businessId;
  const result = await ArchiveService.restoreArchive(req.params.id, businessId);
  if (result.Message === "Error") return res.status(400).json(result);
  return res.status(200).json(result);
};

module.exports = { listArchives, restoreArchive };
