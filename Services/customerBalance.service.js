const { v4: uuidv4 } = require("uuid");
const { pool } = require("../Config/db.config");
const { AppError } = require("../Utility/AppError");
const { balancePublic } = require("../Utils/publicIds");

const getBalanceForUpdate = async (conn, customerId) => {
  // Lock the customer row first so all ledger writes for one customer run in order.
  await conn.query(`SELECT userId FROM usersTable WHERE userId = ? FOR UPDATE`, [customerId]);
  const [[row]] = await conn.query(
    `SELECT netBalance FROM customerBalance WHERE customerId = ?
     ORDER BY balanceId DESC LIMIT 1`,
    [customerId]
  );
  return row ? Number(row.netBalance) : 0;
};

const getCurrentBalance = async (executor, customerId) => {
  const [[row]] = await executor.query(
    `SELECT netBalance FROM customerBalance WHERE customerId = ?
     ORDER BY balanceId DESC LIMIT 1`,
    [customerId]
  );
  return row ? Number(row.netBalance) : 0;
};

// Append one ledger row. Caller must own the transaction and have locked the
// customer row through getBalanceForUpdate.
const appendLedger = async (conn, {
  customerId,
  transactionType,
  transactionUniqueId,
  adjustmentType = "creation",
  amount,
  note = null,
  createdBy = null,
}) => {
  const current = await getBalanceForUpdate(conn, customerId);
  const change = Math.round(Number(amount) * 100);
  if (!Number.isFinite(change) || change === 0) {
    throw new AppError("Ledger amount must be a non-zero number.", AppError.BAD_REQUEST);
  }
  const next = Math.round((current * 100 + change)) / 100;
  if (next < 0) {
    throw new AppError({ message: "Not enough balance.", code: "INSUFFICIENT_BALANCE" }, 402);
  }
  const uniqueId = uuidv4();
  await conn.query(
    `INSERT INTO customerBalance
      (uniqueId, customerId, transactionType, transactionUniqueId, adjustmentType,
       amount, netBalance, note, createdBy, createdAt)
     VALUES (?,?,?,?,?,?,?,?,?,NOW())`,
    [
      uniqueId, customerId, transactionType, transactionUniqueId, adjustmentType,
      change / 100, next, note, createdBy,
    ]
  );
  return { balanceUniqueId: uniqueId, amount: change / 100, netBalance: next };
};

const getBalanceRow = async (executor, uniqueId) => {
  const [[row]] = await executor.query(
    `SELECT cb.*, u.uniqueId AS customerUniqueId, cu.uniqueId AS createdByUniqueId
     FROM customerBalance cb
     JOIN usersTable u ON u.userId = cb.customerId
     LEFT JOIN usersTable cu ON cu.userId = cb.createdBy
     WHERE cb.uniqueId = ? LIMIT 1`,
    [uniqueId]
  );
  return row ? balancePublic(row) : null;
};

const getMyWallet = async (userId, query = {}) => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 20;
  const offset = (page - 1) * limit;
  const [users] = await pool.query(
    `SELECT userId, uniqueId FROM usersTable WHERE userId = ? LIMIT 1`,
    [userId]
  );
  if (users.length === 0) throw new AppError("User not found.", AppError.NOT_FOUND);
  const customer = users[0];
  const balance = await getCurrentBalance(pool, customer.userId);
  const [[countRow]] = await pool.query(
    `SELECT COUNT(*) AS total FROM customerBalance WHERE customerId = ?`,
    [customer.userId]
  );
  const [rows] = await pool.query(
    `SELECT cb.*, u.uniqueId AS customerUniqueId, cu.uniqueId AS createdByUniqueId
     FROM customerBalance cb
     JOIN usersTable u ON u.userId = cb.customerId
     LEFT JOIN usersTable cu ON cu.userId = cb.createdBy
     WHERE cb.customerId = ?
     ORDER BY cb.balanceId DESC LIMIT ? OFFSET ?`,
    [customer.userId, limit, offset]
  );
  const total = Number(countRow.total) || 0;
  return {
    data: {
      customerUniqueId: customer.uniqueId,
      balance,
      currency: "ETB",
      ledger: rows.map(balancePublic),
    },
    pagination: {
      currentPage: page,
      limit,
      totalItems: total,
      totalPages: Math.ceil(total / limit) || 0,
    },
  };
};

const adminAdjust = async (actor, body) => {
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount === 0) {
    throw new AppError("amount must be a non-zero number.", AppError.BAD_REQUEST);
  }
  if (!String(body.reason || "").trim()) {
    throw new AppError("reason is required.", AppError.BAD_REQUEST);
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [users] = await conn.query(
      `SELECT userId, uniqueId FROM usersTable WHERE uniqueId = ? LIMIT 1 FOR UPDATE`,
      [body.customerUniqueId]
    );
    if (users.length === 0) throw new AppError("Customer not found.", AppError.NOT_FOUND);
    const customer = users[0];
    const adjustmentUniqueId = uuidv4();
    const entry = await appendLedger(conn, {
      customerId: customer.userId,
      transactionType: "Adjustment",
      transactionUniqueId: adjustmentUniqueId,
      adjustmentType: "adjustment",
      amount,
      note: String(body.reason).trim(),
      createdBy: actor.userId,
    });
    await conn.commit();
    return {
      data: {
        ...entry,
        customerUniqueId: customer.uniqueId,
        adjustmentUniqueId,
      },
    };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

module.exports = {
  getBalanceForUpdate,
  getCurrentBalance,
  appendLedger,
  getBalanceRow,
  getMyWallet,
  adminAdjust,
};
