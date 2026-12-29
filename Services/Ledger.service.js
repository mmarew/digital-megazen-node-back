const { pool } = require("../Config/db.config");

const asNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const dateKey = (value) => {
  if (!value) return "";
  if (value instanceof Date) {
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${value.getFullYear()}-${month}-${day}`;
  }
  return String(value).slice(0, 10);
};

// Every sales/purchase row gets its primary key from this one sequence so an
// id is unique across both tables. Existing code (credits, debts, the web
// client) can keep using one numeric transaction id.
const nextLedgerId = async (db) => {
  const [result] = await db.query("INSERT INTO ledgerSequence () VALUES ()");
  return result.insertId;
};

const insertSale = async (db, data) => {
  const saleId = await nextLedgerId(db);
  await db.query(
    `INSERT INTO salesTransaction
      (saleId, businessId, ProductId, mainProductId, registeredBy, registeredTimeDaily,
       cashQty, creditQty, brokenQty, unitPrice, salesTypeValues, creditPaymentDate,
       Description, itemDetailInfo, attachedFilesName, invoiceId, discount, taxAmount, taxBreakdown)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      saleId,
      data.businessId,
      data.ProductId,
      data.mainProductId ?? data.ProductId,
      data.registeredBy,
      dateKey(data.registeredTimeDaily),
      asNumber(data.cashQty),
      asNumber(data.creditQty),
      asNumber(data.brokenQty),
      asNumber(data.unitPrice),
      data.salesTypeValues || (asNumber(data.creditQty) > 0 ? "On credit" : "On cash"),
      data.creditPaymentDate || null,
      data.Description ?? null,
      data.itemDetailInfo ?? null,
      data.attachedFilesName ?? null,
      data.invoiceId ?? null,
      asNumber(data.discount),
      asNumber(data.taxAmount),
      data.taxBreakdown ? JSON.stringify(data.taxBreakdown) : null,
    ]
  );
  await syncSaleBalance(db, saleId);
  return saleId;
};

