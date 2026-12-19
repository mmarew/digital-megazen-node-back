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
        .trim()
    )
    .filter(Boolean);
};

let createBasicTables = async () => {
  try {
    await ensureDatabase();
    for (const statement of schemaStatements()) {
      await pool.query(statement);
    }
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
}) => {
  try {
    const cleanBusinessName = businessName.replace(/[^A-Za-z0-9_]/g, "");
    let newBusinessName = cleanBusinessName;

    const selectQuery = `SELECT * FROM Business WHERE uniqueBusinessName = ?`;
    const insertQuery = `INSERT INTO Business (businessName, uniqueBusinessName, ownerId, createdDate, plan, planExpiresAt) VALUES (?, ?, ?, ?, ?, ?)`;

    const registerMainBusinessName = async (nameOfBusiness) => {
      const [rows] = await pool.query(selectQuery, [nameOfBusiness]);
      if (rows.length === 0) {
        await pool.query(insertQuery, [
          businessName,
          nameOfBusiness,
          ownerId,
          createdDate || new Date(),
          plan,
          planExpiresAt,
        ]);
        return { Message: "Success", data: "Business Created" };
      }
      const { BusinessID } = rows[0];
      newBusinessName = `${cleanBusinessName}_${BusinessID}`;
      return registerMainBusinessName(newBusinessName);
    };

    await registerMainBusinessName(newBusinessName);

    return {
      Message: "Success",
      data: "Business created successfully",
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
  try {
    const checkQuery = `SELECT * FROM usersTable WHERE phoneNumber = ?`;
    const [rows] = await pool.query(checkQuery, [registerPhone]);

    if (rows.length > 0) {
      return {
        Error: "This phone number is registered before.",
        Message: "Error",
      };
    }

    const uniqueId = uuidv4();
    const salt = bcrypt.genSaltSync();
    const encryptedPassword = bcrypt.hashSync(registerPassword, salt);
    const insertQuery = `INSERT INTO usersTable (uniqueId, employeeName, phoneNumber) VALUES (?, ?, ?)`;
    const [result] = await pool.query(insertQuery, [
      uniqueId,
      fullName,
      registerPhone,
    ]);
    if (result.affectedRows <= 0) {
      return {
        Message: "Error",
        Error: "Data is not inserted successfully.",
      };
    }

    const insertedId = result.insertId;
    const token = JWT.sign({ userID: insertedId }, process.env.tokenKey);
    const [credentialRows] = await pool.query(
      `INSERT INTO userCredential (userId, uniqueId, password) VALUES (?, ?, ?)`,
      [insertedId, uniqueId, encryptedPassword]
    );
    if (credentialRows.affectedRows > 0) {
      return {
        Message: "Success",
        data: "Data is inserted successfully.",
        token,
      };
    }
    await pool.query(`DELETE FROM usersTable WHERE userId = ?`, [insertedId]);
    return {
      Message: "Error",
      Error: "Data is not inserted successfully.",
    };
  } catch (error) {
    console.error("insertIntoUserTable error:", error);
    return { Message: "Error", Error: "An error occurred." };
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
      [businessId]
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
