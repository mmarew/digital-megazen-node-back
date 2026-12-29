const { pool } = require("../Config/db.config");
const {
  asNumber,
  dateKey,
  insertSale,
  syncSaleBalance,
  saleInventoryExpr,
  productBelongsToBusiness,
} = require("./Ledger.service");

const CREDIT_LABELS = ["on credit", "credit", "credit paied", "credit paid"];

const isCreditSale = (row) =>
  asNumber(row.creditQty) > 0 ||
  CREDIT_LABELS.includes(String(row.salesTypeValues || "").trim().toLowerCase());

const archiveReplacer = (key, value) => {
  if (value instanceof Date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`;
  }
  return value;
};

const shapeSale = (row) => {
  const paymentType = isCreditSale(row) ? "credit" : "cash";
  const qty = asNumber(row.cashQty) + asNumber(row.creditQty);
  return {
    ...row,
    saleId: Number(row.saleId),
    transactionId: Number(row.saleId),
    transactionType: "sales",
    paymentType,
    qty,
    unitPrice: asNumber(row.unitPrice),
    amount: qty * asNumber(row.unitPrice),
    registeredBy: row.employeeName || row.userName || row.registeredBy || null,
  };
};

const listSales = async (query) => {
  try {
    const {
      businessId,
      saleId,
      productId,
      mainProductId,
      fromDate,
      toDate,
      paymentType = "all",
      search,
      page = 1,
      limit = 10,
    } = query;

    const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 100);
    const safePage = Math.min(Math.max(Number(page) || 1, 1), 100000);
    const offset = (safePage - 1) * safeLimit;

    const conditions = ["s.businessId = ?"];
    const values = [businessId];
    if (saleId) {
      conditions.push("s.saleId = ?");
      values.push(saleId);
    }
    if (productId) {
      conditions.push("s.ProductId = ?");
      values.push(productId);
    }
    if (mainProductId) {
      conditions.push("s.mainProductId = ?");
      values.push(mainProductId);
    }
    if (fromDate) {
      conditions.push("s.registeredTimeDaily >= ?");
      values.push(String(fromDate).slice(0, 10));
    }
    if (toDate) {
      conditions.push("s.registeredTimeDaily <= ?");
      values.push(String(toDate).slice(0, 10));
    }
    if (search) {
      conditions.push("bp.productName LIKE ?");
      values.push(`%${search}%`);
    }
    const creditExpr = `(s.creditQty > 0 OR LOWER(COALESCE(s.salesTypeValues,'')) IN ('on credit','credit','credit paied','credit paid'))`;
    if (paymentType === "credit") conditions.push(creditExpr);
    else if (paymentType === "cash") conditions.push(`NOT ${creditExpr}`);

    const fromSql = `FROM salesTransaction s
      JOIN products bp ON bp.ProductId = s.ProductId
      LEFT JOIN usersTable ut ON ut.userId = s.registeredBy
      WHERE ${conditions.join(" AND ")}`;

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total,
         COALESCE(SUM((s.cashQty + s.creditQty) * s.unitPrice), 0) AS totalAmount,
         COALESCE(SUM(s.cashQty + s.creditQty), 0) AS totalQty
       ${fromSql}`,
      values
    );
    const total = Number(countRows?.[0]?.total || 0);
    const totalAmount = Number(countRows?.[0]?.totalAmount || 0);
    const totalQty = Number(countRows?.[0]?.totalQty || 0);

    const [rows] = await pool.query(
      `SELECT s.*, bp.productName, bp.productsUnitPrice, bp.productsUnitCost,
         ut.employeeName, ut.userName,
         ${saleInventoryExpr} AS inventoryItem
       ${fromSql}
       ORDER BY s.registeredTimeDaily DESC, s.saleId DESC
       LIMIT ? OFFSET ?`,
      [...values, safeLimit, offset]
    );

    return {
      Message: "Success",
      data: rows.map((row) => ({
        ...shapeSale(row),
        inventoryItem: asNumber(row.inventoryItem),
      })),
      total,
      page: safePage,
      limit: safeLimit,
      summary: { totalAmount, totalQty },
    };
  } catch (error) {
    console.log("error in listSales", error);
    return { Message: "Error", Error: error.message };
  }
};

const getSaleById = async (id, businessId) => {
  try {
    const [rows] = await pool.query(
      `SELECT s.*, bp.productName, bp.productsUnitPrice, bp.productsUnitCost,
         ut.employeeName, ut.userName,
         ${saleInventoryExpr} AS inventoryItem
       FROM salesTransaction s
       JOIN products bp ON bp.ProductId = s.ProductId
       LEFT JOIN usersTable ut ON ut.userId = s.registeredBy
       WHERE s.saleId = ? AND s.businessId = ? LIMIT 1`,
      [id, businessId]
    );
    if (rows.length === 0) {
      return { Message: "Error", Error: "sale not found" };
    }
    const shaped = shapeSale(rows[0]);
    shaped.inventoryItem = asNumber(rows[0].inventoryItem);
    return { Message: "Success", data: shaped };
  } catch (error) {
    console.log("error in getSaleById", error);
    return { Message: "Error", Error: error.message };
  }
};

