const { v4: uuidv4 } = require("uuid");
const { pool } = require("../Config/db.config");
const { AppError } = require("../Utility/AppError");
const { depositPublic } = require("../Utils/publicIds");
const { appendLedger, getCurrentBalance } = require("./customerBalance.service");
const { isUuid } = require("../Utils/uuid");

const DEPOSIT_SELECT = `
  SELECT d.*, u.uniqueId AS customerUniqueId, ru.uniqueId AS reviewedByUniqueId
  FROM customerDeposit d
  JOIN usersTable u ON u.userId = d.customerId
  LEFT JOIN usersTable ru ON ru.userId = d.reviewedBy
`;

const fetchDepositPublic = async (executor, uniqueId) => {
  const [[row]] = await executor.query(
    `${DEPOSIT_SELECT} WHERE d.uniqueId = ? LIMIT 1`,
    [uniqueId]
  );
  return row ? depositPublic(row) : null;
};

const createManualDeposit = async (userId, body, file) => {
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError("amount must be greater than zero.", AppError.BAD_REQUEST);
  }
  const reference = String(body.reference || "").trim();
  if (!reference) throw new AppError("reference is required.", AppError.BAD_REQUEST);
  if (!file) throw new AppError("receipt file is required.", AppError.BAD_REQUEST);
  const [users] = await pool.query(
    `SELECT userId, uniqueId FROM usersTable WHERE userId = ? LIMIT 1`,
    [userId]
  );
  if (users.length === 0) throw new AppError("User not found.", AppError.NOT_FOUND);
  const uniqueId = uuidv4();
  try {
    await pool.query(
      `INSERT INTO customerDeposit
        (uniqueId, customerId, amount, currency, method, provider, status, reference,
         payerPhone, externalTransactionId, receiptFileName, createdBy, createdAt, updatedAt)
       VALUES (?,?,?,?, 'manual', NULL, 'requested', ?, ?, ?, ?, ?, NOW(), NOW())`,
      [
        uniqueId, userId, amount, "ETB", reference,
        body.payerPhone ? String(body.payerPhone).trim() : null,
        reference, file.filename, userId,
      ]
    );
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      throw new AppError("This bank reference is already used.", AppError.CONFLICT);
    }
    throw error;
  }
  return { data: await fetchDepositPublic(pool, uniqueId) };
};

const initiateGatewayDeposit = async (userId, body) => {
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount < 5) {
    throw new AppError("Minimum online deposit is 5 ETB.", AppError.BAD_REQUEST);
  }
  const [users] = await pool.query(
    `SELECT userId, uniqueId, phoneNumber FROM usersTable WHERE userId = ? LIMIT 1`,
    [userId]
  );
  if (users.length === 0) throw new AppError("User not found.", AppError.NOT_FOUND);
  const { generatePaymentUrl } = require("../Utils/SantimPayService");
  const uniqueId = uuidv4();
  const phoneNumber = body.payerPhone || users[0].phoneNumber || "";
  // Gateway call happens before insert so a gateway failure leaves no row.
  const checkoutUrl = await generatePaymentUrl({
    id: uniqueId,
    amount,
    paymentReason: `MegaZen Wallet Deposit - ${amount} ETB`,
    phoneNumber,
  });
  await pool.query(
    `INSERT INTO customerDeposit
      (uniqueId, customerId, amount, currency, method, provider, status, payerPhone,
       checkoutUrl, createdBy, createdAt, updatedAt)
     VALUES (?,?,?,?, 'gateway', 'santimpay', 'PENDING', ?, ?, ?, NOW(), NOW())`,
    [uniqueId, userId, amount, "ETB", body.payerPhone ? String(body.payerPhone).trim() : null,
     checkoutUrl, userId]
  );
  return {
    data: {
      depositUniqueId: uniqueId,
      checkoutUrl,
      amount,
      currency: "ETB",
      status: "PENDING",
    },
  };
};