const insertPurchase = async (db, data) => {
  const purchaseId = await nextLedgerId(db);
  await db.query(
    `INSERT INTO purchaseTransaction
      (purchaseId, businessId, ProductId, mainProductId, registeredBy, registeredTimeDaily,
       purchaseQty, brokenQty, unitCost, purchasePaymentType, debtDueDate, debtStatus,
       Description, itemDetailInfo, attachedFilesName)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      purchaseId,
      data.businessId,
      data.ProductId,
      data.mainProductId ?? data.ProductId,
      data.registeredBy,
      dateKey(data.registeredTimeDaily),
      asNumber(data.purchaseQty),
      asNumber(data.brokenQty),
      asNumber(data.unitCost),
      data.purchasePaymentType || "On cash",
      data.debtDueDate && dateKey(data.debtDueDate) !== "1900-01-01"
        ? dateKey(data.debtDueDate)
        : null,
      data.debtStatus || "initial",
      data.Description ?? null,
      data.itemDetailInfo ?? null,
      data.attachedFilesName ?? null,
    ]
  );
  await syncPurchaseBalance(db, purchaseId);
  return purchaseId;
};

// Balance rows are derived ledger movements. One source row owns one or two
// movement rows (the stock change plus an optional breakage change).
const syncSaleBalance = async (db, saleId) => {
  await db.query(
    `DELETE FROM productBalance WHERE sourceId = ? AND sourceType IN ('sale','broken')`,
    [saleId]
  );
  const [rows] = await db.query(
    `SELECT * FROM salesTransaction WHERE saleId = ?`,
    [saleId]
  );
  if (rows.length === 0) return;
  const sale = rows[0];
  const qty = asNumber(sale.cashQty) + asNumber(sale.creditQty);
  const mainKey = sale.mainProductId ?? sale.ProductId;
  if (qty > 0) {
    await db.query(
      `INSERT INTO productBalance
        (businessId, ProductId, mainProductId, movementDate, sourceType, sourceId, qtyChange, registeredBy, note)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        sale.businessId,
        sale.ProductId,
        mainKey,
        dateKey(sale.registeredTimeDaily),
        "sale",
        saleId,
        -qty,
        sale.registeredBy,
        "sale",
      ]
    );
  }
  if (asNumber(sale.brokenQty) > 0) {
    await db.query(
      `INSERT INTO productBalance
        (businessId, ProductId, mainProductId, movementDate, sourceType, sourceId, qtyChange, registeredBy, note)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        sale.businessId,
        sale.ProductId,
        mainKey,
        dateKey(sale.registeredTimeDaily),
        "broken",
        saleId,
        -asNumber(sale.brokenQty),
        sale.registeredBy,
        "broken",
      ]
    );
  }
};

const syncPurchaseBalance = async (db, purchaseId) => {
  await db.query(
    `DELETE FROM productBalance WHERE sourceId = ? AND sourceType IN ('purchase','broken')`,
    [purchaseId]
  );
  const [rows] = await db.query(
    `SELECT * FROM purchaseTransaction WHERE purchaseId = ?`,
    [purchaseId]
  );
  if (rows.length === 0) return;
  const purchase = rows[0];
  const mainKey = purchase.mainProductId ?? purchase.ProductId;
  if (asNumber(purchase.purchaseQty) > 0) {
    await db.query(
      `INSERT INTO productBalance
        (businessId, ProductId, mainProductId, movementDate, sourceType, sourceId, qtyChange, registeredBy, note)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        purchase.businessId,
        purchase.ProductId,
        mainKey,
        dateKey(purchase.registeredTimeDaily),
        "purchase",
        purchaseId,
        asNumber(purchase.purchaseQty),
        purchase.registeredBy,
        "purchase",
      ]
    );
  }
  if (asNumber(purchase.brokenQty) > 0) {
    await db.query(
      `INSERT INTO productBalance
        (businessId, ProductId, mainProductId, movementDate, sourceType, sourceId, qtyChange, registeredBy, note)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        purchase.businessId,
        purchase.ProductId,
        mainKey,
        dateKey(purchase.registeredTimeDaily),
        "broken",
        purchaseId,
        -asNumber(purchase.brokenQty),
        purchase.registeredBy,
        "broken",
      ]
    );
  }
};

// A product belongs to exactly one business. Sales, purchases and balance
// adjustments must only reference products of the same business.
const productBelongsToBusiness = async (db, productId, businessId) => {
  const [rows] = await db.query(
    `SELECT ProductId FROM products WHERE ProductId = ? AND businessId = ? LIMIT 1`,
    [productId, businessId]
  );
  return rows.length > 0;
};

const findSourceType = async (db, id) => {
  const [sales] = await db.query(
    `SELECT saleId FROM salesTransaction WHERE saleId = ? LIMIT 1`,
    [id]
  );
  if (sales.length > 0) return "sale";
  const [purchases] = await db.query(
    `SELECT purchaseId FROM purchaseTransaction WHERE purchaseId = ? LIMIT 1`,
    [id]
  );
  if (purchases.length > 0) return "purchase";
  return null;
};

// Rebuild all balance rows for a business from the two source tables.
const rebuildBalances = async (db, businessId) => {
  // Keep manual adjustment rows; only derived movements are rebuilt.
  await db.query(
    `DELETE FROM productBalance WHERE businessId = ? AND sourceType IN ('sale','purchase','broken')`,
    [businessId]
  );

  const [sales] = await db.query(
    `SELECT * FROM salesTransaction WHERE businessId = ? ORDER BY registeredTimeDaily, saleId`,
    [businessId]
  );
  const [purchases] = await db.query(
    `SELECT * FROM purchaseTransaction WHERE businessId = ? ORDER BY registeredTimeDaily, purchaseId`,
    [businessId]
  );

  const rows = [];
  for (const sale of sales) {
    const qty = asNumber(sale.cashQty) + asNumber(sale.creditQty);
    const mainKey = sale.mainProductId ?? sale.ProductId;
    if (qty > 0) {
      rows.push([
        businessId,
        sale.ProductId,
        mainKey,
        dateKey(sale.registeredTimeDaily),
        "sale",
        sale.saleId,
        -qty,
        sale.registeredBy,
        "sale",
      ]);
    }
    if (asNumber(sale.brokenQty) > 0) {
      rows.push([
        businessId,
        sale.ProductId,
        mainKey,
        dateKey(sale.registeredTimeDaily),
        "broken",
        sale.saleId,
        -asNumber(sale.brokenQty),
        sale.registeredBy,
        "broken",
      ]);
    }
  }
  for (const purchase of purchases) {
    const mainKey = purchase.mainProductId ?? purchase.ProductId;
    if (asNumber(purchase.purchaseQty) > 0) {
      rows.push([
        businessId,
        purchase.ProductId,
        mainKey,
        dateKey(purchase.registeredTimeDaily),
        "purchase",
        purchase.purchaseId,
        asNumber(purchase.purchaseQty),
        purchase.registeredBy,
        "purchase",
      ]);
    }
    if (asNumber(purchase.brokenQty) > 0) {
      rows.push([
        businessId,
        purchase.ProductId,
        mainKey,
        dateKey(purchase.registeredTimeDaily),
        "broken",
        purchase.purchaseId,
        -asNumber(purchase.brokenQty),
        purchase.registeredBy,
        "broken",
      ]);
    }
  }

  for (const values of rows) {
    await db.query(
      `INSERT INTO productBalance
        (businessId, ProductId, mainProductId, movementDate, sourceType, sourceId, qtyChange, registeredBy, note)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      values
    );
  }
  return rows.length;
};

