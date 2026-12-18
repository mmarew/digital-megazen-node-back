const { pool } = require("../Config/db.config");
const { isValidDateFormat, DateFormatter } = require("../DateFormatter");
const { getUniqueBusinessName } = require("../Utility/UniqueBusinessName");
const {
  asNumber,
  dateKey,
  insertSale,
  insertPurchase,
  syncSaleBalance,
  syncPurchaseBalance,
  findSourceType,
  getBusinessLedgerRows,
  getLedgerRowById,
} = require("./Ledger.service");

// Accept both "YYYY-MM-DD" and ISO strings such as "2026-12-17T21:00:00.000Z"
// while always storing a plain SQL DATE value.
const sqlDate = (value) => {
  if (value === null || value === undefined || value === "") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return String(value).slice(0, 10);
};

const normalizeTransactionType = (value) => {
  const normalized = String(value || "all").trim().toLowerCase();
  if (["sale", "sell", "sales"].includes(normalized)) return "sales";
  if (["buy", "purchase", "purchases"].includes(normalized)) return "purchase";
  if (["both", "mixed"].includes(normalized)) return "both";
  if (["unknown", "none"].includes(normalized)) return "unknown";
  return "all";
};

const normalizePaymentType = (value) => {
  const normalized = String(value || "all").trim().toLowerCase();
  if (["debt", "on debt"].includes(normalized)) return "debt";
  if (["credit", "on credit"].includes(normalized)) return "credit";
  if (["cash", "on cash"].includes(normalized)) return "cash";
  return "all";
};

const creditSaleLabels = ["on credit", "credit", "credit paied", "credit paid"];
const debtPurchaseLabels = ["on debt", "debt", "on credit", "credit"];

const isCreditSaleRow = (row) =>
  asNumber(row?.creditsalesQty) > 0 ||
  creditSaleLabels.includes(String(row?.salesTypeValues || "").trim().toLowerCase());

const isDebtPurchaseRow = (row) =>
  debtPurchaseLabels.includes(
    String(row?.purchasePaymentType || "").trim().toLowerCase()
  ) ||
  (row?.debtDueDate &&
    dateKey(row.debtDueDate) !== "" &&
    dateKey(row.debtDueDate) !== "1900-01-01");

// Rows from the ledger already belong to one table, but classify them again
// so the response shape stays stable for every client.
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

// One row must not be both a purchase and a sale.
const mixedRowError = ({ purchaseQty, salesQty, creditsalesQty }) => {
  const purchase = asNumber(purchaseQty);
  const sales = asNumber(salesQty) + asNumber(creditsalesQty);
  if (purchase > 0 && sales > 0) {
    return "A single transaction cannot be both a purchase and a sale. Register them separately.";
  }
  return null;
};

