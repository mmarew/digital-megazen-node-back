const { pool } = require("../Config/db.config");
const {
  asNumber,
  dateKey,
  insertPurchase,
  syncPurchaseBalance,
  purchaseInventoryExpr,
  productBelongsToBusiness,
} = require("./Ledger.service");

const DEBT_LABELS = ["on debt", "debt", "on credit", "credit"];

const isDebtPurchase = (row) =>
  DEBT_LABELS.includes(
    String(row.purchasePaymentType || "").trim().toLowerCase()
  ) ||
  (row.debtDueDate &&
    dateKey(row.debtDueDate) !== "" &&
    dateKey(row.debtDueDate) !== "1900-01-01");

const archiveReplacer = (key, value) => {
  if (value instanceof Date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`;
  }
  return value;
};

const shapePurchase = (row) => {
  const paymentType = isDebtPurchase(row) ? "debt" : "cash";
  const qty = asNumber(row.purchaseQty);
  return {
    ...row,
    purchaseId: Number(row.purchaseId),
    transactionId: Number(row.purchaseId),
    transactionType: "purchase",
    paymentType,
    qty,
    unitCost: asNumber(row.unitCost),
    amount: qty * asNumber(row.unitCost),
    registeredBy: row.employeeName || row.userName || row.registeredBy || null,
  };
};

const listPurchases = async (query) => {
  try {
    const {
      businessId,
      purchaseId,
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

    const conditions = ["p.businessId = ?"];
    const values = [businessId];
    if (purchaseId) {
      conditions.push("p.purchaseId = ?");
      values.push(purchaseId);
    }
    if (productId) {
      conditions.push("p.ProductId = ?");
      values.push(productId);
    }
    if (mainProductId) {
      conditions.push("p.mainProductId = ?");
      values.push(mainProductId);
    }
    if (fromDate) {
      conditions.push("p.registeredTimeDaily >= ?");
      values.push(String(fromDate).slice(0, 10));
    }
    if (toDate) {
      conditions.push("p.registeredTimeDaily <= ?");
      values.push(String(toDate).slice(0, 10));
    }
    if (search) {
      conditions.push("bp.productName LIKE ?");
      values.push(`%${search}%`);
    }
    const debtExpr = `(LOWER(COALESCE(p.purchasePaymentType,'')) IN ('on debt','debt','on credit','credit') OR (p.debtDueDate IS NOT NULL AND p.debtDueDate <> '1900-01-01'))`;
    if (paymentType === "debt") conditions.push(debtExpr);
    else if (paymentType === "cash") conditions.push(`NOT ${debtExpr}`);

    const fromSql = `FROM purchaseTransaction p
      JOIN products bp ON bp.ProductId = p.ProductId
      LEFT JOIN usersTable ut ON ut.userId = p.registeredBy
      WHERE ${conditions.join(" AND ")}`;

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total,
         COALESCE(SUM(p.purchaseQty * p.unitCost), 0) AS totalAmount,
         COALESCE(SUM(p.purchaseQty), 0) AS totalQty
       ${fromSql}`,
      values
    );
    const total = Number(countRows?.[0]?.total || 0);
    const totalAmount = Number(countRows?.[0]?.totalAmount || 0);
    const totalQty = Number(countRows?.[0]?.totalQty || 0);

    const [rows] = await pool.query(
      `SELECT p.*, bp.productName, bp.productsUnitPrice, bp.productsUnitCost,
         ut.employeeName, ut.userName,
         ${purchaseInventoryExpr} AS inventoryItem
       ${fromSql}
       ORDER BY p.registeredTimeDaily DESC, p.purchaseId DESC
       LIMIT ? OFFSET ?`,
      [...values, safeLimit, offset]
    );

    return {
      Message: "Success",
      data: rows.map((row) => ({
        ...shapePurchase(row),
        inventoryItem: asNumber(row.inventoryItem),
      })),
      total,
      page: safePage,
      limit: safeLimit,
      summary: { totalAmount, totalQty },
    };
  } catch (error) {
    console.log("error in listPurchases", error);
    return { Message: "Error", Error: error.message };
  }
};

