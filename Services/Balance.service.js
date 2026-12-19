const { pool } = require("../Config/db.config");
const {
  asNumber,
  dateKey,
  nextLedgerId,
  rebuildBalances,
  checkBalances,
  productBelongsToBusiness,
} = require("./Ledger.service");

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

// Current stock per active product = sum of all balance movements. Products
// with no movements still show up with stock 0 so screen lists stay complete.
const getStockSummary = async (query) => {
  try {
    const { businessId, productId, mainProductId } = query;
    const conditions = [
      "p.businessId = ?",
      "(p.Status = 'active' OR p.Status IS NULL)",
    ];
    const values = [businessId];
    if (productId) {
      conditions.push("p.ProductId = ?");
      values.push(productId);
    }
    if (mainProductId) {
      conditions.push("p.mainProductId = ?");
      values.push(mainProductId);
    }
    const [rows] = await pool.query(
      `SELECT p.businessId, p.ProductId, p.mainProductId, p.productName,
         p.minimumQty, p.Status,
         COALESCE(SUM(pb.qtyChange), 0) AS stock,
         MAX(pb.movementDate) AS registeredTimeDaily
       FROM products p
       LEFT JOIN productBalance pb
         ON pb.ProductId = p.ProductId AND pb.businessId = p.businessId
       WHERE ${conditions.join(" AND ")}
       GROUP BY p.businessId, p.ProductId, p.mainProductId, p.productName,
         p.minimumQty, p.Status
       ORDER BY p.productName ASC`,
      values
    );
    return {
      Message: "Success",
      data: rows.map((row) => {
        const stock = asNumber(row.stock);
        return {
          ...row,
          stock,
          inventoryItem: stock,
          businessId: row.businessId,
        };
      }),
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
    const productOk = await productBelongsToBusiness(
      conn,
      data.ProductId,
      data.businessId
    );
    const mainProductOk =
      data.mainProductId === undefined ||
      data.mainProductId === null ||
      data.mainProductId === "" ||
      (await productBelongsToBusiness(conn, data.mainProductId, data.businessId));
    if (!productOk || !mainProductOk) {
      await conn.rollback();
      return { Message: "Error", Error: "product not found in this business" };
    }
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
    if (existing[0].sourceType !== "adjustment") {
      return { Message: "Error", Error: "Only manual adjustment rows can be edited" };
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
      `DELETE FROM productBalance WHERE balanceId = ? AND businessId = ? AND sourceType = 'adjustment'`,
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

const checkStock = async (businessId) => {
  try {
    const result = await checkBalances(pool, businessId);
    return { Message: "Success", data: result };
  } catch (error) {
    console.log("error in checkStock", error);
    return { Message: "Error", Error: error.message };
  }
};

// Delete all derived stock movements and build them again from sales and
// purchases. Manual adjustment rows are kept.
const rebuildStock = async (businessId) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await rebuildBalances(conn, businessId);
    await conn.commit();
    return { Message: "Success", data: result };
  } catch (error) {
    await conn.rollback();
    console.log("error in rebuildStock", error);
    return { Message: "Error", Error: error.message };
  } finally {
    conn.release();
  }
};

module.exports = {
  listBalance,
  getBalanceById,
  getStockSummary,
  createAdjustment,
  updateBalance,
  deleteBalance,
  checkStock,
  rebuildStock,
};