// ── Single-item register ────────────────────────────────────────────────────
let registerSinglesalesTransaction = async (body) => {
  try {
    let {
      attachedFilesName,
      debtDueDate,
      Description,
      brokenQty,
      businessId,
      purchaseQty,
      salesQty,
      ProductId,
      selectedDate,
      salesType,
      creditPaymentDate,
      items,
      unitPrice,
      useNewPrice,
      userID,
      newUnitCost,
      useNewCost,
      purchasePaymentType,
    } = body;

    items = typeof items === "string" ? JSON.parse(items) : items || {};
    selectedDate = sqlDate(selectedDate);
    creditPaymentDate = sqlDate(creditPaymentDate);
    debtDueDate = debtDueDate ? sqlDate(debtDueDate) : null;
    if (debtDueDate === "1900-01-01") debtDueDate = null;

    let { productsUnitCost, mainProductId, productsUnitPrice } = items;
    if (useNewCost === "true" || useNewCost === true) {
      productsUnitCost = Number(newUnitCost);
    }
    if (useNewPrice === "true" || useNewPrice === true) {
      items && (items.productsUnitPrice = unitPrice);
    }
    if (useNewPrice === false || useNewPrice === "false") {
      unitPrice = Number(productsUnitPrice);
    }
    if (mainProductId == null) mainProductId = ProductId;

    const salesQtyNum = asNumber(salesQty);
    const purchaseQtyNum = asNumber(purchaseQty);
    const isCredit = salesType === "On credit";
    const mixedError = mixedRowError({
      purchaseQty: purchaseQtyNum,
      salesQty: isCredit ? 0 : salesQtyNum,
      creditsalesQty: isCredit ? salesQtyNum : 0,
    });
    if (mixedError) {
      return { Message: "Error", Error: mixedError };
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      if (purchaseQtyNum > 0) {
        await insertPurchase(conn, {
          businessId,
          ProductId,
          mainProductId,
          registeredBy: userID,
          registeredTimeDaily: selectedDate,
          purchaseQty: purchaseQtyNum,
          brokenQty: asNumber(brokenQty),
          unitCost: productsUnitCost,
          purchasePaymentType: purchasePaymentType || "On cash",
          debtDueDate,
          Description,
          itemDetailInfo: JSON.stringify(items),
          attachedFilesName,
        });
      } else {
        await insertSale(conn, {
          businessId,
          ProductId,
          mainProductId,
          registeredBy: userID,
          registeredTimeDaily: selectedDate,
          cashQty: isCredit ? 0 : salesQtyNum,
          creditQty: isCredit ? salesQtyNum : 0,
          brokenQty: asNumber(brokenQty),
          unitPrice,
          salesTypeValues: salesType || "On cash",
          creditPaymentDate,
          Description,
          itemDetailInfo: JSON.stringify(items),
          attachedFilesName,
        });
      }
      await conn.commit();
      return { Message: "success", data: { data: "success" } };
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.log(" error in registerSinglesalesTransaction", error);
    return { Message: "Error", Error: error.message };
  }
};

// ── Filtered list for the Sales / Purchases / All tables ────────────────────
let getDailyTransaction = async (body) => {
  try {
    let {
      fromDate,
      toDate,
      productId,
      businessId,
      currentDates,
      businessName,
      userID,
      searchTarget = "recent",
      productName,
      limit = 10,
      page = 1,
    } = body;

    businessName = await getUniqueBusinessName(businessId, userID);
    if (businessName == "you are not owner of this business") {
      return { data: "Error", Error: businessName };
    }

    const transactionType = normalizeTransactionType(body.transactionType);
    const paymentType = normalizePaymentType(body.paymentType);
    const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 100);
    const safePage = Math.min(Math.max(Number(page) || 1, 1), 10000);
    const effectiveLimit = searchTarget === "getLastRecord" ? 1 : safeLimit;
    const offset = (safePage - 1) * effectiveLimit;

    const allRows = await getBusinessLedgerRows(pool, businessId);
    const fromOk = isValidDateFormat(fromDate) && isValidDateFormat(toDate);
    let rows = allRows;

    if (
      searchTarget === "recent" ||
      searchTarget === "getLast10records" ||
      searchTarget === "getLastRecord"
    ) {
      // no date filter
    } else if (
      searchTarget === "All Buy Sell and Expences" ||
      searchTarget === "All Buy And Sell only"
    ) {
      if (fromOk) {
        rows = rows.filter((row) => {
          const key = dateKey(row.registeredTimeDaily);
          return (
            key >= DateFormatter(fromDate) && key <= DateFormatter(toDate)
          );
        });
      } else {
        const targetDate = DateFormatter(currentDates);
        rows = rows.filter(
          (row) => dateKey(row.registeredTimeDaily) === targetDate
        );
      }
    } else if (searchTarget === "getSingleTransaction") {
      rows = rows.filter((row) => {
        const key = dateKey(row.registeredTimeDaily);
        if (fromOk) {
          if (key < DateFormatter(fromDate) || key > DateFormatter(toDate)) {
            return false;
          }
          return String(row.productName || "")
            .toLowerCase()
            .includes(String(productName || "").toLowerCase());
        }
        const starts = String(row.productName || "")
          .toLowerCase()
          .startsWith(String(productName || "").toLowerCase());
        return key === DateFormatter(currentDates) && starts;
      });
    } else if (searchTarget === "Single items Buy And Sell") {
      rows = rows.filter((row) => {
        const key = dateKey(row.registeredTimeDaily);
        return (
          String(row.ProductId) === String(productId) &&
          key >= DateFormatter(fromDate) &&
          key <= DateFormatter(toDate)
        );
      });
    } else {
      return {
        data: [],
        total: 0,
        page: safePage,
        limit: effectiveLimit,
        Error: "Unsupported search target",
      };
    }

    rows = rows.filter((row) => {
      const info = classifyTransaction(row);
      if (transactionType !== "all" && info.transactionType !== transactionType) {
        return false;
      }
      if (paymentType === "credit") return isCreditSaleRow(row);
      if (paymentType === "debt") return isDebtPurchaseRow(row);
      if (paymentType === "cash") {
        return !isCreditSaleRow(row) && !isDebtPurchaseRow(row);
      }
      return true;
    });

    rows.sort((a, b) => {
      const dateCompare = dateKey(b.registeredTimeDaily).localeCompare(
        dateKey(a.registeredTimeDaily)
      );
      if (dateCompare !== 0) return dateCompare;
      return Number(b.dailySalesId) - Number(a.dailySalesId);
    });

    const total = rows.length;
    const pageRows = rows.slice(offset, offset + effectiveLimit);

    return {
      data: pageRows.map(classifyTransaction),
      total,
      page: safePage,
      limit: effectiveLimit,
      transactionType,
      paymentType,
    };
  } catch (error) {
    console.log("error", error);
    return { data: "error" };
  }
};

