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

// Existing databases were created before businessUUID existed. Add it and
// backfill every business so old data is addressable by uuid as well.
const ensureBusinessUuidColumn = async () => {
  const [columns] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Business'
       AND COLUMN_NAME = 'businessUUID'`
  );
  if (columns.length === 0) {
    await pool.query(
      `ALTER TABLE Business ADD COLUMN businessUUID CHAR(36) NULL AFTER BusinessID`
    );
  }
  const [rows] = await pool.query(
    `SELECT BusinessID FROM Business WHERE businessUUID IS NULL OR businessUUID = ''`
  );
  for (const row of rows) {
    await pool.query(`UPDATE Business SET businessUUID = ? WHERE BusinessID = ?`, [
      uuidv4(),
      row.BusinessID,
    ]);
  }
  const [indexes] = await pool.query(
    `SELECT 1 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Business'
       AND INDEX_NAME = 'uniq_business_uuid' LIMIT 1`
  );
  if (indexes.length === 0) {
    await pool.query(
      `ALTER TABLE Business ADD UNIQUE KEY uniq_business_uuid (businessUUID)`
    );
  }
};

const ensureColumn = async (tableName, columnName, definition) => {
  const [columns] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName]
  );
  if (columns.length === 0) {
    await pool.query(`ALTER TABLE \`${tableName}\` ADD COLUMN ${definition}`);
  }
};

// Existing databases may predate EIRMS fiscal columns on products and sales.
const ensureEirmsColumns = async () => {
  const columns = [
    ["products", "itemCode", "itemCode VARCHAR(15) NULL"],
    ["products", "natureOfSupplies", "natureOfSupplies ENUM('goods','services') NOT NULL DEFAULT 'goods'"],
    ["products", "unit", "unit VARCHAR(8) NOT NULL DEFAULT 'PCS'"],
    ["products", "harmonizationCode", "harmonizationCode VARCHAR(8) NULL"],
    ["products", "taxCodes", "taxCodes VARCHAR(100) NOT NULL DEFAULT 'VAT15'"],
    ["salesTransaction", "invoiceId", "invoiceId INT NULL"],
    ["salesTransaction", "discount", "discount DECIMAL(14,2) NOT NULL DEFAULT 0.00"],
    ["salesTransaction", "taxAmount", "taxAmount DECIMAL(14,2) NOT NULL DEFAULT 0.00"],
    ["salesTransaction", "taxBreakdown", "taxBreakdown LONGTEXT NULL"],
  ];
  for (const [table, col, def] of columns) {
    await ensureColumn(table, col, def);
  }
  const [indexes] = await pool.query(
    `SELECT 1 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'salesTransaction'
       AND INDEX_NAME = 'idx_sales_invoice' LIMIT 1`
  );
  if (indexes.length === 0) {
    await pool.query(`ALTER TABLE salesTransaction ADD KEY idx_sales_invoice (invoiceId)`);
  }
};

let createBasicTables = async () => {
  try {
    await ensureDatabase();
    for (const statement of schemaStatements()) {
      await pool.query(statement);
    }
    await ensureBusinessUuidColumn();
    await ensureEirmsColumns();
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
    const insertQuery = `INSERT INTO Business (businessName, uniqueBusinessName, businessUUID, ownerId, createdDate, plan, planExpiresAt) VALUES (?, ?, ?, ?, ?, ?, ?)`;

    const businessUUID = uuidv4();
    const registerMainBusinessName = async (nameOfBusiness) => {
      const [rows] = await executor.query(selectQuery, [nameOfBusiness]);
      if (rows.length === 0) {
        const [result] = await executor.query(insertQuery, [
          businessName,
          nameOfBusiness,
          businessUUID,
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
      businessUUID,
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
