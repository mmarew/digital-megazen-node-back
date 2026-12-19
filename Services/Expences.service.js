const { pool } = require("../Config/db.config");
const { getUniqueBusinessName } = require("../Utility/UniqueBusinessName");
const { deleteFiles } = require("../Utility/DeleteFiles");

const getExpensesLists = async (query, body) => {
  try {
    let { businessId } = query;
    let { userID } = body;
    let businessName = await getUniqueBusinessName(businessId, userID);

    if (businessName === "you are not owner of this business") {
      return { data: businessName };
    }

    // Construct the SQL query to retrieve expenses with user information
    let selectQuery = `select * from costs as c , usersTable as u  where u.userId=c.registeredBy and c.status='Active' and c.businessId = ?`;
    let costValues = [businessId];

    // Execute the query
    const [result] = await pool.query(selectQuery, costValues);

    // Return the result
    return { data: result };
  } catch (error) {
    console.error("Error in getExpensesLists:", error);
    return { data: "Error fetching expenses" };
  }
};
const updateExpencesItem = async (body) => {
  try {
    let { businessName, costName, costsId, businessId, userID } = body;

    // Fetch unique business name asynchronously
    businessName = await getUniqueBusinessName(businessId, userID);
    let queryTocheck = `SELECT * FROM costs WHERE costName = ? AND businessId = ?`;
    let [checkResult] = await pool.query(queryTocheck, [
      costName,
      businessId,
    ]);
    if (checkResult.length > 0) {
      return { data: "already exist" };
    }

    const updateQuery = `UPDATE costs SET costName=? WHERE costsId=? AND businessId=?`;
    const values = [costName, costsId, businessId];

    const results = await pool.query(updateQuery, values);
    return { data: "updated successfully", results };
  } catch (error) {
    return { data: error, Type: "error" };
  }
};
const searchExpByName = async (body) => {
  try {
    const { expName, businessId, userID } = body;
    const businessName = await getUniqueBusinessName(businessId, userID);

    if (businessName === "you are not owner of this business") {
      return { data: businessName };
    }
    // Construct the SQL query with a dynamic LIKE clause
    const selectQuery = `
      SELECT * 
      FROM costs 
      WHERE costName LIKE ? AND businessId = ?
    `;

    // Execute the query passing '%' + expName + '%' to search for any occurrence of expName
    const [rows] = await pool.query(selectQuery, [`%${expName}%`, businessId]);

    return { data: rows };
  } catch (error) {
    console.error("Error searching expenses by name:", error);
    return { error: "Internal Server Error" };
  }
};
let deleteExpenceItem = async (body) => {
  try {
    const { userID, costsId, businessId } = body;
    console.log("body", body);
    // return;
    // Retrieve businessName based on businessId and userID
    const businessName = await getUniqueBusinessName(businessId, userID);

    if (!businessName) {
      return { data: "Please make logout and login again." };
    }

    // Check if the business and user combination is valid
    const [businessData] = await pool.query(
      "SELECT * FROM Business WHERE uniqueBusinessName = ? AND ownerId = ?",
      [businessName, userID]
    );

    if (!businessData.length) {
      return { data: "You are not allowed" };
    }

    // Delete the cost item
    let sqlToDelete = `UPDATE costs SET status = 'deleted', deletedAt = NOW(), deletedBy = ? WHERE costsId = ? AND businessId = ?`;
    await pool.query(sqlToDelete, [userID, costsId, businessId]);

    return { Message: "Success", data: "deleted" };
  } catch (error) {
    console.error(error);
    return { data: "Internal Server Error" };
  }
};
let getExpTransactions = async (query, body) => {
  try {
    let { businessId, fromDate, toDate, searchTarget, expencesId } = query;
    console.log("searchTarget", searchTarget);
    let { userID } = body;
    let businessName = await getUniqueBusinessName(businessId, userID);
    let sql = `SELECT * FROM expenses as e, costs as c WHERE e.businessId = ? AND e.costRegisteredDate BETWEEN ? AND ? AND e.costId = c.costsId`;
    // define the input data as an array of values
    let inputExp = [
      businessId,
      fromDate,
      toDate,
    ];
    if (searchTarget == "getLastRecord") {
      sql = `SELECT * FROM expenses as e, costs as c WHERE e.businessId = ? AND e.costId = c.costsId ORDER BY e.costRegisteredDate DESC LIMIT 1`;
      inputExp = [businessId];
    }
    if (searchTarget == "getLast10records") {
      sql = `SELECT * FROM expenses as e, costs as c WHERE e.businessId = ? AND e.costId = c.costsId ORDER BY e.costRegisteredDate DESC LIMIT 10`;
      inputExp = [businessId];
    } else if (searchTarget == "Single Expences") {
      sql += ` and c.costsId = ?`;
      inputExp.push(expencesId);
    }
    let [rows] = await pool.query(sql, inputExp);
    console.log("rows", rows);
    return {
      expenceTransaction: rows,
    };
  } catch (error) {
    return { expenceTransaction: "error no 113" };
  }
};
async function inserExpencesItem({
  businessId,
  data,
  userID,
  registrationDate,
}) {
  try {
    const sanitizedCostName = data.Costname;
    const checkQuery = "SELECT * FROM costs WHERE costName=? AND businessId=?";
    const checkValues = [sanitizedCostName, businessId];
    const [checkRows] = await pool.query(checkQuery, checkValues);
    if (checkRows.length > 0) {
      return { data: "already registered before" };
    } else {
      const insertQuery =
        "INSERT INTO costs (costName, registeredBy, expItemRegistrationDate, unitCost, businessId) VALUES (?, ?, ?, ?, ?)";
      const insertValues = [
        sanitizedCostName,
        userID,
        registrationDate,
        0,
        businessId,
      ];

      const [insertRows] = await pool.query(insertQuery, insertValues);
      if (insertRows.affectedRows > 0) {
        return { data: "Registered successfully" };
      } else {
        return { data: "Unable to register data" };
      }
    }
  } catch (error) {
    console.error("Error:", error);
    return { error };
  }
}