let deleteTransactions = async (body) => {
  try {
    const { dailySalesId } = body;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const type = await findSourceType(conn, dailySalesId);
      if (!type) {
        await conn.rollback();
        return { Message: "Error", Error: "transaction not found" };
      }
      if (type === "sale") {
        await conn.query(`DELETE FROM salesTransaction WHERE saleId = ?`, [
          dailySalesId,
        ]);
        await conn.query(
          `DELETE FROM productBalance WHERE sourceId = ? AND sourceType IN ('sale','broken')`,
          [dailySalesId]
        );
      } else {
        await conn.query(
          `DELETE FROM purchaseTransaction WHERE purchaseId = ?`,
          [dailySalesId]
        );
        await conn.query(
          `DELETE FROM productBalance WHERE sourceId = ? AND sourceType IN ('purchase','broken')`,
          [dailySalesId]
        );
      }
      await conn.commit();
      return { Message: "Success", data: "success" };
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error("An error occurred:", error);
    return { data: "error", error: "error no 23" };
  }
};

// ── Full-row update (PUT /Transaction/updateDailyTransactions) ──────────────
let updateDailyTransactions = async (body) => {
  try {
    let {
      unitPrice,
      newlyAttachedFilesName,
      unitCost,
      registeredTimeDaily,
      ProductId,
      businessId,
      dailySalesId,
      Description,
      brokenQty,
      creditPaymentDate,
      creditsalesQty,
      purchaseQty,
      salesQty,
      salesTypeValues,
      itemDetailInfo,
      debtDueDate,
      purchasePaymentType,
    } = body;

    unitCost = Number(unitCost);
    brokenQty = Number(brokenQty);
    creditsalesQty = Number(creditsalesQty);
    purchaseQty = Number(purchaseQty);
    salesQty = Number(salesQty);
    if (isNaN(unitPrice)) unitPrice = 0;
    if (isNaN(unitCost)) unitCost = 0;
    if (isNaN(brokenQty)) brokenQty = 0;
    if (isNaN(purchaseQty)) purchaseQty = 0;
    if (isNaN(salesQty)) salesQty = 0;
    if (isNaN(creditsalesQty)) creditsalesQty = 0;
    registeredTimeDaily = sqlDate(registeredTimeDaily);
    creditPaymentDate = sqlDate(creditPaymentDate);
    debtDueDate = sqlDate(debtDueDate);
    if (debtDueDate === "1900-01-01") debtDueDate = null;

    const mixedError = mixedRowError({ purchaseQty, salesQty, creditsalesQty });
    if (mixedError) {
      return { Message: "Error", Error: mixedError };
    }

    let itemDetailInfoObject = {};
    try {
      itemDetailInfoObject =
        typeof itemDetailInfo === "string"
          ? JSON.parse(itemDetailInfo)
          : itemDetailInfo || {};
    } catch {
      itemDetailInfoObject = {};
    }
    if (unitCost) itemDetailInfoObject.unitCost = unitCost;

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const type = await findSourceType(conn, dailySalesId);
      if (!type) {
        await conn.rollback();
        return { Message: "Error", Error: "data not found" };
      }

      if (type === "sale") {
        let query = `UPDATE salesTransaction SET cashQty=?, creditQty=?, brokenQty=?, unitPrice=?, salesTypeValues=?, creditPaymentDate=?, Description=?, itemDetailInfo=?`;
        const values = [
          salesQty,
          creditsalesQty,
          brokenQty,
          unitPrice,
          salesTypeValues || "On cash",
          creditPaymentDate,
          Description,
          JSON.stringify(itemDetailInfoObject),
        ];
        if (registeredTimeDaily) {
          query += ", registeredTimeDaily=?";
          values.push(registeredTimeDaily);
        }
        if (newlyAttachedFilesName) {
          query += ", attachedFilesName=?";
          values.push(newlyAttachedFilesName);
        }
        query += " WHERE saleId=?";
        values.push(dailySalesId);
        await conn.query(query, values);
        await syncSaleBalance(conn, dailySalesId);
      } else {
        let query = `UPDATE purchaseTransaction SET purchaseQty=?, brokenQty=?, unitCost=?, purchasePaymentType=?, debtDueDate=?, Description=?, itemDetailInfo=?`;
        const values = [
          purchaseQty,
          brokenQty,
          unitCost,
          purchasePaymentType || "On cash",
          debtDueDate,
          Description,
          JSON.stringify(itemDetailInfoObject),
        ];
        if (registeredTimeDaily) {
          query += ", registeredTimeDaily=?";
          values.push(registeredTimeDaily);
        }
        if (newlyAttachedFilesName) {
          query += ", attachedFilesName=?";
          values.push(newlyAttachedFilesName);
        }
        query += " WHERE purchaseId=?";
        values.push(dailySalesId);
        await conn.query(query, values);
        await syncPurchaseBalance(conn, dailySalesId);
      }
      await conn.commit();
      return { Message: "Success", data: "update successfully" };
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error(error);
    return { Message: "Error", data: "unable to update your data" };
  }
};