// Add inventoryItem to rows using date + id order, exactly like the old
// single-table running total. `rows` must hold all rows of the business so
// each row gets the same answer regardless of later filtering.
const attachInventory = (rows) => {
  const ordered = [...rows].sort((a, b) => {
    const dateCompare = dateKey(a.registeredTimeDaily).localeCompare(
      dateKey(b.registeredTimeDaily)
    );
    if (dateCompare !== 0) return dateCompare;
    return Number(a.dailySalesId) - Number(b.dailySalesId);
  });
  const running = {};
  for (const row of ordered) {
    const key = String(row.mainProductId ?? row.ProductId);
    const delta =
      asNumber(row.purchaseQty) -
      asNumber(row.salesQty) -
      asNumber(row.creditsalesQty) -
      asNumber(row.brokenQty);
    running[key] = asNumber(running[key]) + delta;
    row.inventoryItem = running[key];
  }
  return rows;
};

// Stock at a row = sum of all balance movements up to that row's date and id.
// This runs inside SQL so lists do not have to load every row of a business.
const saleInventoryExpr = `(SELECT COALESCE(SUM(pb.qtyChange), 0) FROM productBalance pb
    WHERE pb.businessId = s.businessId
      AND pb.mainProductId = COALESCE(s.mainProductId, s.ProductId)
      AND (pb.movementDate < s.registeredTimeDaily
        OR (pb.movementDate = s.registeredTimeDaily AND pb.sourceId <= s.saleId)))`;

const purchaseInventoryExpr = `(SELECT COALESCE(SUM(pb.qtyChange), 0) FROM productBalance pb
    WHERE pb.businessId = p.businessId
      AND pb.mainProductId = COALESCE(p.mainProductId, p.ProductId)
      AND (pb.movementDate < p.registeredTimeDaily
        OR (pb.movementDate = p.registeredTimeDaily AND pb.sourceId <= p.purchaseId)))`;

const LEDGER_SELECT = `
  SELECT
    s.saleId AS dailySalesId,
    s.registeredBy, s.mainProductId, 0 AS purchaseQty, NULL AS debtDueDate,
    NULL AS purchasePaymentType, NULL AS debtStatus,
    s.unitPrice, 0 AS unitCost,
    s.cashQty AS salesQty, s.creditQty AS creditsalesQty,
    s.salesTypeValues, s.creditPaymentDate,
    s.businessId, s.ProductId, s.brokenQty, s.Description,
    s.registeredTimeDaily, s.itemDetailInfo, s.attachedFilesName,
    'sales' AS sourceType,
    bp.productName, bp.productsUnitPrice, bp.productsUnitCost,
    ut.employeeName, ut.userName,
    ${saleInventoryExpr} AS inventoryItem
  FROM salesTransaction s
  JOIN products bp ON bp.ProductId = s.ProductId
  JOIN usersTable ut ON ut.userId = s.registeredBy
  WHERE s.businessId = ?
  UNION ALL
  SELECT
    p.purchaseId AS dailySalesId,
    p.registeredBy, p.mainProductId, p.purchaseQty, p.debtDueDate,
    p.purchasePaymentType, p.debtStatus,
    0 AS unitPrice, p.unitCost,
    0 AS salesQty, 0 AS creditsalesQty,
    NULL AS salesTypeValues, NULL AS creditPaymentDate,
    p.businessId, p.ProductId, p.brokenQty, p.Description,
    p.registeredTimeDaily, p.itemDetailInfo, p.attachedFilesName,
    'purchase' AS sourceType,
    bp.productName, bp.productsUnitPrice, bp.productsUnitCost,
    ut.employeeName, ut.userName,
    ${purchaseInventoryExpr} AS inventoryItem
  FROM purchaseTransaction p
  JOIN products bp ON bp.ProductId = p.ProductId
  JOIN usersTable ut ON ut.userId = p.registeredBy
  WHERE p.businessId = ?`;

