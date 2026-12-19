const roleService = require("../Services/role.service");
const wrapAsync = require("../Utility/wrapAsync");

const listRoles = wrapAsync(async (req, res) => {
  res.json(await roleService.listRoles());
});

const listMyRoles = wrapAsync(async (req, res) => {
  res.json(await roleService.listMyRoles(req.userID));
});

const listUserRoles = wrapAsync(async (req, res) => {
  res.json(await roleService.listUserRoles(req.query));
});

const grantUserRole = wrapAsync(async (req, res) => {
  const result = await roleService.grantRole(
    { userId: req.userID, uniqueId: req.userUniqueId },
    req.body
  );
  res.status(201).json(result);
});

const changeUserRoleStatus = wrapAsync(async (req, res) => {
  const result = await roleService.changeUserRoleStatus(
    { userId: req.userID, uniqueId: req.userUniqueId },
    req.params.userRoleUniqueId,
    req.body
  );
  res.json(result);
});

const getUserRoleHistory = wrapAsync(async (req, res) => {
  res.json(await roleService.getUserRoleHistory(req.params.userRoleUniqueId));
});

module.exports = {
  listRoles,
  listMyRoles,
  listUserRoles,
  grantUserRole,
  changeUserRoleStatus,
  getUserRoleHistory,
};
