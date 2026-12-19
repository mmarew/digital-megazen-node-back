const balanceService = require("../Services/customerBalance.service");
const wrapAsync = require("../Utility/wrapAsync");

const getMyWallet = wrapAsync(async (req, res) => {
  res.json(await balanceService.getMyWallet(req.userID, req.query));
});

const adminAdjust = wrapAsync(async (req, res) => {
  const result = await balanceService.adminAdjust(
    { userId: req.userID, uniqueId: req.userUniqueId },
    req.body
  );
  res.status(201).json(result);
});

module.exports = { getMyWallet, adminAdjust };
