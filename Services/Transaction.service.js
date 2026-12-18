const { pool } = require("../Config/db.config");
const { isValidDateFormat, DateFormatter } = require("../DateFormatter");
const { getUniqueBusinessName } = require("../Utility/UniqueBusinessName");

// Accept both "YYYY-MM-DD" and ISO strings such as "2026-12-17T21:00:00.000Z"
// while always storing a plain SQL DATE value.
const sqlDate = (value) => {
  if (value === null || value === undefined || value === "") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return String(value).slice(0, 10);
};

// A single row still stores both purchase and sales columns, so classify it
// once here and expose a stable, readable shape to every caller.
const asNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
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
  (row?.debtDueDate && String(row.debtDueDate).slice(0, 10) !== "1900-01-01");

const classifyTransaction = (row) => {
  const purchaseQty = asNumber(row?.purchaseQty);
  const cashSalesQty = asNumber(row?.salesQty);
  const creditSalesQty = asNumber(row?.creditsalesQty);
  const salesQty = cashSalesQty + creditSalesQty;

  let transactionType = "unknown";
  if (purchaseQty > 0 && salesQty > 0) transactionType = "both";
  else if (purchaseQty > 0) transactionType = "purchase";
  else if (salesQty > 0) transactionType = "sales";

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
    registeredBy:
      row.employeeName || row.userName || row.registeredBy || null,
  };
};

// One row must not be both a purchase and a sale. Returns an error message or
// null when the quantities are valid.
const mixedRowError = ({ purchaseQty, salesQty, creditsalesQty }) => {
  const purchase = asNumber(purchaseQty);
  const sales = asNumber(salesQty) + asNumber(creditsalesQty);
  if (purchase > 0 && sales > 0) {
    return "A single transaction cannot be both a purchase and a sale. Register them separately.";
  }
  return null;
};

const updateNextInventory = async ({
  dailySalesId,
  mainProductId,
  businessId,
  inventoryItem,
  userID,
  registeredTimeDaily,
}) => {
  try {
    const uniqueBusinessName = await getUniqueBusinessName(businessId, userID);
    if (
      uniqueBusinessName === "you are not the owner of this business" ||
      uniqueBusinessName === "Error"
    ) {
      return { data: "you are not the owner of this business" };
    }
    const sqlToGetNextInventory = `SELECT * FROM dailyTransaction WHERE mainProductId=? AND businessId=?  AND registeredTimeDaily>=?  ORDER BY registeredTimeDaily, dailySalesId ASC`;
    const values = [mainProductId, businessId, registeredTimeDaily];

    let [nextResult] = await pool.query(sqlToGetNextInventory, values);
    // return;
    let filteredArray = [];
    nextResult.map((result) => {
      if (
        DateFormatter(registeredTimeDaily) ===
        DateFormatter(result.registeredTimeDaily)
      ) {
        if (result.dailySalesId > dailySalesId) {
          filteredArray.push(result);
        } else {
        }
      } else {
        filteredArray.push(result);
      }
    });
    nextResult = filteredArray;

    const updateSingleRecord = async (Result) => {
      const { purchaseQty, salesQty, creditsalesQty, brokenQty, dailySalesId } =
        Result;
      inventoryItem =
        Number(inventoryItem) +
        Number(purchaseQty) -
        Number(salesQty) -
        Number(creditsalesQty) -
        Number(brokenQty);
      const id = Result.dailySalesId;

      const updateQuery = `UPDATE dailyTransaction SET inventoryItem='${inventoryItem}'  WHERE dailySalesId='${id}'`;
      await pool.query(updateQuery);
    };

    for (const result of nextResult) {
      await updateSingleRecord(result);
    }

    return { data: "success" };
  } catch (error) {
    console.error("Error:", error);
    return { data: error.message };
  }
};
let getPreviousDayInventory = async (
  dailySalesId,
  mainProductId,
  businessId,
  registeredTimeDaily
) => {
  let sqlToGetPrevInventori = `select * from dailyTransaction where dailySalesId<? and registeredTimeDaily<=? and mainProductId=? and businessId=? order by registeredTimeDaily desc, dailySalesId desc limit 1`;

  let [prevResult] = await pool.query(sqlToGetPrevInventori, [
    dailySalesId,
    DateFormatter(registeredTimeDaily),
    mainProductId,
    businessId,
  ]);
  let inventoryItem = 0;
  if (prevResult.length > 0) inventoryItem = prevResult[0]?.inventoryItem;

  return [inventoryItem, prevResult];
};

