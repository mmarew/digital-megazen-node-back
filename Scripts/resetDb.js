#!/usr/bin/env node
// Development helper: drop the whole database and rebuild the clean schema.
// ALL DATA IS DELETED. Refuses to run in production.
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const mysql2 = require("mysql2/promise");
const Config = require("../Config/app.config");

const run = async () => {
  if (Config.IS_PRODUCTION) {
    console.error("Refusing to reset the database in production.");
    process.exit(1);
  }
  const database = process.env.database;
  if (!database) {
    console.error("Database name is not configured (env `database`).");
    process.exit(1);
  }
  const safeName = database.replace(/`/g, "``");
  const connection = await mysql2.createConnection({
    host: process.env.host,
    port: Number(process.env.dbPort) || 3306,
    user: process.env.user,
    password: process.env.password,
  });
  try {
    await connection.query(`DROP DATABASE IF EXISTS \`${safeName}\``);
    await connection.query(
      `CREATE DATABASE \`${safeName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await connection.end();
  }

  const { createBasicTables } = require("../Database");
  await createBasicTables();
  const { pool } = require("../Config/db.config");
  const [rows] = await pool.query("SHOW TABLES");
  console.log(`Reset database "${database}". Tables: ${rows.length}`);
  for (const row of rows) console.log(`- ${Object.values(row)[0]}`);
  await pool.end();
};

run().catch((error) => {
  console.error("Database reset failed:", error.message);
  process.exit(1);
});