let AddExpencesItems = async (body) => {
  try {
    let { businessId, registrationDate, userID } = body;
    let businessName = await getUniqueBusinessName(businessId, userID);
    if (businessName == "you are not owner of this business")
      return { data: "you are not owner of this business" };
    let Results = await inserExpencesItem({
      businessId,
      data: body,
      userID,
      registrationDate,
    });
    return Results;
  } catch (error) {
    console.log("error", error);
    return { data: error, Type: "error" };
  }
};
const registerExpenseTransaction = async (body) => {
  try {
    const {
      attachedFiles,
      businessId,
      userID,
      costData,
      expDescription,
      expAmount,
      expDate,
      costsId,
    } = body;
    const businessName = await getUniqueBusinessName(businessId, userID);
    if (businessName == "you are not owner of this business")
      return { data: "you are not owner of this business" };
    const [costRows] = await pool.query(
      `SELECT costsId FROM costs WHERE costsId = ? AND businessId = ? LIMIT 1`,
      [costsId, businessId]
    );
    if (costRows.length === 0) {
      return { Message: "Error", Error: "cost item not found in this business" };
    }
    // const costsId = costData.costsId;
    const insertQuery = `INSERT INTO expenses (costId, costAmount, costDescription, costRegisteredDate,attachedFilesName, businessId) VALUES (?, ?, ?, ?,?,?)`;
    const insertValues = [
      costsId,
      expAmount,
      expDescription,
      expDate,
      attachedFiles,
      businessId,
    ];
    const [results] = await pool.query(insertQuery, insertValues);
    console.log("results", results);
    return { Message: "Success", data: "Inserted properly" };
  } catch (error) {
    console.error("Error:", error);
    return { Message: "Error", data: "error", error: "Unable to insert" };
  }
};
const updateMyExpensesList = async (body) => {
  try {
    const {
      businessId,
      userID,
      costDescription,
      costAmount,
      expenseId,
      fileName,
      attachedFilesName,
    } = body;
    const businessName = await getUniqueBusinessName(businessId, userID);
    if (businessName == "you are not owner of this business")
      return { data: "you are not owner of this business" };
    let query = "UPDATE expenses SET costDescription = ?, costAmount = ? ";
    let values = [costDescription, costAmount];
    if (fileName) {
      query += " , attachedFilesName = ? WHERE expenseId = ? AND businessId = ?";
      values.push(fileName);
      values.push(expenseId);
      values.push(businessId);
    } else {
      query += " WHERE expenseId = ? AND businessId = ?";
      values.push(expenseId);
      values.push(businessId);
    }
    //  expenseId
    console.log(query, values);

    const [rows] = await pool.query(query, values);
    if (rows.affectedRows > 0) {
      deleteFiles(attachedFilesName);
      return { Message: "Success", data: "Updated" };
    }
    return { Message: "Error", Error: "notUpdated" };
  } catch (error) {
    console.error("Error:", error);
    return { Message: "Error", data: "Error updating expenses" };
  }
};
let deleteExpenceTransaction = async (body) => {
  try {
    let { expenseId, userID, businessId } = body;
    const businessName = await getUniqueBusinessName(businessId, userID);
    if (businessName == "you are not owner of this business")
      return { data: businessName };
    let sqlToDelete = `DELETE FROM expenses WHERE expenseId=? AND businessId=?`;
    const values = [expenseId, businessId];
    const [rows] = await pool.query(sqlToDelete, values);
    if (rows.affectedRows > 0) {
      return { data: "Successfully deleted" };
    } else {
      return { data: "Unable to delete" };
    }
  } catch (error) {
    console.error("Error:", error);
    return { data: "Error deleting expenses" };
  }
};
module.exports = {
  deleteExpenceTransaction,
  updateExpencesItem,
  updateMyExpensesList,
  registerExpenseTransaction,
  AddExpencesItems,
  getExpTransactions,
  getExpensesLists,
  searchExpByName,
  deleteExpenceItem,
};