let registerSinglesalesTransaction = async (body) => {
  console.log("registerSinglesalesTransaction", body);
  // return;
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
      token,
      unitPrice,
      useNewPrice,
      userID,
      newUnitCost,
      useNewCost,
      purchasePaymentType,
    } = body;
    items = JSON.parse(items);
    selectedDate = sqlDate(selectedDate);
    creditPaymentDate = sqlDate(creditPaymentDate);
    debtDueDate = debtDueDate ? sqlDate(debtDueDate) : "1900-01-01";
    // useNewCost, newUnitCost
    console.log(
      "newUnitCost ===== ",
      newUnitCost,
      "useNewCost,=====",
      useNewCost
    );
    // return {};

    let { productsUnitCost, mainProductId, productsUnitPrice } = items;
    if (useNewCost === "true" || useNewCost === true) {
      productsUnitCost = Number(newUnitCost);
    }
    if (useNewPrice) items.productsUnitPrice = unitPrice;
    if (useNewPrice === false || useNewPrice === "false") {
      unitPrice = Number(productsUnitPrice);
    }
    if (mainProductId == null) mainProductId = ProductId;

    // One row must represent one direction. Mixed rows show up as "both" in
    // reports, which is exactly the ambiguity the split tables are removing.
    const mixedError = mixedRowError({
      purchaseQty,
      salesQty,
      creditsalesQty: salesType === "On credit" ? salesQty : 0,
    });
    if (mixedError) {
      return { Message: "Error", Error: mixedError };
    }

    // let { userID } = JWT.verify(token, tokenKey);
    let salesTypeColumn = "salesQty";
    if (salesType == "On credit") {
      salesTypeColumn = "creditsalesQty";
    }
    let sqlToGetPreviousInventory = `select * from dailyTransaction where   registeredTimeDaily<=? and mainProductId=? and businessId=? order by registeredTimeDaily DESC,dailySalesId DESC limit 1`;
    let prevVal = [selectedDate, mainProductId, businessId];
    let [inventoryData] = await pool.query(sqlToGetPreviousInventory, prevVal);
    let inventoryItem = 0;

    if (inventoryData.length > 0)
      inventoryItem = inventoryData[0].inventoryItem;
    inventoryItem =
      Number(inventoryItem) +
      Number(purchaseQty) -
      Number(salesQty) -
      Number(brokenQty);

    const insertsQuery = `INSERT INTO dailyTransaction (mainProductId,purchaseQty, ${salesTypeColumn},salesTypeValues,creditPaymentDate,businessId, ProductId, brokenQty, Description, registeredTimeDaily, itemDetailInfo, registeredBy,inventoryItem,unitPrice,unitCost,purchasePaymentType,debtDueDate,attachedFilesName) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;
    const values = [
      mainProductId,
      purchaseQty,
      salesQty,
      salesType,
      creditPaymentDate,
      businessId,
      ProductId,
      brokenQty,
      Description,
      selectedDate,
      JSON.stringify(items),
      userID,
      inventoryItem,
      unitPrice,
      productsUnitCost,
      purchasePaymentType,
      debtDueDate,
      attachedFilesName,
    ];
    // console.log("values====", values);
    // return;
    let [result] = await pool.query(insertsQuery, values);

    console.log("result=====", result);
    let nextResult = await updateNextInventory({
      dailySalesId: result.insertId,
      mainProductId,
      businessId,
      inventoryItem,
      token,
      ProductId,
      registeredTimeDaily: selectedDate,
      userID,
    });
    return { Message: "success", data: nextResult };
  } catch (error) {
    console.log(" error in registerSinglesalesTransaction", error);
    return { Message: "Error", Error: error.message };
  }
};
let getDailyTransaction = async (body) => {
  try {
    let getTransaction = "";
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

    // Single flat query: a derived table over SELECT * fails in MySQL because
    // the joined tables share column names such as businessId and ProductId.
    const baseFrom = `FROM dailyTransaction AS dt
      JOIN products AS bp ON bp.ProductId = dt.ProductId
      JOIN usersTable AS ut ON ut.userId = dt.registeredBy`;
    const selectColumns = `dt.*, bp.productName, bp.productsUnitPrice, bp.productsUnitCost, ut.employeeName, ut.userName`;
    const conditions = ["dt.businessId = ?"];
    const values = [businessId];

    // "recent" is the default list view; keep legacy names for older clients.
    if (
      searchTarget === "recent" ||
      searchTarget === "getLast10records" ||
      searchTarget === "getLastRecord"
    ) {
      // no extra filter
    } else if (
      searchTarget === "All Buy Sell and Expences" ||
      searchTarget == "All Buy And Sell only"
    ) {
      if (isValidDateFormat(fromDate) && isValidDateFormat(toDate)) {
        conditions.push("dt.registeredTimeDaily BETWEEN ? AND ?");
        values.push(DateFormatter(fromDate), DateFormatter(toDate));
      } else {
        conditions.push("dt.registeredTimeDaily = ?");
        values.push(DateFormatter(currentDates));
      }
    } else if (searchTarget === "getSingleTransaction") {
      if (isValidDateFormat(fromDate) && isValidDateFormat(toDate)) {
        conditions.push("dt.registeredTimeDaily BETWEEN ? AND ?");
        values.push(DateFormatter(fromDate), DateFormatter(toDate));
        conditions.push("bp.productName LIKE ?");
        values.push(`%${productName}%`);
      } else {
        conditions.push("dt.registeredTimeDaily = ?");
        values.push(currentDates);
        conditions.push("bp.productName LIKE ?");
        values.push(`${productName}%`);
      }
    } else if (searchTarget == "Single items Buy And Sell") {
      conditions.push("dt.ProductId = ?");
      values.push(productId);
      conditions.push("dt.registeredTimeDaily BETWEEN ? AND ?");
      values.push(DateFormatter(fromDate), DateFormatter(toDate));
    } else {
      return {
        data: [],
        total: 0,
        page: safePage,
        limit: effectiveLimit,
        Error: "Unsupported search target",
      };
    }

    // Direction filter derived from the stored quantities.
    const typeFilters = {
      sales: `(COALESCE(dt.purchaseQty,0) = 0 AND (COALESCE(dt.salesQty,0) > 0 OR COALESCE(dt.creditsalesQty,0) > 0))`,
      purchase: `(COALESCE(dt.purchaseQty,0) > 0 AND COALESCE(dt.salesQty,0) = 0 AND COALESCE(dt.creditsalesQty,0) = 0)`,
      both: `(COALESCE(dt.purchaseQty,0) > 0 AND (COALESCE(dt.salesQty,0) > 0 OR COALESCE(dt.creditsalesQty,0) > 0))`,
      unknown: `(COALESCE(dt.purchaseQty,0) = 0 AND COALESCE(dt.salesQty,0) = 0 AND COALESCE(dt.creditsalesQty,0) = 0)`,
    };
    if (transactionType !== "all" && typeFilters[transactionType]) {
      conditions.push(typeFilters[transactionType]);
    }

    // Payment filter: credit = sales on credit, debt = purchases on debt,
    // cash = everything else.
    const creditSaleExpr = `(COALESCE(dt.creditsalesQty,0) > 0
      OR LOWER(COALESCE(dt.salesTypeValues,'')) IN ('on credit','credit','credit paied','credit paid'))`;
    const debtPurchaseExpr = `(LOWER(COALESCE(dt.purchasePaymentType,'')) IN ('on debt','debt','on credit','credit')
      OR (dt.debtDueDate IS NOT NULL AND dt.debtDueDate <> '1900-01-01'))`;
    if (paymentType === "credit") {
      conditions.push(creditSaleExpr);
    } else if (paymentType === "debt") {
      conditions.push(debtPurchaseExpr);
    } else if (paymentType === "cash") {
      conditions.push(`NOT ${creditSaleExpr} AND NOT ${debtPurchaseExpr}`);
    }

    const whereSql = `WHERE ${conditions.join(" AND ")}`;

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total ${baseFrom} ${whereSql}`,
      values
    );
    const total = Number(countRows?.[0]?.total || 0);

    const [rows] = await pool.query(
      `SELECT ${selectColumns} ${baseFrom} ${whereSql} ORDER BY dt.registeredTimeDaily DESC, dt.dailySalesId DESC LIMIT ? OFFSET ?`,
      [...values, effectiveLimit, offset]
    );

    return {
      data: rows.map(classifyTransaction),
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
    let {
      dailySalesId,
      mainProductId,
      businessId,
      ProductId,
      token,
      registeredTimeDaily,
      userID,
    } = body;
    if (mainProductId == null) mainProductId = ProductId;

    const [inventoryItem] = await getPreviousDayInventory(
      dailySalesId,
      mainProductId,
      businessId,
      registeredTimeDaily
    );

    const deleteSql = `DELETE FROM dailyTransaction WHERE dailySalesId = ?`;
    let [results] = await pool.query(deleteSql, [dailySalesId]);

    let updateResults = updateNextInventory({
      dailySalesId,
      mainProductId,
      businessId,
      inventoryItem,
      token,
      userID,
      ProductId,
      registeredTimeDaily,
    });

    return { Message: "Success", data: "success" };
  } catch (error) {
    console.error("An error occurred:", error);
    return { data: "error", error: "error no 23" };
  }
};
let updateDailyTransactions = async (body) => {
  // console.log("first body", body);
  // return;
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
      userID,
      itemDetailInfo,
      debtDueDate,
      purchasePaymentType,
    } = body;
    console.log("creditsalesQty", creditsalesQty);
    // change values to number starts here
    unitCost = Number(unitCost);
    brokenQty = Number(brokenQty);
    creditsalesQty = Number(creditsalesQty);
    purchaseQty = Number(purchaseQty);
    salesQty = Number(salesQty);
    if (isNaN(unitPrice)) unitPrice = 0;
    if (isNaN(brokenQty)) brokenQty = 0;
    if (isNaN(purchaseQty)) purchaseQty = 0;
    if (isNaN(salesQty)) salesQty = 0;
    if (isNaN(creditsalesQty)) creditsalesQty = 0;
    const mixedError = mixedRowError({ purchaseQty, salesQty, creditsalesQty });
    if (mixedError) {
      return { Message: "Error", Error: mixedError };
    }
    registeredTimeDaily = sqlDate(registeredTimeDaily);
    creditPaymentDate = sqlDate(creditPaymentDate);
    debtDueDate = sqlDate(debtDueDate);
    // change values to number ends here
    let { mainProductId } = body;

    const itemDetailInfoObject = JSON.parse(itemDetailInfo);
    if (unitCost) itemDetailInfoObject.unitCost = unitCost;

    if (!mainProductId) mainProductId = ProductId;

    const [inventoryItem, prevResult] = await getPreviousDayInventory(
      dailySalesId,
      mainProductId,
      businessId,
      registeredTimeDaily
    );

    const updatedInventoryItem =
      inventoryItem + purchaseQty - salesQty - creditsalesQty - brokenQty;
    //  + purchaseQty - salesQty - creditsalesQty - brokenQty;

    let updateQuery = `UPDATE dailyTransaction SET purchaseQty=?, purchasePaymentType=?, debtDueDate=?, unitCost=?, salesQty=?, creditsalesQty=?, salesTypeValues=?, creditPaymentDate=?, brokenQty=?, Description=?, inventoryItem=?, itemDetailInfo=?, unitPrice=? `;
    if (newlyAttachedFilesName) {
      updateQuery += " , attachedFilesName=? WHERE dailySalesId=?";
    } else {
      updateQuery += " WHERE dailySalesId=?";
    }

    let updateValues = [
      purchaseQty,
      purchasePaymentType,
      debtDueDate,
      unitCost,
      salesQty,
      creditsalesQty,
      salesTypeValues,
      creditPaymentDate,
      brokenQty,
      Description,
      updatedInventoryItem,
      JSON.stringify(itemDetailInfoObject),
      unitPrice,
    ];
    if (newlyAttachedFilesName) {
      updateValues.push(newlyAttachedFilesName);
      updateValues.push(dailySalesId);
    } else {
      updateValues.push(dailySalesId);
    }
    const [updateResult] = await pool.query(updateQuery, updateValues);
    if (updateResult.affectedRows > 0) {
      await updateNextInventory({
        dailySalesId,
        mainProductId,
        businessId,
        inventoryItem: updatedInventoryItem,
        userID,
        ProductId,
        registeredTimeDaily,
      });

      return { Message: "Success", data: "update successfully" };
    } else {
      return { Message: "Error", Error: "data not found" };
    }
  } catch (error) {
    console.error(error);
    return { Message: "Error", data: "unable to update your data" };
  }
};
let getMultipleItemsTransaction = async (body, query) => {
  try {
    let { toDate, fromDate, selectSearches, productName, token, businessId } =
      query;

    let selectData = `select * from dailyTransaction where registeredTimeDaily BETWEEN '${DateFormatter(
      fromDate
    )}' and '${DateFormatter(toDate)}' and businessId='${businessId}'`;
    let [results] = await pool.query(selectData);
    return { data: results };
  } catch (error) {
    console.log("error", error);
    return { data: "error 113" };
  }
};
let getBusinessTransactions = async (body, query) => {
  let { BusinessID } = query.business;
  let selcetEachInfo = `select * from dailyTransaction where businessId='${BusinessID}'`;
  let [eachResult] = await pool.query(selcetEachInfo);
  return { data: eachResult };
};

