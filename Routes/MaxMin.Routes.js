const { pool } = require("../Config/db.config");
const { getUniqueBusinessName } = require("../Utility/UniqueBusinessName");
const { getBusinessLedgerRows, dateKey } = require("../Services/Ledger.service");
const { authMiddleware } = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const {
  getMaximumSales,
  GetMinimumQty,
} = require("../Validations/MaxMin.schema.js");
let path = "/";

const Router = require("express").Router();
Router.post(
  path + "getMaximumSales/",
  authMiddleware,
  validator(getMaximumSales),
  async (req, res) => {
    let { userID, businessName, DateRange, businessId } = req.body;
    let { toDate, fromDate } = DateRange;
    let uniqueBusinessName = await getUniqueBusinessName(businessId, userID);
    if (uniqueBusinessName == `you are not owner of this business`) {
      return res.json({ data: uniqueBusinessName });
    }
    businessName = uniqueBusinessName;
    try {
      const allRows = await getBusinessLedgerRows(pool, businessId);
      const rows = allRows.filter((row) => {
        const key = dateKey(row.registeredTimeDaily);
        return key >= String(fromDate).slice(0, 10) && key <= String(toDate).slice(0, 10);
      });
      return res.json({ data: rows, values: [businessId, fromDate, toDate] });
    } catch (error) {
      console.log(error);
      return res.json({ data: error });
    }
  }
);
Router.post(
  path + "GetMinimumQty/",
  authMiddleware,
  validator(GetMinimumQty),
  async (req, res) => {
    try {
      const { businessId, userID } = req.body;
      let uniqueBusinessName = await getUniqueBusinessName(businessId, userID);

      if (uniqueBusinessName === "you are not owner of this business") {
        return res.json({ data: uniqueBusinessName });
      }

      const inventoryList = [];
      let getProducts = `SELECT * FROM products where (Status='active' || Status IS NULL) AND businessId = ?`;
      // select * from ?? where Status='active' || Status IS NULL

      const [ProductResults] = await pool.query(getProducts, [businessId]);

      if (ProductResults.length === 0) {
        return res.json({ data: inventoryList });
      }

      const allRows = await getBusinessLedgerRows(pool, businessId);
      // Latest row (by date, then id) for each product gives its stock.
      const latestByProduct = new Map();
      const latestByMain = new Map();
      for (const row of allRows) {
        const key = String(row.ProductId);
        const current = latestByProduct.get(key);
        if (
          !current ||
          dateKey(row.registeredTimeDaily) > dateKey(current.registeredTimeDaily) ||
          (dateKey(row.registeredTimeDaily) === dateKey(current.registeredTimeDaily) &&
            Number(row.dailySalesId) > Number(current.dailySalesId))
        ) {
          latestByProduct.set(key, row);
        }
        const mainKey = String(row.mainProductId ?? row.ProductId);
        const currentMain = latestByMain.get(mainKey);
        if (
          !currentMain ||
          dateKey(row.registeredTimeDaily) > dateKey(currentMain.registeredTimeDaily) ||
          (dateKey(row.registeredTimeDaily) === dateKey(currentMain.registeredTimeDaily) &&
            Number(row.dailySalesId) > Number(currentMain.dailySalesId))
        ) {
          latestByMain.set(mainKey, row);
        }
      }

      for (const item of ProductResults) {
        const latest = item.mainProductId
          ? latestByProduct.get(String(item.ProductId)) ||
            latestByMain.get(String(item.mainProductId))
          : latestByProduct.get(String(item.ProductId));
        inventoryList.push(latest ? { ...item, ...latest } : { ...item });
      }

      return res.json({ data: inventoryList });
    } catch (error) {
      console.log("error", error);
    }
  }
);

module.exports = Router;
