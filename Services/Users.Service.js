const { pool } = require("../Config/db.config");
const { insertIntoUserTable } = require("../Database");

let registerUsers = async (body) => {
  const { registerPhone, registerPassword, fullName } = body;
  try {
    return await insertIntoUserTable({
      fullName,
      registerPhone,
      registerPassword,
    });
  } catch (error) {
    console.error("Error registering user:", error.message);
    return { Message: "Error", data: "error in user registration" };
  }
};

const getMyProfile = async (body) => {
  try {
    const { userID } = body;
    const [rows] = await pool.query(
      `SELECT userId, uniqueId, employeeName, phoneNumber FROM usersTable WHERE userId = ?`,
      [userID]
    );
    return { data: rows };
  } catch (error) {
    console.error("getMyProfile error:", error);
    return { error: "Internal server error" };
  }
};

const deleteUsers = async (body) => {
  const { userID } = body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Business children cascade from Business. Employee rows that point at
    // this user in other businesses are removed explicitly.
    await conn.query(`DELETE FROM employeeTable WHERE userIdInEmployee = ? OR employerId = ?`, [
      userID,
      userID,
    ]);
    await conn.query(`DELETE FROM Business WHERE ownerId = ?`, [userID]);
    await conn.query(`DELETE FROM usersTable WHERE userId = ?`, [userID]);
    await conn.commit();
    return {
      message: "success",
      data: "User and associated data deleted successfully.",
    };
  } catch (error) {
    await conn.rollback();
    console.error("deleteUsers error:", error);
    return {
      message: "error",
      error: "Error occurred while deleting user and associated data.",
    };
  } finally {
    conn.release();
  }
};

module.exports = { registerUsers, getMyProfile, deleteUsers };