let getMultipleItemsTransaction = async (body, query) => {
  try {
    let { toDate, fromDate, businessId } = query;
    const rows = await getBusinessLedgerRows(pool, businessId);
    const from = DateFormatter(fromDate);
    const to = DateFormatter(toDate);
    const results = rows.filter((row) => {
      const key = dateKey(row.registeredTimeDaily);
      return key >= from && key <= to;
    });
    return { data: results };
  } catch (error) {
    console.log("error", error);
    return { data: "error 113" };
  }
};

let getBusinessTransactions = async (body, query) => {
  try {
    let business = query.business;
    if (typeof business === "string") business = JSON.parse(business);
    const { BusinessID } = business;
    const eachResult = await getBusinessLedgerRows(pool, BusinessID);
    return { data: eachResult };
  } catch (error) {
    console.log("error", error);
    return { data: "error" };
  }
};

// ── Batch ("Total") registration ────────────────────────────────────────────
let registerTransaction = async (body) => {
  try {
    let { businessId, dates, ProductsList, userID, selectedDate } = body;

    const transactionDate = DateFormatter(dates || selectedDate);
    if (!businessId || !transactionDate) {
      return {
        Message: "Error",
        Error: "businessId and dates are required",
      };
    }

    const products = Array.isArray(ProductsList)
      ? ProductsList
      : JSON.parse(ProductsList || "[]");

    const previouslyRegisteredData = [];
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      let insertedCount = 0;

      for (const product of products) {
        const ProductId = product.ProductId;
        const num = (key) => Number(body[`${key}${ProductId}`] ?? 0) || 0;

        let salesQty = num("salesQuantity");
        let creditsalesQty = num("creditSalesQty");
        const salesTypeValues = body[`salesTypeValues${ProductId}`];
        if (salesTypeValues === "On credit" && !creditsalesQty) {
          creditsalesQty = salesQty;
          salesQty = 0;
        }
        const purchaseQty = num("purchaseQty");
        const brokenQty = num("wrickageQty");
        const Description = body[`Description${ProductId}`];
        const creditPaymentDate = body[`creditDueDate${ProductId}`] || null;

        const mixedError = mixedRowError({
          purchaseQty,
          salesQty,
          creditsalesQty,
        });
        if (mixedError) {
          await conn.rollback();
          return { Message: "Error", Error: mixedError };
        }

        const hasSales = salesQty + creditsalesQty > 0;
        const hasPurchase = purchaseQty > 0;
        if (!hasSales && !hasPurchase && brokenQty <= 0) continue;

        // Duplicate guard per table: same product + date in the same table.
        if (hasSales) {
          const [existing] = await conn.query(
            `SELECT saleId FROM salesTransaction WHERE businessId=? AND ProductId=? AND registeredTimeDaily=? LIMIT 1`,
            [businessId, ProductId, transactionDate]
          );
          if (existing.length > 0) {
            previouslyRegisteredData.push({
              ProductId,
              dailySalesId: existing[0].saleId,
            });
            continue;
          }
        }
        if (hasPurchase) {
          const [existing] = await conn.query(
            `SELECT purchaseId FROM purchaseTransaction WHERE businessId=? AND ProductId=? AND registeredTimeDaily=? LIMIT 1`,
            [businessId, ProductId, transactionDate]
          );
          if (existing.length > 0) {
            previouslyRegisteredData.push({
              ProductId,
              dailySalesId: existing[0].purchaseId,
            });
            continue;
          }
        }

        const mainProductId = product.mainProductId || ProductId;
        const itemDetailInfo = JSON.stringify({
          registrationSource: "Total",
          productName: product.productName,
          productsUnitPrice: product.productsUnitPrice,
          productsUnitCost: product.productsUnitCost,
        });

        if (hasSales) {
          await insertSale(conn, {
            businessId,
            ProductId,
            mainProductId,
            registeredBy: userID,
            registeredTimeDaily: transactionDate,
            cashQty: salesQty,
            creditQty: creditsalesQty,
            brokenQty: hasPurchase ? 0 : brokenQty,
            unitPrice: product.productsUnitPrice ?? 0,
            salesTypeValues:
              salesTypeValues ||
              (creditsalesQty > 0 && salesQty === 0 ? "On credit" : "On cash"),
            creditPaymentDate,
            Description,
            itemDetailInfo,
          });
        }
        if (hasPurchase) {
          await insertPurchase(conn, {
            businessId,
            ProductId,
            mainProductId,
            registeredBy: userID,
            registeredTimeDaily: transactionDate,
            purchaseQty,
            brokenQty,
            unitCost: product.productsUnitCost ?? 0,
            purchasePaymentType: "On cash",
            Description,
            itemDetailInfo,
          });
        }
        insertedCount++;
      }

      await conn.commit();

      if (insertedCount === 0 && previouslyRegisteredData.length > 0) {
        return {
          Message: "Error",
          data: "This is already registered",
          previouslyRegisteredData,
        };
      }
      return {
        Message: "Success",
        data: "data is registered successfully",
        previouslyRegisteredData,
      };
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.log("error in registerTransaction", error);
    return { Message: "Error", Error: error.message };
  }
};

