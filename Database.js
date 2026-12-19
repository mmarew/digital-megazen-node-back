const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const bcrypt = require("bcryptjs");
const JWT = require("jsonwebtoken");
const { pool, executeQuery, ensureDatabase } = require("./Config/db.config");
require("dotenv").config();

// Load every table from one schema file so a clean database can be built in
// one step. Tables use CREATE TABLE IF NOT EXISTS.
const schemaStatements = () => {
  const schemaPath = path.join(__dirname, "Scripts", "schema.sql");
  const raw = fs.readFileSync(schemaPath, "utf8");
  return raw
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) =>
      statement
        .split("\n")
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter(Boolean);
};

let createBasicTables = async () => {
  try {
    await ensureDatabase();
    for (const statement of schemaStatements()) {
      await pool.query(statement);
    }
    const { seedPlans } = require("./Scripts/seedPlans");
    await seedPlans();
  } catch (error) {
    console.error("Error creating database tables:", error);
    throw error;
  }
};

const createBusiness = async ({
  businessName,
  ownerId,
  createdDate,
  source,
  plan = "trial",
  planExpiresAt = null,
  executor = pool,
}) => {
  try {
    const cleanBusinessName = businessName.replace(/[^A-Za-z0-9_]/g, "");
    let newBusinessName = cleanBusinessName;

    const selectQuery = `SELECT BusinessID FROM Business WHERE uniqueBusinessName = ?`;
    const insertQuery = `INSERT INTO Business (businessName, uniqueBusinessName, ownerId, createdDate, plan, planExpiresAt) VALUES (?, ?, ?, ?, ?, ?)`;

    const registerMainBusinessName = async (nameOfBusiness) => {
      const [rows] = await executor.query(selectQuery, [nameOfBusiness]);
      if (rows.length === 0) {
        const [result] = await executor.query(insertQuery, [
          businessName,
          nameOfBusiness,
          ownerId,
          createdDate || new Date(),
          plan,
          planExpiresAt,
        ]);
        return result.insertId;
      }
      const { BusinessID } = rows[0];
      newBusinessName = `${cleanBusinessName}_${BusinessID}`;
      return registerMainBusinessName(newBusinessName);
    };

    const businessId = await registerMainBusinessName(newBusinessName);

    return {
      Message: "Success",
      data: "Business created successfully",
      BusinessID: businessId,
      uniqueBusinessName: newBusinessName,
    };
  } catch (error) {
    console.error("createBusiness error:", error);
    return { Message: "Error", Error: "Unable to create business" };
  }
};

const insertIntoUserTable = async ({
  fullName,
  registerPhone,
  registerPassword,
}) => {
  const { ROLES } = require("./Config/roles");
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      `SELECT userId FROM usersTable WHERE phoneNumber = ? LIMIT 1`,
      [registerPhone],
    );
    if (rows.length > 0) {
      await conn.rollback();
      // Generic response to avoid account/phone enumeration.
      return {
        Error: "Registration could not be completed.",
        Message: "Error",
      };
    }

    const uniqueId = uuidv4();
    const encryptedPassword = bcrypt.hashSync(
      registerPassword,
      bcrypt.genSaltSync(),
    );
    const [result] = await conn.query(
      `INSERT INTO usersTable (uniqueId, employeeName, phoneNumber) VALUES (?, ?, ?)`,
      [uniqueId, fullName, registerPhone],
    );
    if (result.affectedRows <= 0) {
      await conn.rollback();
      return { Message: "Error", Error: "Data is not inserted successfully." };
    }
    const insertedId = result.insertId;
    await conn.query(
      `INSERT INTO userCredential (userId, uniqueId, password) VALUES (?, ?, ?)`,
      [insertedId, uniqueId, encryptedPassword],
    );

    // New signups get one active customer role and one history row.
    const [roleRows] = await conn.query(
      `SELECT roleId, roleUniqueId FROM roles WHERE roleId = ? LIMIT 1`,
      [ROLES.CUSTOMER.roleId],
    );
    if (roleRows.length === 0) {
      throw new Error("Customer role is missing. Run the schema seed.");
    }
    const userRoleUniqueId = uuidv4();
    const [roleInsert] = await conn.query(
      `INSERT INTO userRoles
        (userRoleUniqueId, userId, roleId, status, statusReason, createdBy, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, 'active', NULL, NULL, NULL, NOW(), NOW())`,
      [userRoleUniqueId, insertedId, roleRows[0].roleId],
    );
    await conn.query(
      `INSERT INTO userRoleStatusHistory
        (historyUniqueId, userRoleId, userRoleUniqueId, userId, userUniqueId, roleId, roleUniqueId,
         oldStatus, newStatus, reason, changedBy, changedByUniqueId, changedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'active', 'signup', NULL, NULL, NOW())`,
      [
        uuidv4(),
        roleInsert.insertId,
        userRoleUniqueId,
        insertedId,
        uniqueId,
        roleRows[0].roleId,
        roleRows[0].roleUniqueId,
      ],
    );

    await conn.commit();
    const token = JWT.sign({ userID: insertedId }, process.env.tokenKey);
    return {
      Message: "Success",
      data: "Data is inserted successfully.",
      token,
    };
  } catch (error) {
    await conn.rollback();
    console.error("insertIntoUserTable error:", error);
    return { Message: "Error", Error: "An error occurred." };
  } finally {
    conn.release();
  }
};

// Business child tables have ON DELETE CASCADE, so deleting the Business row
// removes its products, ledger, balance, archive, expenses, deposits, credit,
// debt and employee rows together.
const deleteBusiness = async (body) => {
  try {
    const { businessId } = body;
    const businessRows = await executeQuery(
      `SELECT * FROM Business WHERE BusinessID = ?`,
      [businessId],
    );
    if (businessRows.length === 0) {
      return { data: "business not found" };
    }
    await pool.query(`DELETE FROM Business WHERE BusinessID = ?`, [businessId]);
    return { data: "delete success" };
  } catch (error) {
    console.error("deleteBusiness error:", error);
    return { data: "error", error: "error deleting business" };
  }
};

let updateTables = async () => {};

module.exports = {
  deleteBusiness,
  insertIntoUserTable,
  createBusiness,
  createBasicTables,
  updateTables,
  schemaStatements,
};
