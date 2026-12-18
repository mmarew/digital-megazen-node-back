const mysql2 = require("mysql2/promise");
require("dotenv").config();

const dbConfig = {
  host: process.env.host,
  port: Number(process.env.dbPort) || 3306,
  user: process.env.user,
  password: process.env.password,
  database: process.env.database,
};

let pool = mysql2.createPool({
  ...dbConfig,
  connectTimeout: 30000, // 30 seconds
  waitForConnections: true, // Whether the pool should queue the connection requests when no connections are available
  connectionLimit: 11, // Adjust the connection limit based on your application needs
});

const ensureDatabase = async () => {
  const databaseName = dbConfig.database;
  if (!databaseName) {
    throw new Error("Database name is not configured (env `database`).");
  }
  // Escape backticks in the identifier to safely interpolate the DB name.
  const safeName = databaseName.replace(/`/g, "``");
  const connection = await mysql2.createConnection({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
  });
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${safeName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await connection.end();
  }
};

const executeQuery = async (query, values) => {
  let connection;
  try {
    connection = await pool.getConnection(); // Get a connection from the pool
    const [rows] = await connection.execute(query, values);
    return rows;
  } catch (error) {
    return null;
  } finally {
    if (connection) {
      connection.release(); // Always release the connection back to the pool
    }
  }
};

module.exports = { pool, executeQuery, ensureDatabase };