// ── Today's rows + expenses ─────────────────────────────────────────────────
let ViewTransactions = async (body) => {
  try {
    let { businessName, businessId } = body;

    if (!businessId && businessName) {
      const [businessRows] = await pool.query(
        `SELECT BusinessID FROM Business WHERE BusinessName = ? LIMIT 1`,
        [businessName]
      );
      if (businessRows.length === 0) {
        return { Message: "Error", Error: "business not found" };
      }
      businessId = businessRows[0].BusinessID;
    }
    if (!businessId) {
      return {
        Message: "Error",
        Error: "businessName or businessId required",
      };
    }

    const today = DateFormatter(new Date());
    const allRows = await getBusinessLedgerRows(pool, businessId);
    const salesTransaction = allRows.filter(
      (row) => dateKey(row.registeredTimeDaily) === today
    );
    const [expenseTransaction] = await pool.query(
      `SELECT * FROM expenses WHERE businessId = ? AND costRegisteredDate = ?`,
      [businessId, today]
    );

    return { Message: "Success", salesTransaction, expenseTransaction };
  } catch (error) {
    console.log("error in ViewTransactions", error);
    return { Message: "Error", Error: error.message };
  }
};

// ── Field-level update (POST updateTransactions) ────────────────────────────
const SALE_FIELD_MAP = {
  salesQty: "cashQty",
  creditsalesQty: "creditQty",
  brokenQty: "brokenQty",
  unitPrice: "unitPrice",
  salesTypeValues: "salesTypeValues",
  creditPaymentDate: "creditPaymentDate",
  Description: "Description",
};

const PURCHASE_FIELD_MAP = {
  purchaseQty: "purchaseQty",
  brokenQty: "brokenQty",
  unitCost: "unitCost",
  purchasePaymentType: "purchasePaymentType",
  debtDueDate: "debtDueDate",
  Description: "Description",
};