const listMyDeposits = async (userId, query = {}) => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 20;
  const offset = (page - 1) * limit;
  const where = ["d.customerId = ?"];
  const params = [userId];
  if (query.status) {
    where.push("d.status = ?");
    params.push(query.status);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const [[countRow]] = await pool.query(
    `SELECT COUNT(*) AS total FROM customerDeposit d ${whereSql}`,
    params
  );
  const [rows] = await pool.query(
    `${DEPOSIT_SELECT} ${whereSql} ORDER BY d.createdAt DESC, d.depositId DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const total = Number(countRow.total) || 0;
  return {
    data: rows.map(depositPublic),
    pagination: { currentPage: page, limit, totalItems: total, totalPages: Math.ceil(total / limit) || 0 },
  };
};

const listAllDeposits = async (query = {}) => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 20;
  const offset = (page - 1) * limit;
  const where = [];
  const params = [];
  if (query.status) {
    where.push("d.status = ?");
    params.push(query.status);
  }
  if (query.method) {
    where.push("d.method = ?");
    params.push(query.method);
  }
  if (query.customerUniqueId) {
    where.push("u.uniqueId = ?");
    params.push(query.customerUniqueId);
  }
  if (query.fromDate) {
    where.push("d.createdAt >= ?");
    params.push(`${query.fromDate} 00:00:00`);
  }
  if (query.toDate) {
    where.push("d.createdAt <= ?");
    params.push(`${query.toDate} 23:59:59`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [[countRow]] = await pool.query(
    `SELECT COUNT(*) AS total FROM customerDeposit d
     JOIN usersTable u ON u.userId = d.customerId ${whereSql}`,
    params
  );
  const [rows] = await pool.query(
    `${DEPOSIT_SELECT} ${whereSql} ORDER BY d.createdAt DESC, d.depositId DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const total = Number(countRow.total) || 0;
  return {
    data: rows.map(depositPublic),
    pagination: { currentPage: page, limit, totalItems: total, totalPages: Math.ceil(total / limit) || 0 },
  };
};

const approveDeposit = async (actor, depositUniqueId) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[deposit]] = await conn.query(
      `SELECT * FROM customerDeposit WHERE uniqueId = ? FOR UPDATE`,
      [depositUniqueId]
    );
    if (!deposit) throw new AppError("Deposit not found.", AppError.NOT_FOUND);
    if (deposit.method !== "manual") {
      throw new AppError("Only manual deposits can be approved.", AppError.CONFLICT);
    }
    if (deposit.status !== "requested") {
      throw new AppError("Deposit is already reviewed.", AppError.CONFLICT);
    }
    await conn.query(
      `UPDATE customerDeposit
       SET status='approved', reviewedBy=?, reviewedAt=NOW(), rejectReason=NULL, updatedAt=NOW()
       WHERE depositId=? AND status='requested'`,
      [actor.userId, deposit.depositId]
    );
    await appendLedger(conn, {
      customerId: deposit.customerId,
      transactionType: "Deposit",
      transactionUniqueId: deposit.uniqueId,
      amount: Number(deposit.amount),
      note: "Manual deposit approved",
      createdBy: actor.userId,
    });
    await conn.commit();
    return { data: await fetchDepositPublic(pool, depositUniqueId) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

const rejectDeposit = async (actor, depositUniqueId, reason) => {
  const cleanReason = String(reason || "").trim();
  if (!cleanReason) throw new AppError("reason is required.", AppError.BAD_REQUEST);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[deposit]] = await conn.query(
      `SELECT * FROM customerDeposit WHERE uniqueId = ? FOR UPDATE`,
      [depositUniqueId]
    );
    if (!deposit) throw new AppError("Deposit not found.", AppError.NOT_FOUND);
    if (deposit.method !== "manual") {
      throw new AppError("Only manual deposits can be rejected here.", AppError.CONFLICT);
    }
    if (deposit.status !== "requested") {
      throw new AppError("Deposit is already reviewed.", AppError.CONFLICT);
    }
    await conn.query(
      `UPDATE customerDeposit
       SET status='rejected', reviewedBy=?, reviewedAt=NOW(), rejectReason=?, updatedAt=NOW()
       WHERE depositId=? AND status='requested'`,
      [actor.userId, cleanReason, deposit.depositId]
    );
    await conn.commit();
    return { data: await fetchDepositPublic(pool, depositUniqueId) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

// Applies a verified SantimPay webhook inside one locked transaction.
const settleGatewayDeposit = async ({
  depositUniqueId, externalTransactionId, status, amount, currency,
  message, paymentVia,
}) => {
  if (!isUuid(depositUniqueId)) throw new AppError("Invalid deposit id.", AppError.BAD_REQUEST);
  const normalized = String(status || "").toUpperCase();
  let nextStatus = null;
  if (normalized === "COMPLETED") nextStatus = "COMPLETED";
  else if (["FAILED", "DECLINED", "CANCELLED", "CANCELED", "EXPIRED", "REVERSED"].includes(normalized)) nextStatus = "FAILED";
  else if (normalized === "PENDING") nextStatus = "PENDING";
  if (!nextStatus) {
    return { data: { depositUniqueId, status: null, updated: false, message: "Unrecognized status" } };
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[deposit]] = await conn.query(
      `SELECT * FROM customerDeposit WHERE uniqueId = ? FOR UPDATE`,
      [depositUniqueId]
    );
    if (!deposit) throw new AppError("Deposit not found.", AppError.NOT_FOUND);
    if (deposit.method !== "gateway") {
      await conn.commit();
      return { data: { depositUniqueId, status: deposit.status, updated: false } };
    }
    if (deposit.status === "COMPLETED") {
      if (deposit.externalTransactionId && deposit.externalTransactionId !== externalTransactionId) {
        console.warn("SantimPay webhook reference mismatch on completed deposit", {
          depositUniqueId, stored: deposit.externalTransactionId, incoming: externalTransactionId,
        });
      }
      await conn.commit();
      return { data: { depositUniqueId, status: "COMPLETED", updated: false } };
    }
    if (!["PENDING", "FAILED"].includes(deposit.status)) {
      await conn.commit();
      return { data: { depositUniqueId, status: deposit.status, updated: false } };
    }
    if (nextStatus === "PENDING") {
      await conn.commit();
      return { data: { depositUniqueId, status: deposit.status, updated: false } };
    }
    if (nextStatus === "FAILED" && deposit.status === "FAILED") {
      await conn.commit();
      return { data: { depositUniqueId, status: "FAILED", updated: false } };
    }

    if (nextStatus === "COMPLETED") {
      const providedAmount = amount !== undefined && amount !== null && amount !== "";
      const expectedCents = Math.round(Number(deposit.amount) * 100);
      const receivedCents = Math.round(Number(amount) * 100);
      const amountMatches = providedAmount && Number.isFinite(receivedCents) && expectedCents === receivedCents;
      const currencyMatches = currency === undefined || currency === null ||
        String(currency).trim().toUpperCase() === "ETB";
      if (!amountMatches || !currencyMatches) {
        await conn.query(
          `UPDATE customerDeposit
           SET status='FAILED', externalTransactionId=?, gatewayMessage=?, rejectReason=?,
               paymentMethod=?, updatedAt=NOW()
           WHERE depositId=?`,
          [externalTransactionId, message || null,
           "Payment verification failed: amount or currency mismatch", paymentVia || null, deposit.depositId]
        );
        await conn.commit();
        return { data: { depositUniqueId, status: "FAILED", updated: true, reason: "AMOUNT_MISMATCH" } };
      }

      // Reject a txnId already used by a different deposit.
      const [[usedTxn]] = await conn.query(
        `SELECT depositId FROM customerDeposit
         WHERE externalTransactionId = ? AND depositId <> ? LIMIT 1`,
        [externalTransactionId, deposit.depositId]
      );
      if (usedTxn) throw new AppError("This transaction id is already used.", AppError.CONFLICT);

      await conn.query(
        `UPDATE customerDeposit
         SET status='COMPLETED', externalTransactionId=?, gatewayMessage=?, paymentMethod=?,
             rejectReason=NULL, paidAt=NOW(), updatedAt=NOW()
         WHERE depositId=? AND status IN ('PENDING','FAILED')`,
        [externalTransactionId, message || null, paymentVia || null, deposit.depositId]
      );
      await appendLedger(conn, {
        customerId: deposit.customerId,
        transactionType: "Deposit",
        transactionUniqueId: deposit.uniqueId,
        amount: Number(deposit.amount),
        note: "SantimPay deposit",
        createdBy: deposit.customerId,
      });
      await conn.commit();
      return { data: { depositUniqueId, status: "COMPLETED", updated: true } };
    }

    await conn.query(
      `UPDATE customerDeposit
       SET status='FAILED', externalTransactionId=?, gatewayMessage=?, paymentMethod=?,
           rejectReason=?, updatedAt=NOW()
       WHERE depositId=? AND status IN ('PENDING','FAILED')`,
      [externalTransactionId, message || null, paymentVia || null,
       message || "SantimPay payment failed", deposit.depositId]
    );
    await conn.commit();
    return { data: { depositUniqueId, status: "FAILED", updated: true } };
  } catch (error) {
    await conn.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      throw new AppError("This transaction id is already used.", AppError.CONFLICT);
    }
    throw error;
  } finally {
    conn.release();
  }
};

