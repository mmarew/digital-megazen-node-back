const express = require("express");
const {
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
} = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const controller = require("../Controllers/Archive.Controller");
const archiveSchema = require("../Validations/Archive.schema");

const router = express.Router();

router.get(
  "/Archive",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(archiveSchema.listArchives, "query"),
  controller.listArchives
);

router.post(
  "/Archive/:id/restore",
  authMiddleware,
  authMiddlewareIsAdminOrEmployee,
  validator(archiveSchema.restoreArchive),
  controller.restoreArchive
);

module.exports = router;
