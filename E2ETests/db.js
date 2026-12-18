// Direct DB access — ONLY used for cleanup of test rows (never to fabricate
// API results). Mirrors Config/db.config.js env var names.
const mysql2 = require("mysql2/promise");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

let pool;

const getPool = () => {
  if (!pool) {
    pool = mysql2.createPool({
      host: process.env.host,
      port: Number(process.env.dbPort) || 3306,
      user: process.env.user,
      password: process.env.password,
      database: process.env.database,
      connectionLimit: 3,
    });
  }
  return pool;
};

const query = async (sql, values = []) => {
  const [rows] = await getPool().query(sql, values);
  return rows;
};

/**
 * Removes every row this test run created (keyed by the two test phone
 * numbers). Covers tables that deleteUsers/deleteBusiness services miss:
 * userCredential, employeeTable, creditCollection, debtPayment.
 * Safe to call even when nothing exists.
 */
const cleanupTestRows = async (phoneNumbers) => {
  const rows = await query(
    `SELECT userId FROM usersTable WHERE phoneNumber IN (?)`,
    [phoneNumbers]
  );
  const userIds = rows.map((r) => r.userId);
  if (userIds.length === 0) return;

  const businesses = await query(
    `SELECT BusinessID FROM Business WHERE ownerId IN (?)`,
    [userIds]
  );
  const businessIds = businesses.map((b) => b.BusinessID);

  if (businessIds.length > 0) {
    const placeholders = businessIds.map(() => "?").join(",");
    for (const table of [
      "bankDeposits",
      "expenses",
      "costs",
      "products",
      "Transaction",
      "dailyTransaction",
      "productBalance",
      "salesTransaction",
      "purchaseTransaction",
      "creditCollection",
      "debtPayment",
    ]) {
      await query(`DELETE FROM \`${table}\` WHERE businessId IN (${placeholders})`, [
        ...businessIds,
      ]);
    }
    await query(`DELETE FROM Business WHERE ownerId IN (?)`, [userIds]);
  }

  await query(`DELETE FROM employeeTable WHERE employerId IN (?) OR userIdInEmployee IN (?)`, [
    userIds,
    userIds,
  ]);
  await query(`DELETE FROM userCredential WHERE userId IN (?)`, [userIds]);
  await query(`DELETE FROM usersTable WHERE userId IN (?)`, [userIds]);
};

module.exports = { query, cleanupTestRows };