const handleSantimPayWebhook = async (body, signedToken) => {
  if (!signedToken) throw new AppError("Missing Signed-Token header.", AppError.UNAUTHORIZED);
  const { verifyWebhookToken } = require("../Utils/SantimPayService");
  if (!verifyWebhookToken(signedToken, body)) {
    throw new AppError("Invalid webhook signature.", AppError.UNAUTHORIZED);
  }
  const { txnId, thirdPartyId, Status, amount, totalAmount, currency, paymentVia, message } = body;
  if (!txnId || !thirdPartyId || !Status) {
    throw new AppError("Missing required webhook fields: txnId, thirdPartyId, or Status.", AppError.BAD_REQUEST);
  }
  const grossAmount =
    totalAmount !== undefined && totalAmount !== null && totalAmount !== ""
      ? totalAmount
      : amount;
  return settleGatewayDeposit({
    depositUniqueId: thirdPartyId,
    externalTransactionId: String(txnId),
    status: Status,
    amount: grossAmount,
    currency,
    message,
    paymentVia,
  });
};

module.exports = {
  createManualDeposit,
  initiateGatewayDeposit,
  listMyDeposits,
  listAllDeposits,
  approveDeposit,
  rejectDeposit,
  settleGatewayDeposit,
  handleSantimPayWebhook,
  fetchDepositPublic,
  getCurrentBalance,
};
