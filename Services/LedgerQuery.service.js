const { pool } = require("../Config/db.config");
const {
  asNumber,
  dateKey,
  getBusinessLedgerRows,
  getLedgerRowById,
} = require("./Ledger.service");

const creditSaleLabels = ["on credit", "credit", "credit paied", "credit paid"];
const debtPurchaseLabels = ["on debt", "debt", "on credit", "credit"];

const isCreditSaleRow = (row) =>
  asNumber(row?.creditsalesQty) > 0 ||
  creditSaleLabels.includes(
    String(row?.salesTypeValues || "").trim().toLowerCase()
  );

const isDebtPurchaseRow = (row) =>
  debtPurchaseLabels.includes(
    String(row?.purchasePaymentType || "").trim().toLowerCase()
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

    const allRows = await getBusinessLedgerRows(pool, businessId);
    let rows = allRows;

    if (fromDate) {
      const from = String(fromDate).slice(0, 10);
      rows = rows.filter((row) => dateKey(row.registeredTimeDaily) >= from);
    }
    if (toDate) {
      const to = String(toDate).slice(0, 10);
      rows = rows.filter((row) => dateKey(row.registeredTimeDaily) <= to);
    }
    if (productId) {
      rows = rows.filter((row) => String(row.ProductId) === String(productId));
    }
    if (mainProductId) {
      rows = rows.filter(
        (row) => String(row.mainProductId) === String(mainProductId)
      );
    }
    if (search) {
      const needle = String(search).toLowerCase();
      rows = rows.filter((row) =>
        String(row.productName || "")
          .toLowerCase()
          .includes(needle)
      );
    }
    if (["sales", "sale", "sell"].includes(transactionType)) {
      rows = rows.filter((row) => classifyTransaction(row).transactionType === "sales");
    } else if (["purchase", "purchases", "buy"].includes(transactionType)) {
      rows = rows.filter(
        (row) => classifyTransaction(row).transactionType === "purchase"
      );
    }
    if (paymentType === "credit") {
      rows = rows.filter(isCreditSaleRow);
    } else if (paymentType === "debt") {
      rows = rows.filter(isDebtPurchaseRow);
    } else if (paymentType === "cash") {
      rows = rows.filter(
        (row) => !isCreditSaleRow(row) && !isDebtPurchaseRow(row)
      );
    }

    rows.sort((a, b) => {
      const dateCompare = dateKey(b.registeredTimeDaily).localeCompare(
        dateKey(a.registeredTimeDaily)
      );
      if (dateCompare !== 0) return dateCompare;
      return Number(b.dailySalesId) - Number(a.dailySalesId);
    });

    const total = rows.length;
    const pageRows = rows.slice(offset, offset + safeLimit);

    return {
      Message: "Success",
      data: pageRows.map(classifyTransaction),
      total,
      page: safePage,
      limit: safeLimit,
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
    const match = ledger.find((item) => Number(item.dailySalesId) === Number(id));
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