const getPurchaseById = async (id, businessId) => {
  try {
    const [rows] = await pool.query(
      `SELECT p.*, bp.productName, bp.productsUnitPrice, bp.productsUnitCost,
         ut.employeeName, ut.userName,
         ${purchaseInventoryExpr} AS inventoryItem
       FROM purchaseTransaction p
       JOIN products bp ON bp.ProductId = p.ProductId
       LEFT JOIN usersTable ut ON ut.userId = p.registeredBy
       WHERE p.purchaseId = ? AND p.businessId = ? LIMIT 1`,
      [id, businessId]
    );
    if (rows.length === 0) {
      return { Message: "Error", Error: "purchase not found" };
    }
    const shaped = shapePurchase(rows[0]);
    shaped.inventoryItem = asNumber(rows[0].inventoryItem);
    return { Message: "Success", data: shaped };
  } catch (error) {
    console.log("error in getPurchaseById", error);
    return { Message: "Error", Error: error.message };
  }
};

const createPurchase = async (data) => {
  const conn = await pool.getConnection();
  try {
    if (
      asNumber(data.purchaseQty) <= 0 &&
      asNumber(data.brokenQty) <= 0
    ) {
      return {
        Message: "Error",
        Error: "purchaseQty must be greater than 0",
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
    const purchaseId = await insertPurchase(conn, data);
    await conn.commit();
    return getPurchaseById(purchaseId, data.businessId);
  } catch (error) {
    await conn.rollback();
    console.log("error in createPurchase", error);
    return { Message: "Error", Error: error.message };
  } finally {
    conn.release();
  }
};

const PURCHASE_EDITABLE = [
  "ProductId",
  "mainProductId",
  "registeredTimeDaily",
  "purchaseQty",
  "brokenQty",
  "unitCost",
  "purchasePaymentType",
  "debtDueDate",
  "debtStatus",
  "Description",
  "itemDetailInfo",
  "attachedFilesName",
];

const updatePurchase = async (id, businessId, data) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.query(
      `SELECT * FROM purchaseTransaction WHERE purchaseId = ? AND businessId = ? LIMIT 1 FOR UPDATE`,
      [id, businessId]
    );
    if (existing.length === 0) {
      await conn.rollback();
      return { Message: "Error", Error: "purchase not found" };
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
    for (const field of PURCHASE_EDITABLE) {
      if (data[field] !== undefined && data[field] !== null && data[field] !== "") {
        setClauses.push(`${field} = ?`);
        values.push(
          field === "registeredTimeDaily" || field === "debtDueDate"
            ? dateKey(data[field])
            : data[field]
        );
      }
    }
    if (setClauses.length > 0) {
      await conn.query(
        `UPDATE purchaseTransaction SET ${setClauses.join(", ")} WHERE purchaseId = ? AND businessId = ?`,
        [...values, id, businessId]
      );
      await syncPurchaseBalance(conn, id);
    }
    await conn.commit();
    return getPurchaseById(id, businessId);
  } catch (error) {
    await conn.rollback();
    console.log("error in updatePurchase", error);
    return { Message: "Error", Error: error.message };
  } finally {
    conn.release();
  }
};

const deletePurchase = async (id, businessId, deletedBy = null) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.query(
      `SELECT * FROM purchaseTransaction WHERE purchaseId = ? AND businessId = ? LIMIT 1`,
      [id, businessId]
    );
    if (existing.length === 0) {
      await conn.rollback();
      return { Message: "Error", Error: "purchase not found" };
    }
    const [balanceRows] = await conn.query(
      `SELECT * FROM productBalance WHERE sourceId = ? AND sourceType IN ('purchase','broken')`,
      [id]
    );
    await conn.query(
      `INSERT INTO ledgerArchive (businessId, sourceType, sourceId, payload, deletedBy, deletedAt)
       VALUES (?, 'purchase', ?, ?, ?, NOW())`,
      [
        businessId,
        id,
        JSON.stringify({ row: existing[0], balanceRows }, archiveReplacer),
        deletedBy,
      ]
    );
    await conn.query(
      `DELETE FROM purchaseTransaction WHERE purchaseId = ? AND businessId = ?`,
      [id, businessId]
    );
    await conn.query(
      `DELETE FROM productBalance WHERE sourceId = ? AND sourceType IN ('purchase','broken')`,
      [id]
    );
    await conn.commit();
    return { Message: "Success", data: "deleted" };
  } catch (error) {
    await conn.rollback();
    console.log("error in deletePurchase", error);
    return { Message: "Error", Error: error.message };
  } finally {
    conn.release();
  }
};

module.exports = {
  listPurchases,
  getPurchaseById,
  createPurchase,
  updatePurchase,
  deletePurchase,
  shapePurchase,
};
