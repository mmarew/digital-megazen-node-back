const { pool } = require("../Config/db.config");

const getBusinessEmployee = async (body) => {
  try {
    const query = `SELECT employeeId, userIdInEmployee, employeeRole, BusinessIDEmployee, BusinessID, BusinessName, createdDate, ownerId, status, userId, phoneNumber, employeeName
                   FROM employeeTable
                   INNER JOIN Business ON BusinessIDEmployee = BusinessID
                   INNER JOIN usersTable ON userIdInEmployee = userId
                   WHERE BusinessID = ?`;
    const [rows] = await pool.query(query, [body.businessId]);
    return { data: rows };
  } catch (error) {
    console.error("getBusinessEmployee error:", error);
    return { data: "Error", error: "error to get employees" };
  }
};

const searchEmployee = async (body) => {
  try {
    const { employeeNameToBeSearched, businessId } = body;
    const pattern = `%${employeeNameToBeSearched}%`;

    const [userTableRows] = await pool.query(
      `SELECT userId, employeeName, phoneNumber, uniqueId FROM usersTable
       WHERE phoneNumber LIKE ? OR employeeName LIKE ?
       ORDER BY employeeName LIMIT 10`,
      [pattern, pattern]
    );

    const [employeeTableRows] = await pool.query(
      `SELECT ut.userId, ut.employeeName, ut.phoneNumber, et.employeeId
       FROM usersTable ut
       INNER JOIN employeeTable et ON et.userIdInEmployee = ut.userId
       WHERE (ut.phoneNumber LIKE ? OR ut.employeeName LIKE ?)
         AND et.BusinessIDEmployee = ?`,
      [pattern, pattern, businessId]
    );

    return { data: { result: userTableRows, result1: employeeTableRows } };
  } catch (error) {
    console.error("searchEmployee error:", error);
    return { data: "Error", error: "Error occurred while searching employees" };
  }
};

const addEmployee = async (body) => {
  try {
    const { businessId, userId } = body;
    const employerId = body.userID;

    const [userRows] = await pool.query(
      `SELECT userId FROM usersTable WHERE userId = ? LIMIT 1`,
      [userId]
    );
    if (userRows.length === 0) {
      return { data: "user not found" };
    }

    const [checkRows] = await pool.query(
      `SELECT employeeId FROM employeeTable
       WHERE userIdInEmployee = ? AND BusinessIDEmployee = ?`,
      [userId, businessId]
    );
    if (checkRows.length > 0) {
      return { data: "data is already registered before" };
    }

    await pool.query(
      `INSERT INTO employeeTable (userIdInEmployee, BusinessIDEmployee, employerId) VALUES (?, ?, ?)`,
      [userId, businessId, employerId]
    );
    return { data: "data is inserted correctly." };
  } catch (error) {
    console.error("addEmployee error:", error);
    return { data: "Error", error: "An error occurred while adding employee" };
  }
};

const removeEmployees = async (body) => {
  try {
    const [result] = await pool.query(
      `DELETE FROM employeeTable WHERE employeeId = ? AND BusinessIDEmployee = ?`,
      [body.employeeId, body.businessId]
    );
    if (result.affectedRows === 0) {
      return { Status: "notFound", data: "employee not found" };
    }
    return { Status: "deleted", EmployeeId: body.employeeId };
  } catch (error) {
    console.error("removeEmployees error:", error);
    return { err: "unable to remove employee" };
  }
};

const addEmployeesRoles = async (body) => {
  try {
    const { businessId, roles, employeeId } = body;
    const [result] = await pool.query(
      `UPDATE employeeTable SET employeeRole = ?
       WHERE employeeId = ? AND BusinessIDEmployee = ?`,
      [JSON.stringify(roles), employeeId, businessId]
    );
    if (result.affectedRows > 0) {
      return { Message: "Success", EmployeeId: employeeId };
    }
    return { Message: "Error", Error: "unable to update roles" };
  } catch (error) {
    console.error("addEmployeesRoles error:", error);
    return { Message: "Error", Error: "unable to update roles" };
  }
};

module.exports = {
  addEmployeesRoles,
  getBusinessEmployee,
  searchEmployee,
  addEmployee,
  removeEmployees,
};
