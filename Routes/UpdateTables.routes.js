const express = require("express");
const { pool } = require("../Database");
const router = express.Router();
router.get("/updateCreditCollections", async (req, res) => {
  let update = `ALTER TABLE creditCollection MODIFY collectionAmount FLOAT`;
  try {
    await pool.query(update);
    res.send("Successfully updated creditCollection table");
  } catch (error) {
    console.error("Error updating creditCollection table:", error);
    res.status(500).send("Error updating creditCollection table");
  }
});
router.get("/updateDailyTransactions", async (req, res) => {
  let updateSplit = [
    `ALTER TABLE salesTransaction MODIFY cashQty FLOAT, MODIFY creditQty FLOAT, MODIFY brokenQty FLOAT, MODIFY unitPrice FLOAT`,
    `ALTER TABLE purchaseTransaction MODIFY purchaseQty FLOAT, MODIFY brokenQty FLOAT, MODIFY unitCost FLOAT`,
    `ALTER TABLE productBalance MODIFY qtyChange FLOAT`,
  ];
  for (const sql of updateSplit) {
    await pool.query(sql);
  }
  try {
    await pool.query(update);
    res.send("Successfully updated update Daily Transactions table");
  } catch (error) {
    console.error("Error updating creditCollection table:", error);
    res.status(500).send("Error updating creditCollection table");
  }
});


module.exports = router;