let updateTransactions = async (body) => {
  try {
    const dailySalesId = body.trasactionId || body.dailySalesId;
    if (!dailySalesId) {
      return {
        Message: "Error",
        Error: "trasactionId or dailySalesId required",
      };
    }

    const existing = await getLedgerRowById(pool, dailySalesId);
    if (!existing) {
      return { Message: "Error", Error: "transaction not found" };
    }
    const type = existing.sourceType === "sales" ? "sale" : "purchase";

    // Reject a change that would make the row both a purchase and a sale.
    const nextQuantities = {
      purchaseQty: body.purchaseQty ?? existing.purchaseQty,
      salesQty: body.salesQty ?? existing.salesQty,
      creditsalesQty: body.creditsalesQty ?? existing.creditsalesQty,
    };
    const mixedError = mixedRowError(nextQuantities);
    if (mixedError) {
      return { Message: "Error", Error: mixedError };
    }

    const fieldMap = type === "sale" ? SALE_FIELD_MAP : PURCHASE_FIELD_MAP;
    const setClauses = [];
    const values = [];
    for (const [apiField, column] of Object.entries(fieldMap)) {
      const value = body[apiField];
      if (value !== undefined && value !== null && value !== "") {
        setClauses.push(`${column} = ?`);
        values.push(
          (apiField === "creditPaymentDate" || apiField === "debtDueDate") &&
            value === "1900-01-01"
            ? null
            : value
        );
      }
    }
    const newDate = body.registeredTimeDaily || body.date || body.registrationDate;
    if (newDate) {
      setClauses.push(`registeredTimeDaily = ?`);
      values.push(DateFormatter(newDate));
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      if (setClauses.length > 0) {
        const keyColumn = type === "sale" ? "saleId" : "purchaseId";
        await conn.query(
          `UPDATE ${
            type === "sale" ? "salesTransaction" : "purchaseTransaction"
          } SET ${setClauses.join(", ")} WHERE ${keyColumn} = ?`,
          [...values, dailySalesId]
        );
        if (type === "sale") await syncSaleBalance(conn, dailySalesId);
        else await syncPurchaseBalance(conn, dailySalesId);
      }
      await conn.commit();
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }

    const updated = await getLedgerRowById(pool, dailySalesId);
    updated.registrationDate = updated.registeredTimeDaily;
    return { Message: "Success", data: [updated] };
  } catch (error) {
    console.log("error in updateTransactions", error);
    return { Message: "Error", Error: error.message };
  }
};

// ── Transactions of ONE product inside a date range ─────────────────────────
let getSingleItemsTransaction = async (body, query) => {
  try {
    const { businessId, ProductId, productId, fromDate, toDate } = query;
    const targetProductId = ProductId || productId;
    if (!businessId || !targetProductId || !fromDate || !toDate) {
      return {
        Message: "Error",
        Error: "businessId, ProductId, fromDate and toDate are required",
      };
    }
    const rows = await getBusinessLedgerRows(pool, businessId);
    const from = DateFormatter(fromDate);
    const to = DateFormatter(toDate);
    const result = rows
      .filter((row) => {
        const key = dateKey(row.registeredTimeDaily);
        return (
          String(row.ProductId) === String(targetProductId) &&
          key >= from &&
          key <= to
        );
      })
      .sort((a, b) => {
        const dateCompare = dateKey(a.registeredTimeDaily).localeCompare(
          dateKey(b.registeredTimeDaily)
        );
        if (dateCompare !== 0) return dateCompare;
        return Number(a.dailySalesId) - Number(b.dailySalesId);
      });
    return { Message: "Success", data: result };
  } catch (error) {
    console.log("error in getSingleItemsTransaction", error);
    return { Message: "Error", Error: error.message };
  }
};

module.exports = {
  getBusinessTransactions,
  getMultipleItemsTransaction,
  updateDailyTransactions,
  registerSinglesalesTransaction,
  getDailyTransaction,
  deleteTransactions,
  registerTransaction,
  ViewTransactions,
  updateTransactions,
  getSingleItemsTransaction,
  deleteSalesPurchase: deleteTransactions,
  classifyTransaction,
  normalizeTransactionType,
  normalizePaymentType,
};
