const mysql2 = require("mysql2/promise");
require("dotenv").config();

const dbConfig = {
  host: process.env.host,
  port: Number(process.env.dbPort) || 3306,
  user: process.env.user,
  password: process.env.password,
  database: process.env.database,
};

const connectionLimit = Math.max(2, Number(process.env.DB_CONNECTION_LIMIT) || 20);

let pool = mysql2.createPool({
  ...dbConfig,
  connectTimeout: 30000, // 30 seconds
  waitForConnections: true, // Queue requests when all connections are busy
  connectionLimit,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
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
    connection = await pool.getConnection();
    const [rows] = await connection.execute(query, values);
    return rows;
  } finally {
    if (connection) {
      connection.release();
    }
  }
};


// Runs fn() while holding a MySQL advisory lock. Only one process or server
// can hold the same lock at a time. Use this for jobs that must not run twice.
const withDbLock = async (lockName, fn, timeoutSeconds = 0) => {
  const lockConnection = await pool.getConnection();
  try {
    const [[row]] = await lockConnection.query(
      "SELECT GET_LOCK(?, ?) AS acquired",
      [String(lockName), Number(timeoutSeconds) || 0]
    );
    if (Number(row.acquired) !== 1) return { locked: false };
    try {
      const value = await fn();
      return { locked: true, value };
    } finally {
      try {
        await lockConnection.query("SELECT RELEASE_LOCK(?)", [String(lockName)]);
      } catch (error) {
        console.error("[db lock] release failed:", error.message);
      }
    }
  } finally {
    lockConnection.release();
  }
};

module.exports = { pool, executeQuery, ensureDatabase, withDbLock, connectionLimit };
