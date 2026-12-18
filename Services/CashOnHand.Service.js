const { pool } = require("../Config/db.config");

const addCashOnHand = async ({ businessId, amount }) => {
  try {
    let sqlTogetCashOnHand = `select cashOnHandAmount from CashOnHand where businessId = ?`;

    let [result] = await pool.query(sqlTogetCashOnHand, [businessId]);

    if (result.length > 0) {
      let { cashOnHandAmount } = result[0];
      let newAmount = cashOnHandAmount + amount;
      const updateSql = `update CashOnHand set cashOnHand = ? where businessId = ?`;
      await pool.query(updateSql, [newAmount, businessId]);

      return { Message: "Success", CashOnHand: newAmount };
    } else {
      const insertSql = `insert into CashOnHand(businessId,cashOnHand) values(?,?)`;
      await pool.query(insertSql, [businessId, amount]);

      return { Message: "Success", CashOnHand: amount };
    }
  } catch (error) {
    console.log("error", error);
    return { Message: "Error", Error: error.message };
  }
};
const deductCashOnHand = async ({ businessId, amount }) => {
  try {
    let sqlTogetCashOnHand = `select cashOnHandAmount from CashOnHand where businessId = ?`;
    let [result] = await pool.query(sqlTogetCashOnHand, [businessId]);
    if (result.length > 0) {
      let { cashOnHandAmount } = result[0];
      let newAmount = cashOnHandAmount - amount;
      const updateSql = `update CashOnHand set cashOnHand = ? where businessId = ?`;
      await pool.query(updateSql, [newAmount, businessId]);
      return { Message: "Success", CashOnHand: newAmount };
    } else {
      return { Message: "Error", Error: "Cash on hand not found" };
    }
  } catch (error) {
    console.log("error", error);
    return { Message: "Error", Error: error.message };
  }
};

module.exports.addCashOnHand = addCashOnHand;
module.exports.deductCashOnHand = deductCashOnHand;
