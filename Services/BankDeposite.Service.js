const { pool } = require("../Config/db.config");
const { deleteFiles } = require("../Utility/DeleteFiles");

let getDeposit = async (query, body) => {
  try {
    let { businessId, toDate, fromDate, searchTarget } = query;
    let sqlToGetDeposit = `SELECT * FROM bankDeposits, usersTable
      WHERE bankDeposits.businessId = ? AND bankDeposits.depositedBy = usersTable.userId`;
    const sqlValues = [businessId];
    if (searchTarget === "getLast10records") {
      sqlToGetDeposit += " ORDER BY bankDepositsId DESC LIMIT 10";
    } else {
      sqlToGetDeposit += " AND bankDeposits.depositedDate BETWEEN ? AND ?";
      sqlValues.push(fromDate, toDate);
    }
    const [rows] = await pool.query(sqlToGetDeposit, sqlValues);
    return { Message: "Success", data: rows };
  } catch (error) {
    console.error("getDeposit error:", error);
    return { Error: "An error occurred.", Message: "Error" };
  }
};

let updateDeposit = async (req) => {
  try {
    const depositData = JSON.parse(req.body.depositData);
    const filename = req?.file?.filename;
    if (!depositData) {
      return { Message: "Error", Error: "Deposit data is empty." };
    }
    const {
      businessId,
      depositedAmount,
      bankDepositsId,
      accountNumber,
      depositsDescriptions,
      depositedDate,
    } = depositData;

    const [existingRows] = await pool.query(
      `SELECT bankDepositsId, attachedFilesName FROM bankDeposits
       WHERE bankDepositsId = ? AND businessId = ? LIMIT 1`,
      [bankDepositsId, businessId]
    );
    if (existingRows.length === 0) {
      return { Message: "Error", Error: "Data not found." };
    }

    let sqlToUpdate = `UPDATE bankDeposits SET depositedAmount = ?, accountNumber = ?, depositsDescriptions = ?, depositedDate = ?`;
    const values = [depositedAmount, accountNumber, depositsDescriptions, depositedDate];
    if (filename) {
      values.push(filename);
      sqlToUpdate += `, attachedFilesName = ?`;
    }
    sqlToUpdate += ` WHERE bankDepositsId = ? AND businessId = ?`;
    values.push(bankDepositsId, businessId);

    const [updateRows] = await pool.query(sqlToUpdate, values);
    if (filename && updateRows.affectedRows > 0) {
      deleteFiles(existingRows[0].attachedFilesName);
    }
    if (updateRows.affectedRows > 0) {
      return { Message: "Success", data: "Data is updated successfully." };
    }
    return { Message: "Error", Error: "Data is not updated successfully." };
  } catch (error) {
    console.error("updateDeposit error:", error);
    return { Error: "An error occurred.", Message: "Error in updating data" };
  }
};

let deleteDeposit = async (body) => {
  const { bankDepositsId, businessId } = body;
  try {
    const [rows] = await pool.query(
      `SELECT * FROM bankDeposits WHERE bankDepositsId = ? AND businessId = ? LIMIT 1`,
      [bankDepositsId, businessId]
    );
    if (rows.length === 0) {
      return { Message: "Error", Error: "Data not found." };
    }
    const [deleteRows] = await pool.query(
      `DELETE FROM bankDeposits WHERE bankDepositsId = ? AND businessId = ?`,
      [bankDepositsId, businessId]
    );
    if (deleteRows.affectedRows > 0) {
      deleteFiles(rows[0].attachedFilesName);
      return { Message: "Success", data: "Data is deleted successfully." };
    }
    return { Message: "Error", Error: "Data is not deleted successfully." };
  } catch (error) {
    console.error("deleteDeposit error:", error);
    return { Error: "An error occurred.", Message: "Error" };
  }
};

let registerDeposit = async (body) => {
  try {
    const {
      userID,
      depositedDate,
      businessId,
      accountNumber,
      depositedAmount,
      clientSideUniqueId,
      depositsDescriptions,
      attachedFilesName,
    } = body;
    const [rowOfCheck] = await pool.query(
      `SELECT bankDepositsId FROM bankDeposits WHERE clientSideUniqueId = ? AND businessId = ?`,
      [clientSideUniqueId, businessId]
    );
    if (rowOfCheck.length > 0) {
      return {
        Error: "This record is already registered before. Thank you.",
        Message: "Error",
      };
    }
    const [rows] = await pool.query(
      `INSERT INTO bankDeposits
        (clientSideUniqueId, depositedAmount, depositedDate, depositedBy, businessId,
         accountNumber, depositsDescriptions, attachedFilesName)
       VALUES (?,?,?,?,?,?,?,?)`,
      [
        clientSideUniqueId,
        depositedAmount,
        depositedDate,
        userID,
        businessId,
        accountNumber ?? null,
        depositsDescriptions ?? null,
        attachedFilesName ?? null,
      ]
    );
    if (rows.affectedRows > 0) {
      return { Message: "Success", data: "data registered successfully" };
    }
    return { Message: "Error", Error: "data not registered successfully" };
  } catch (error) {
    console.error("registerDeposit error:", error);
    return { Error: "An error occurred in registering deposit.", Message: "Error" };
  }
};

module.exports = {
  getDeposit,
  updateDeposit,
  deleteDeposit,
  registerDeposit,
};
