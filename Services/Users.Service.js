const { pool } = require("../Config/db.config");
const { insertIntoUserTable } = require("../Database");
let registerUsers = async (body) => {
  const { registerPhone, registerPassword, fullName } = body;

  try {
    let results = await insertIntoUserTable({
      fullName,
      registerPhone,
      registerPassword,
    });
    console.log("results", results);
    return results;
  } catch (error) {
    console.error("Error registering user:", error.message);
    return { Message: "Error", data: "error in user registration" };
  }
};

const getMyProfile = async (body, res) => {
  try {
    const { userID } = body;
    const query = `SELECT * FROM usersTable WHERE userId = ?`;
    const values = [userID];
    const [rows] = await pool.query(query, values);
    return { data: rows };
  } catch (error) {
    console.error("An error occurred:", error);
    return { error: "Internal server error" };
  }
};
const deleteUsers = async (body) => {
  try {
    const { userID } = body;

    // Check if the user has associated businesses
    const [businessResults] = await pool.query(
      "SELECT * FROM Business WHERE ownerId = ?",
      [userID]
    );

    if (businessResults.length > 0) {
      // If the user has associated businesses, drop associated tables
      businessResults.map(async (item, index) => {
        const businessName = item.uniqueBusinessName;
        let { BusinessID } = item;
        await pool.query(`DELETE FROM bankDeposits WHERE businessId = ?`, [BusinessID]);
        await pool.query(`DELETE FROM expenses WHERE businessId = ?`, [BusinessID]);
        await pool.query(`DELETE FROM costs WHERE businessId = ?`, [BusinessID]);
        await pool.query(`DELETE FROM products WHERE businessId = ?`, [BusinessID]);
        await pool.query(`DELETE FROM Transaction WHERE businessId = ?`, [BusinessID]);
        await pool.query(`DELETE FROM dailyTransaction WHERE businessId = ?`, [BusinessID]);
        await pool.query(`DELETE FROM productBalance WHERE businessId = ?`, [BusinessID]);
        await pool.query(`DELETE FROM salesTransaction WHERE businessId = ?`, [BusinessID]);
        await pool.query(`DELETE FROM purchaseTransaction WHERE businessId = ?`, [BusinessID]);
      });

      // return;
      // delet from bank deposit
    }

    // Delete the user's businesses
    await pool.query("DELETE FROM Business WHERE ownerId = ?", [userID]);

    // Delete the user from the usersTable
    await pool.query("DELETE FROM usersTable WHERE userId = ?", [userID]);

    return {
      message: "success",
      data: "User and associated data deleted successfully.",
    };
  } catch (error) {
    console.error(error);
    return {
      message: "error",
      error: "Error occurred while deleting user and associated data.",
    };
  }
};

module.exports = { registerUsers, getMyProfile, deleteUsers };