const createSale = async (data) => {
  const conn = await pool.getConnection();
  try {
    if (
      asNumber(data.cashQty) + asNumber(data.creditQty) <= 0 &&
      asNumber(data.brokenQty) <= 0
    ) {
      return {
        Message: "Error",
        Error: "cashQty or creditQty must be greater than 0",
      };
    }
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
    const qty = asNumber(data.cashQty) + asNumber(data.creditQty);
    const allowNegative =
      data.allowNegativeStock === true || data.allowNegativeStock === "true";
    if (!allowNegative && qty > 0) {
      const productKey = data.mainProductId ?? data.ProductId;
      const [stockRows] = await conn.query(
        `SELECT COALESCE(SUM(qtyChange), 0) AS stock FROM productBalance
         WHERE businessId = ? AND COALESCE(mainProductId, ProductId) = ?`,
        [data.businessId, productKey]
      );
      const available = asNumber(stockRows?.[0]?.stock);
      if (qty > available) {
        await conn.rollback();
        return {
          Message: "Error",
          Error: `Not enough stock. Available: ${available}, requested: ${qty}. Buy stock first or confirm to sell with negative stock.`,
        };
      }
    }
    const saleId = await insertSale(conn, data);
    await conn.commit();
    return getSaleById(saleId, data.businessId);
  } catch (error) {
    await conn.rollback();
    console.log("error in createSale", error);
    return { Message: "Error", Error: error.message };
  } finally {
    conn.release();
  }
};

const SALE_EDITABLE = [
  "ProductId",
  "mainProductId",
  "registeredTimeDaily",
  "cashQty",
  "creditQty",
  "brokenQty",
  "unitPrice",
  "salesTypeValues",
  "creditPaymentDate",
  "Description",
  "itemDetailInfo",
  "attachedFilesName",
];

const ensureSaleEditable = async (conn, sale) => {
  if (!sale?.invoiceId) return null;
  const [invRows] = await conn.query(
    `SELECT status FROM eirms_invoices WHERE invoiceId = ? LIMIT 1`,
    [sale.invoiceId]
  );
  if (invRows.length > 0 && invRows[0].status === "A") {
    return "Cannot modify or delete a fiscalized MOR invoice sale. Cancel the EIRMS invoice or issue a Credit Note instead.";
  }
  return null;
};

const updateSale = async (id, businessId, data) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.query(
      `SELECT * FROM salesTransaction WHERE saleId = ? AND businessId = ? LIMIT 1 FOR UPDATE`,
      [id, businessId]
    );
    if (existing.length === 0) {
      await conn.rollback();
      return { Message: "Error", Error: "sale not found" };
    }
    const fiscalError = await ensureSaleEditable(conn, existing[0]);
    if (fiscalError) {
      await conn.rollback();
      return { Message: "Error", Error: fiscalError };
    }
    const nextProductId = data.ProductId ?? existing[0].ProductId;
    const nextMainProductId =
      data.mainProductId !== undefined ? data.mainProductId : existing[0].mainProductId;
    const productOk = await productBelongsToBusiness(conn, nextProductId, businessId);
    const mainProductOk =
      nextMainProductId === null ||
      nextMainProductId === "" ||
      (await productBelongsToBusiness(conn, nextMainProductId, businessId));
    if (!productOk || !mainProductOk) {
      await conn.rollback();
      return { Message: "Error", Error: "product not found in this business" };
    }
    const setClauses = [];
    const values = [];
    for (const field of SALE_EDITABLE) {
      if (data[field] !== undefined && data[field] !== null && data[field] !== "") {
        setClauses.push(`${field} = ?`);
        values.push(
          field === "registeredTimeDaily"
            ? dateKey(data[field])
            : data[field]
        );
      }
    }
    if (setClauses.length > 0) {
      await conn.query(
        `UPDATE salesTransaction SET ${setClauses.join(", ")} WHERE saleId = ? AND businessId = ?`,
        [...values, id, businessId]
      );
      await syncSaleBalance(conn, id);
    }
    await conn.commit();
    return getSaleById(id, businessId);
  } catch (error) {
    await conn.rollback();
    console.log("error in updateSale", error);
    return { Message: "Error", Error: error.message };
  } finally {
    conn.release();
  }
};

const deleteSale = async (id, businessId, deletedBy = null) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.query(
      `SELECT * FROM salesTransaction WHERE saleId = ? AND businessId = ? LIMIT 1`,
      [id, businessId]
    );
    if (existing.length === 0) {
      await conn.rollback();
      return { Message: "Error", Error: "sale not found" };
    }
    const fiscalError = await ensureSaleEditable(conn, existing[0]);
    if (fiscalError) {
      await conn.rollback();
      return { Message: "Error", Error: fiscalError };
    }
    const [balanceRows] = await conn.query(
      `SELECT * FROM productBalance WHERE sourceId = ? AND sourceType IN ('sale','broken')`,
      [id]
    );
    // Keep a copy so a wrong delete can be restored.
    await conn.query(
      `INSERT INTO ledgerArchive (businessId, sourceType, sourceId, payload, deletedBy, deletedAt)
       VALUES (?, 'sale', ?, ?, ?, NOW())`,
      [
        businessId,
        id,
        JSON.stringify({ row: existing[0], balanceRows }, archiveReplacer),
        deletedBy,
      ]
    );
    await conn.query(
      `DELETE FROM salesTransaction WHERE saleId = ? AND businessId = ?`,
      [id, businessId]
    );
    await conn.query(
      `DELETE FROM productBalance WHERE sourceId = ? AND sourceType IN ('sale','broken')`,
      [id]
    );
    await conn.commit();
    return { Message: "Success", data: "deleted" };
  } catch (error) {
    await conn.rollback();
    console.log("error in deleteSale", error);
    return { Message: "Error", Error: error.message };
  } finally {
    conn.release();
  }
};

module.exports = { listSales, getSaleById, createSale, updateSale, deleteSale, shapeSale };