// All rows of one business in the old dailyTransaction shape, with stock.
const getBusinessLedgerRows = async (db, businessId) => {
  const [rows] = await db.query(LEDGER_SELECT, [businessId, businessId]);
  return rows.map((row) => ({ ...row, inventoryItem: asNumber(row.inventoryItem) }));
};

// Compare productBalance totals with totals rebuilt from the two source
// tables. Used by the stock check screen.
const checkBalances = async (db, businessId) => {
  const [sales] = await db.query(
    `SELECT * FROM salesTransaction WHERE businessId = ?`,
    [businessId]
  );
  const [purchases] = await db.query(
    `SELECT * FROM purchaseTransaction WHERE businessId = ?`,
    [businessId]
  );
  const expected = {};
  const addExpected = (key, qty) => {
    expected[key] = asNumber(expected[key]) + qty;
  };
  for (const sale of sales) {
    const key = String(sale.mainProductId ?? sale.ProductId);
    addExpected(key, -(asNumber(sale.cashQty) + asNumber(sale.creditQty)));
    addExpected(key, -asNumber(sale.brokenQty));
  }
  for (const purchase of purchases) {
    const key = String(purchase.mainProductId ?? purchase.ProductId);
    addExpected(key, asNumber(purchase.purchaseQty));
    addExpected(key, -asNumber(purchase.brokenQty));
  }
  const [actualRows] = await db.query(
    `SELECT COALESCE(mainProductId, ProductId) AS productKey,
       COALESCE(SUM(qtyChange), 0) AS stock, COUNT(*) AS movements
     FROM productBalance WHERE businessId = ?
     GROUP BY COALESCE(mainProductId, ProductId)`,
    [businessId]
  );
  const actual = {};
  for (const row of actualRows) actual[String(row.productKey)] = row;
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  const mismatches = [];
  for (const key of keys) {
    const expectedStock = asNumber(expected[key]);
    const actualStock = asNumber(actual[key]?.stock);
    if (Math.abs(expectedStock - actualStock) > 1e-6) {
      mismatches.push({
        productKey: key,
        expectedStock,
        actualStock,
        difference: expectedStock - actualStock,
      });
    }
  }
  return { consistent: mismatches.length === 0, mismatches };
};

// One row (sale or purchase) in the old dailyTransaction shape.
const getLedgerRowById = async (db, id) => {
  const [sales] = await db.query(
    `SELECT s.saleId AS dailySalesId, s.registeredBy, s.mainProductId, 0 AS purchaseQty,
       NULL AS debtDueDate, NULL AS purchasePaymentType, NULL AS debtStatus,
       s.unitPrice, 0 AS unitCost, s.cashQty AS salesQty, s.creditQty AS creditsalesQty,
       s.salesTypeValues, s.creditPaymentDate, s.businessId, s.ProductId, s.brokenQty,
       s.Description, s.registeredTimeDaily, s.itemDetailInfo, s.attachedFilesName,
       'sales' AS sourceType, bp.productName
     FROM salesTransaction s
     LEFT JOIN products bp ON bp.ProductId = s.ProductId
     WHERE s.saleId = ? LIMIT 1`,
    [id]
  );
  if (sales.length > 0) return sales[0];
  const [purchases] = await db.query(
    `SELECT p.purchaseId AS dailySalesId, p.registeredBy, p.mainProductId, p.purchaseQty,
       p.debtDueDate, p.purchasePaymentType, p.debtStatus, 0 AS unitPrice, p.unitCost,
       0 AS salesQty, 0 AS creditsalesQty, NULL AS salesTypeValues, NULL AS creditPaymentDate,
       p.businessId, p.ProductId, p.brokenQty, p.Description, p.registeredTimeDaily,
       p.itemDetailInfo, p.attachedFilesName, 'purchase' AS sourceType, bp.productName
     FROM purchaseTransaction p
     LEFT JOIN products bp ON bp.ProductId = p.ProductId
     WHERE p.purchaseId = ? LIMIT 1`,
    [id]
  );
  return purchases.length > 0 ? purchases[0] : null;
};

module.exports = {
  asNumber,
  dateKey,
  LEDGER_SELECT,
  saleInventoryExpr,
  purchaseInventoryExpr,
  checkBalances,
  nextLedgerId,
  insertSale,
  insertPurchase,
  syncSaleBalance,
  syncPurchaseBalance,
  findSourceType,
  productBelongsToBusiness,
  rebuildBalances,
  attachInventory,
  getBusinessLedgerRows,
  getLedgerRowById,
  LEDGER_SELECT,
  // keep pool export usage simple for callers without a transaction
  pool,
};
