const express = require("express");
const controller = require("../Controllers/Role.controller");
const { authMiddleware } = require("../middleware/Auth");
const { requireAdmin, requireSuperAdmin } = require("../middleware/RoleAuth");
const { validator } = require("../middleware/Validator");
const {
  grantUserRole,
  listUserRoles,
  changeUserRoleStatus,
  userRoleParam,
  listQuery,
} = require("../Validations/Role.schema");

const Router = express.Router();

Router.get("/Roles", authMiddleware, requireAdmin, controller.listRoles);
Router.get("/UserRoles/me", authMiddleware, controller.listMyRoles);
Router.get(
  "/UserRoles",
  authMiddleware,
  requireAdmin,
  validator(listUserRoles, "query"),
  controller.listUserRoles
);
Router.post(
  "/UserRoles",
  authMiddleware,
  requireAdmin,
  validator(grantUserRole),
  controller.grantUserRole
);
Router.patch(
  "/UserRoles/:userRoleUniqueId/status",
  authMiddleware,
  requireAdmin,
  validator(userRoleParam, "params"),
  validator(changeUserRoleStatus),
  controller.changeUserRoleStatus
);
Router.get(
  "/UserRoles/:userRoleUniqueId/history",
  authMiddleware,
  requireAdmin,
  validator(userRoleParam, "params"),
  validator(listQuery, "query"),
  controller.getUserRoleHistory
);

module.exports = Router;
