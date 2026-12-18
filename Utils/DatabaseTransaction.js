const { pool } = require("../Config/db.config");
const { AsyncLocalStorage } = require("async_hooks");

const transactionContext = new AsyncLocalStorage();

const getConnection = () => transactionContext.getStore();

const execute = async (sql, values) => {
  const connection = getConnection();
  if (connection) return connection.execute(sql, values);
  return pool.execute(sql, values);
};

const executeInTransaction = async (callback) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await transactionContext.run(connection, () => callback());
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

module.exports = { executeInTransaction, execute, getConnection };