// ── Batch ("Total") registration: one call registers many products for one
//    date. Payload carries shared {token, businessId, userID, dates,
//    ProductsList[]} plus per-product dynamic keys:
//    salesQuantity<id>, purchaseQty<id>, wrickageQty<id>, Description<id>,
//    creditDueDate<id>, salesTypeValues<id>, creditSalesQty<id>.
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
    const sqlToCheckExisting = `SELECT dailySalesId FROM dailyTransaction WHERE businessId = ? AND ProductId = ? AND registeredTimeDaily = ?`;
    const sqlToInsert = `INSERT INTO dailyTransaction (mainProductId,purchaseQty,salesQty,creditsalesQty,brokenQty,salesTypeValues,creditPaymentDate,businessId,ProductId,Description,registeredTimeDaily,itemDetailInfo,registeredBy,inventoryItem,unitPrice,unitCost) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;

    let insertedCount = 0;
    for (const product of products) {
      const ProductId = product.ProductId;
      const num = (key) => Number(body[`${key}${ProductId}`] ?? 0) || 0;

      let salesQty = num("salesQuantity");
      let creditsalesQty = num("creditSalesQty");
      const salesTypeValues = body[`salesTypeValues${ProductId}`];
      // Credit sales live in their own column, mirroring the single-item flow
      if (salesTypeValues === "On credit" && !creditsalesQty) {
        creditsalesQty = salesQty;
        salesQty = 0;
      }
      const purchaseQty = num("purchaseQty");
      const brokenQty = num("wrickageQty");
      const Description = body[`Description${ProductId}`];
      const creditPaymentDate =
        body[`creditDueDate${ProductId}`] || "1900-01-01";

      const mixedError = mixedRowError({
        purchaseQty,
        salesQty,
        creditsalesQty,
      });
      if (mixedError) {
        return { Message: "Error", Error: mixedError };
      }

      const [existing] = await pool.query(sqlToCheckExisting, [
        businessId,
        ProductId,
        transactionDate,
      ]);
      if (existing.length > 0) {
        previouslyRegisteredData.push({
          ProductId,
          dailySalesId: existing[0].dailySalesId,
        });
        continue;
      }

      const mainProductId = product.mainProductId || ProductId;
      const [inventoryData] = await pool.query(
        `select * from dailyTransaction where registeredTimeDaily<=? and mainProductId=? and businessId=? order by registeredTimeDaily DESC,dailySalesId DESC limit 1`,
        [transactionDate, mainProductId, businessId]
      );
      let inventoryItem =
        inventoryData.length > 0 ? inventoryData[0].inventoryItem : 0;
      inventoryItem =
        Number(inventoryItem) +
        purchaseQty -
        salesQty -
        creditsalesQty -
        brokenQty;

      const [insertResult] = await pool.query(sqlToInsert, [
        mainProductId,
        purchaseQty,
        salesQty,
        creditsalesQty,
        brokenQty,
        salesTypeValues,
        creditPaymentDate,
        businessId,
        ProductId,
        Description,
        transactionDate,
        JSON.stringify({
          registrationSource: "Total",
          productName: product.productName,
          productsUnitPrice: product.productsUnitPrice,
          productsUnitCost: product.productsUnitCost,
        }),
        userID,
        inventoryItem,
        product.productsUnitPrice ?? 0,
        product.productsUnitCost ?? 0,
      ]);

      await updateNextInventory({
        dailySalesId: insertResult.insertId,
        mainProductId,
        businessId,
        inventoryItem,
        userID,
        ProductId,
        registeredTimeDaily: transactionDate,
      });
      insertedCount++;
    }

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
    console.log("error in registerTransaction", error);
    return { Message: "Error", Error: error.message };
  }
};

// ── Today's sales/purchase rows + expense transactions for one business.
//    Accepts businessName (web client) or businessId; resolves either.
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
    const [salesTransaction] = await pool.query(
      `SELECT dt.*, bp.productsUnitPrice, bp.productsUnitCost, bp.productName
       FROM dailyTransaction AS dt
       JOIN products AS bp ON bp.ProductId = dt.ProductId
       WHERE dt.businessId = ? AND dt.registeredTimeDaily = ?`,
      [businessId, today]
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

// ── Update editable fields of a single transaction row. Id comes in as
//    trasactionId (web client typo) or dailySalesId. Returns fresh row(s)
//    with a registrationDate alias because the web client reformats it.
const UPDATABLE_TRANSACTION_FIELDS = [
  "purchaseQty",
  "salesQty",
  "creditsalesQty",
  "brokenQty",
  "unitPrice",
  "unitCost",
  "Description",
  "salesTypeValues",
  "creditPaymentDate",
];

let updateTransactions = async (body) => {
  try {
    const dailySalesId = body.trasactionId || body.dailySalesId;
    if (!dailySalesId) {
      return {
        Message: "Error",
        Error: "trasactionId or dailySalesId required",
      };
    }

    const [existingRows] = await pool.query(
      `SELECT * FROM dailyTransaction WHERE dailySalesId = ?`,
      [dailySalesId]
    );
    if (existingRows.length === 0) {
      return { Message: "Error", Error: "transaction not found" };
    }
    const existing = existingRows[0];

    const setClauses = [];
    const values = [];
    for (const field of UPDATABLE_TRANSACTION_FIELDS) {
      // validation happens below before any write
      if (
        body[field] !== undefined &&
        body[field] !== null &&
        body[field] !== ""
      ) {
        setClauses.push(`${field} = ?`);
        values.push(body[field]);
      }
    }
    const nextQuantities = {
      purchaseQty: body.purchaseQty ?? existing.purchaseQty,
      salesQty: body.salesQty ?? existing.salesQty,
      creditsalesQty: body.creditsalesQty ?? existing.creditsalesQty,
    };
    const mixedError = mixedRowError(nextQuantities);
    if (mixedError) {
      return { Message: "Error", Error: mixedError };
    }

    const newDate = body.registeredTimeDaily || body.date || body.registrationDate;
    if (newDate) {
      setClauses.push(`registeredTimeDaily = ?`);
      values.push(DateFormatter(newDate));
    }

    if (setClauses.length > 0) {
      const updateQuery = `UPDATE dailyTransaction SET ${setClauses.join(
        ", "
      )} WHERE dailySalesId = ?`;
      values.push(dailySalesId);
      await pool.query(updateQuery, values);
    }

    const [updatedRows] = await pool.query(
      `SELECT * FROM dailyTransaction WHERE dailySalesId = ?`,
      [dailySalesId]
    );
    const updated = updatedRows[0];
    const qtyChanged =
      Number(existing.purchaseQty) !== Number(updated.purchaseQty) ||
      Number(existing.salesQty) !== Number(updated.salesQty) ||
      Number(existing.creditsalesQty) !== Number(updated.creditsalesQty) ||
      Number(existing.brokenQty) !== Number(updated.brokenQty);

    if (qtyChanged) {
      const [prevInventory] = await getPreviousDayInventory(
        dailySalesId,
        updated.mainProductId || updated.ProductId,
        updated.businessId,
        updated.registeredTimeDaily
      );
      const recomputedInventory =
        Number(prevInventory === undefined ? 0 : prevInventory) +
        Number(updated.purchaseQty) -
        Number(updated.salesQty) -
        Number(updated.creditsalesQty) -
        Number(updated.brokenQty);
      await pool.query(
        `UPDATE dailyTransaction SET inventoryItem=? WHERE dailySalesId=?`,
        [recomputedInventory, dailySalesId]
      );
      await updateNextInventory({
        dailySalesId,
        mainProductId: updated.mainProductId || updated.ProductId,
        businessId: updated.businessId,
        inventoryItem: recomputedInventory,
        userID: body.userID,
        ProductId: updated.ProductId,
        registeredTimeDaily: updated.registeredTimeDaily,
      });
      const [refreshed] = await pool.query(
        `SELECT * FROM dailyTransaction WHERE dailySalesId = ?`,
        [dailySalesId]
      );
      refreshed[0].registrationDate = refreshed[0].registeredTimeDaily;
      return { Message: "Success", data: refreshed };
    }

    updated.registrationDate = updated.registeredTimeDaily;
    return { Message: "Success", data: [updated] };
  } catch (error) {
    console.log("error in updateTransactions", error);
    return { Message: "Error", Error: error.message };
  }
};

// ── Transactions of ONE product inside a date range (query params).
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
    const [rows] = await pool.query(
      `SELECT dt.*, bp.productName, ut.employeeName AS registeredByName
       FROM dailyTransaction AS dt
       JOIN products AS bp ON bp.ProductId = dt.ProductId
       JOIN usersTable AS ut ON ut.userId = dt.registeredBy
       WHERE dt.businessId = ? AND dt.ProductId = ?
         AND dt.registeredTimeDaily BETWEEN ? AND ?
       ORDER BY dt.registeredTimeDaily ASC, dt.dailySalesId ASC`,
      [
        businessId,
        targetProductId,
        DateFormatter(fromDate),
        DateFormatter(toDate),
      ]
    );
    return { Message: "Success", data: rows };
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
  // deleteSales_purchase shares the exact semantics of deleteTransactions —
  // exposed under its route's name to avoid duplicating inventory logic.
  deleteSalesPurchase: deleteTransactions,
  classifyTransaction,
  normalizeTransactionType,
  normalizePaymentType,
};
