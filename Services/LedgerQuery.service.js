const { pool } = require("../Config/db.config");
const {
  asNumber,
  dateKey,
  getBusinessLedgerRows,
  getLedgerRowById,
  LEDGER_SELECT,
} = require("./Ledger.service");

const creditSaleLabels = ["on credit", "credit", "credit paied", "credit paid"];
const debtPurchaseLabels = ["on debt", "debt", "on credit", "credit"];

const isCreditSaleRow = (row) =>
  asNumber(row?.creditsalesQty) > 0 ||
  creditSaleLabels.includes(
    String(row?.salesTypeValues || "")
      .trim()
      .toLowerCase(),
  );

const isDebtPurchaseRow = (row) =>
  debtPurchaseLabels.includes(
    String(row?.purchasePaymentType || "")
      .trim()
      .toLowerCase(),
  ) ||
  (row?.debtDueDate &&
    dateKey(row.debtDueDate) !== "" &&
    dateKey(row.debtDueDate) !== "1900-01-01");

// Rows come from getBusinessLedgerRows (sales and purchase rows in one
// shape). Add direction, payment type, amount, and readable names.
const classifyTransaction = (row) => {
  const purchaseQty = asNumber(row?.purchaseQty);
  const cashSalesQty = asNumber(row?.salesQty);
  const creditSalesQty = asNumber(row?.creditsalesQty);
  const salesQty = cashSalesQty + creditSalesQty;

  let transactionType = "unknown";
  if (purchaseQty > 0 && salesQty > 0) transactionType = "both";
  else if (purchaseQty > 0) transactionType = "purchase";
  else if (salesQty > 0) transactionType = "sales";
  else if (row?.sourceType === "purchase") transactionType = "purchase";
  else if (row?.sourceType === "sales") transactionType = "sales";

  const creditSale = isCreditSaleRow(row);
  const debtPurchase = isDebtPurchaseRow(row);
  const paymentType =
    transactionType === "purchase"
      ? debtPurchase
        ? "debt"
        : "cash"
      : transactionType === "sales"
        ? creditSale
          ? "credit"
          : "cash"
        : creditSale || debtPurchase
          ? "credit"
          : "cash";

  const unitCost = asNumber(row?.unitCost);
  const unitPrice = asNumber(row?.unitPrice);
  const displayQty = transactionType === "purchase" ? purchaseQty : salesQty;
  const amount =
    transactionType === "purchase"
      ? purchaseQty * unitCost
      : transactionType === "sales"
        ? salesQty * unitPrice
        : 0;

  return {
    ...row,
    transactionId: row.dailySalesId,
    transactionType,
    paymentType,
    qty: displayQty,
    displayQty,
    unitPrice: transactionType === "purchase" ? unitCost : unitPrice,
    amount,
    transactionDate: row.registeredTimeDaily,
    registeredBy: row.employeeName || row.userName || row.registeredBy || null,
  };
};

const listLedger = async (query) => {
  try {
    const {
      businessId,
      transactionType = "all",
      paymentType = "all",
      productId,
      mainProductId,
      fromDate,
      toDate,
      search,
      page = 1,
      limit = 10,
    } = query;

    const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 100);
    const safePage = Math.min(Math.max(Number(page) || 1, 1), 100000);
    const offset = (safePage - 1) * safeLimit;

    // Filter, count, sum, and paginate in SQL over the unified ledger. This
    // keeps the endpoint fast when a business has many years of rows.
    const outerConditions = ["1 = 1"];
    const outerValues = [];
    if (fromDate) {
      outerConditions.push("l.registeredTimeDaily >= ?");
      outerValues.push(String(fromDate).slice(0, 10));
    }
    if (toDate) {
      outerConditions.push("l.registeredTimeDaily <= ?");
      outerValues.push(String(toDate).slice(0, 10));
    }
    if (productId) {
      outerConditions.push("l.ProductId = ?");
      outerValues.push(productId);
    }
    if (mainProductId) {
      outerConditions.push("l.mainProductId = ?");
      outerValues.push(mainProductId);
    }
    if (search) {
      outerConditions.push("l.productName LIKE ?");
      outerValues.push(`%${search}%`);
    }
    if (["sales", "sale", "sell"].includes(transactionType)) {
      outerConditions.push("l.sourceType = 'sales'");
    } else if (["purchase", "purchases", "buy"].includes(transactionType)) {
      outerConditions.push("l.sourceType = 'purchase'");
    }
    const creditExpr = `(COALESCE(l.creditsalesQty,0) > 0
      OR LOWER(COALESCE(l.salesTypeValues,'')) IN ('on credit','credit','credit paied','credit paid'))`;
    const debtExpr = `(LOWER(COALESCE(l.purchasePaymentType,'')) IN ('on debt','debt','on credit','credit')
      OR (l.debtDueDate IS NOT NULL AND l.debtDueDate <> '1900-01-01'))`;
    if (paymentType === "credit") outerConditions.push(creditExpr);
    else if (paymentType === "debt") outerConditions.push(debtExpr);
    else if (paymentType === "cash") {
      outerConditions.push(`NOT ${creditExpr} AND NOT ${debtExpr}`);
    }

    const whereSql = `WHERE ${outerConditions.join(" AND ")}`;
    const innerValues = [businessId, businessId];

    const [aggRows] = await pool.query(
      `SELECT COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN l.sourceType = 'sales'
           THEN (COALESCE(l.salesQty,0) + COALESCE(l.creditsalesQty,0)) * l.unitPrice
           ELSE 0 END), 0) AS salesAmount,
         COALESCE(SUM(CASE WHEN l.sourceType = 'purchase'
           THEN l.purchaseQty * l.unitCost
           ELSE 0 END), 0) AS purchaseAmount
       FROM (${LEDGER_SELECT}) AS l ${whereSql}`,
      [...innerValues, ...outerValues],
    );
    const total = Number(aggRows?.[0]?.total || 0);
    const salesAmount = Number(aggRows?.[0]?.salesAmount || 0);
    const purchaseAmount = Number(aggRows?.[0]?.purchaseAmount || 0);

    const [rows] = await pool.query(
      `SELECT l.* FROM (${LEDGER_SELECT}) AS l ${whereSql}
       ORDER BY l.registeredTimeDaily DESC, l.dailySalesId DESC
       LIMIT ? OFFSET ?`,
      [...innerValues, ...outerValues, safeLimit, offset],
    );

    return {
      Message: "Success",
      data: rows.map(classifyTransaction),
      total,
      page: safePage,
      limit: safeLimit,
      summary: { salesAmount, purchaseAmount },
    };
  } catch (error) {
    console.log("error in listLedger", error);
    return { Message: "Error", Error: error.message };
  }
};

const getLedgerRecord = async (id, businessId) => {
  try {
    const row = await getLedgerRowById(pool, id);
    if (!row || String(row.businessId) !== String(businessId)) {
      return { Message: "Error", Error: "transaction not found" };
    }
    const ledger = await getBusinessLedgerRows(pool, businessId);
    const match = ledger.find(
      (item) => Number(item.dailySalesId) === Number(id),
    );
    if (match) row.inventoryItem = match.inventoryItem;
    return { Message: "Success", data: classifyTransaction(row) };
  } catch (error) {
    console.log("error in getLedgerRecord", error);
    return { Message: "Error", Error: error.message };
  }
};

module.exports = {
  listLedger,
  getLedgerRecord,
  classifyTransaction,
  isCreditSaleRow,
  isDebtPurchaseRow,
};
