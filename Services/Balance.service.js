const { pool } = require("../Config/db.config");
const { asNumber, dateKey, nextLedgerId } = require("./Ledger.service");

const listBalance = async (query) => {
  try {
    const {
      businessId,
      productId,
      mainProductId,
      fromDate,
      toDate,
      sourceType = "all",
      page = 1,
      limit = 10,
    } = query;

    const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 100);
    const safePage = Math.min(Math.max(Number(page) || 1, 1), 100000);
    const offset = (safePage - 1) * safeLimit;

    const conditions = ["pb.businessId = ?"];
    const values = [businessId];
    if (productId) {
      conditions.push("pb.ProductId = ?");
      values.push(productId);
    }
    if (mainProductId) {
      conditions.push("pb.mainProductId = ?");
      values.push(mainProductId);
    }
    if (fromDate) {
      conditions.push("pb.movementDate >= ?");
      values.push(String(fromDate).slice(0, 10));
    }
    if (toDate) {
      conditions.push("pb.movementDate <= ?");
      values.push(String(toDate).slice(0, 10));
    }
    if (sourceType && sourceType !== "all") {
      conditions.push("pb.sourceType = ?");
      values.push(sourceType);
    }

    const fromSql = `FROM productBalance pb
      JOIN products bp ON bp.ProductId = pb.ProductId
      LEFT JOIN usersTable ut ON ut.userId = pb.registeredBy
      WHERE ${conditions.join(" AND ")}`;

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total ${fromSql}`,
      values
    );
    const [sumRows] = await pool.query(
      `SELECT COALESCE(SUM(pb.qtyChange), 0) AS totalQtyChange ${fromSql}`,
      values
    );
    const total = Number(countRows?.[0]?.total || 0);

    const [rows] = await pool.query(
      `SELECT pb.*, bp.productName, ut.employeeName, ut.userName
       ${fromSql}
       ORDER BY pb.movementDate DESC, pb.balanceId DESC
       LIMIT ? OFFSET ?`,
      [...values, safeLimit, offset]
    );

    return {
      Message: "Success",
      data: rows.map((row) => ({
        ...row,
        qtyChange: asNumber(row.qtyChange),
        registeredBy:
          row.employeeName || row.userName || row.registeredBy || null,
      })),
      total,
      page: safePage,
      limit: safeLimit,
      summary: { totalQtyChange: asNumber(sumRows?.[0]?.totalQtyChange) },
    };
  } catch (error) {
    console.log("error in listBalance", error);
    return { Message: "Error", Error: error.message };
  }
};

const getBalanceById = async (id, businessId) => {
  try {
    const [rows] = await pool.query(
      `SELECT pb.*, bp.productName, ut.employeeName, ut.userName
       FROM productBalance pb
       JOIN products bp ON bp.ProductId = pb.ProductId
       LEFT JOIN usersTable ut ON ut.userId = pb.registeredBy
       WHERE pb.balanceId = ? AND pb.businessId = ? LIMIT 1`,
      [id, businessId]
    );
    if (rows.length === 0) {
      return { Message: "Error", Error: "balance row not found" };
    }
    return { Message: "Success", data: rows[0] };
  } catch (error) {
    console.log("error in getBalanceById", error);
    return { Message: "Error", Error: error.message };
  }
};

// Current stock per product = sum of all balance movements.
const getStockSummary = async (query) => {
  try {
    const { businessId, productId, mainProductId } = query;
    const conditions = ["pb.businessId = ?"];
    const values = [businessId];
    if (productId) {
      conditions.push("pb.ProductId = ?");
      values.push(productId);
    }
    if (mainProductId) {
      conditions.push("pb.mainProductId = ?");
      values.push(mainProductId);
    }
    const [rows] = await pool.query(
      `SELECT pb.businessId, pb.ProductId, pb.mainProductId,
         bp.productName, COALESCE(SUM(pb.qtyChange), 0) AS stock
       FROM productBalance pb
       JOIN products bp ON bp.ProductId = pb.ProductId
       WHERE ${conditions.join(" AND ")}
       GROUP BY pb.businessId, pb.ProductId, pb.mainProductId, bp.productName
       ORDER BY bp.productName ASC`,
      values
    );
    return {
      Message: "Success",
      data: rows.map((row) => ({ ...row, stock: asNumber(row.stock) })),
    };
  } catch (error) {
    console.log("error in getStockSummary", error);
    return { Message: "Error", Error: error.message };
  }
};

// Manual stock adjustment: one movement row. It uses a fresh id from the
// shared sequence as sourceId so it never collides with stock movements
// derived from sales/purchase rows.
const createAdjustment = async (data) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const sourceId = await nextLedgerId(conn);
    const [result] = await conn.query(
      `INSERT INTO productBalance
        (businessId, ProductId, mainProductId, movementDate, sourceType, sourceId, qtyChange, registeredBy, note)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        data.businessId,
        data.ProductId,
        data.mainProductId ?? data.ProductId,
        dateKey(data.movementDate || data.date || new Date()),
        "adjustment",
        sourceId,
        asNumber(data.qtyChange),
        data.userID ?? null,
        data.note || "manual adjustment",
      ]
    );
    await conn.commit();
    return getBalanceById(result.insertId, data.businessId);
  } catch (error) {
    await conn.rollback();
    console.log("error in createAdjustment", error);
    return { Message: "Error", Error: error.message };
  } finally {
    conn.release();
  }
};

const updateBalance = async (id, businessId, data) => {
  try {
    const [existing] = await pool.query(
      `SELECT * FROM productBalance WHERE balanceId = ? AND businessId = ? LIMIT 1`,
      [id, businessId]
    );
    if (existing.length === 0) {
      return { Message: "Error", Error: "balance row not found" };
    }
    const setClauses = [];
    const values = [];
    if (data.qtyChange !== undefined && data.qtyChange !== null && data.qtyChange !== "") {
      setClauses.push("qtyChange = ?");
      values.push(asNumber(data.qtyChange));
    }
    if (data.movementDate) {
      setClauses.push("movementDate = ?");
      values.push(dateKey(data.movementDate));
    }
    if (data.note !== undefined && data.note !== null) {
      setClauses.push("note = ?");
      values.push(data.note);
    }
    if (setClauses.length > 0) {
      await pool.query(
        `UPDATE productBalance SET ${setClauses.join(", ")} WHERE balanceId = ? AND businessId = ?`,
        [...values, id, businessId]
      );
    }
    return getBalanceById(id, businessId);
  } catch (error) {
    console.log("error in updateBalance", error);
    return { Message: "Error", Error: error.message };
  }
};

const deleteBalance = async (id, businessId) => {
  try {
    const [result] = await pool.query(
      `DELETE FROM productBalance WHERE balanceId = ? AND businessId = ?`,
      [id, businessId]
    );
    if (result.affectedRows === 0) {
      return { Message: "Error", Error: "balance row not found" };
    }
    return { Message: "Success", data: "deleted" };
  } catch (error) {
    console.log("error in deleteBalance", error);
    return { Message: "Error", Error: error.message };
  }
};

module.exports = {
  listBalance,
  getBalanceById,
  getStockSummary,
  createAdjustment,
  updateBalance,
  deleteBalance,
};
