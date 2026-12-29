const { pool } = require("../Config/db.config");
const { getUniqueBusinessName } = require("../Utility/UniqueBusinessName");
const { deleteFiles } = require("../Utility/DeleteFiles");

let getCreditList = async (req) => {
  try {
    let userId = req.body.userID;
    let {
      businessName,
      businessId,
      fromDate,
      toDate,
      searchTarget,
      ProductId,
      creditSearchTarget,
    } = req.query;
    businessName = await getUniqueBusinessName(businessId, userId);
    if (businessName == "you are not owner of this business") {
      return { data: businessName };
    }
    const salesStatuses = ["On credit", "Partially paied", "Partially paid"];
    if (creditSearchTarget == "History") salesStatuses.push("Credit paied");

    const selectSaleColumns = `s.saleId AS dailySalesId, s.businessId, s.ProductId, s.mainProductId,
      s.registeredBy, s.registeredTimeDaily, s.cashQty AS salesQty, s.creditQty AS creditsalesQty,
      s.unitPrice, s.salesTypeValues, s.creditPaymentDate, s.brokenQty, s.Description,
      s.itemDetailInfo, s.attachedFilesName, s.registeredTimeDaily,
      p.productName, p.productsUnitPrice, p.productsUnitCost, p.minimumQty`;

    let creditConditions = [`s.businessId = ?`, `s.salesTypeValues IN (?)`];
    const creditValues = [businessId, salesStatuses];
    if (fromDate !== "notInDateRange" && toDate !== "notInDateRange") {
      creditConditions.push(`s.registeredTimeDaily BETWEEN ? AND ?`);
      creditValues.push(fromDate, toDate);
    }
    if (searchTarget == "Single items Buy And Sell") {
      creditConditions.push(`s.ProductId = ?`);
      creditValues.push(ProductId);
    }
    const [Information] = await pool.query(
      `SELECT ${selectSaleColumns}
       FROM salesTransaction s
       JOIN products p ON p.ProductId = s.ProductId
       WHERE ${creditConditions.join(" AND ")}`,
      creditValues
    );
    const soldInDaily_SoldOncredits = Information;
    const transactionIdList = Information.map((info) => info.dailySalesId);

    const collectedSelect = `SELECT cc.*, ${selectSaleColumns}
      FROM creditCollection cc
      JOIN salesTransaction s ON s.saleId = cc.transactionId
      JOIN products p ON p.ProductId = cc.targtedProductId`;

    let FromSingleSales = [];
    if (fromDate !== "notInDateRange" && toDate !== "notInDateRange") {
      [FromSingleSales] = await pool.query(
        `${collectedSelect} WHERE cc.businessId = ? AND cc.collectionDate BETWEEN ? AND ?`,
        [businessId, fromDate, toDate]
      );
    } else if (transactionIdList.length > 0) {
      [FromSingleSales] = await pool.query(
        `${collectedSelect} WHERE cc.businessId = ? AND cc.transactionId IN (?)`,
        [businessId, transactionIdList]
      );
    }
    return {
      partiallyPaidInTotal: [...FromSingleSales],
      soldInDaily_SoldOncredits,
    };
  } catch (error) {
    console.error("getCreditList error:", error);
    return { data: "error no 891" };
  }
};

let updatePartiallyPaidInfo = async (body) => {
  try {
    const { DeletableInfo, businessId } = body;
    const collectionIds = DeletableInfo.map((info) => Number(info.collectionId)).filter(
      (id) => Number.isInteger(id) && id > 0
    );
    if (collectionIds.length === 0) {
      return { Message: "Error", Error: "No payment rows to delete" };
    }
    const [rows] = await pool.query(
      `SELECT collectionId, collectionAttachedFiles FROM creditCollection
       WHERE businessId = ? AND collectionId IN (?)`,
      [businessId, collectionIds]
    );
    if (rows.length === 0) {
      return { Message: "Error", Error: "Payment rows not found" };
    }
    await pool.query(
      `DELETE FROM creditCollection WHERE businessId = ? AND collectionId IN (?)`,
      [businessId, collectionIds]
    );
    for (const row of rows) deleteFiles(row.collectionAttachedFiles);
    return { Message: "Success", data: "Updated successfully" };
  } catch (error) {
    console.error("updatePartiallyPaidInfo error:", error);
    return { Type: "error", error: "Internal Server Error" };
  }
};

let confirmPayments = async (body) => {
  try {
    const { textData, attachedFilesName, userID } = body;
    const parsed = JSON.parse(textData);
    const { businessId, creditPaymentDate, collectedAmount, data } = parsed;
    const saleId = Number(data?.dailySalesId);
    const collected = Number(collectedAmount);
    if (!saleId || !Number.isFinite(collected) || collected <= 0) {
      return { Message: "Error", Error: "Collected amount must be greater than 0" };
    }

    // Read the sale from the database, not from the client payload, so the
    // amount owed is always correct and belongs to this business.
    const [saleRows] = await pool.query(
      `SELECT * FROM salesTransaction WHERE saleId = ? AND businessId = ? LIMIT 1`,
      [saleId, businessId]
    );
    if (saleRows.length === 0) {
      return { Message: "Error", Error: "Sale not found" };
    }
    const sale = saleRows[0];
    const totalCredit = Number(sale.creditQty) * Number(sale.unitPrice);
    const [collections] = await pool.query(
      `SELECT collectionAmount FROM creditCollection
       WHERE transactionId = ? AND businessId = ? AND registrationSource = 'Single'`,
      [saleId, businessId]
    );
    const previouslyCollected = collections.reduce(
      (sum, row) => sum + Number(row.collectionAmount || 0),
      0
    );
    const remaining = totalCredit - previouslyCollected;

    if (remaining <= 0) {
      await pool.query(
        `UPDATE salesTransaction SET salesTypeValues = 'Credit paied'
         WHERE saleId = ? AND businessId = ?`,
        [saleId, businessId]
      );
      return {
        Message: "Success",
        data: "You have collected all of your money previously. Now you can't collect money again",
      };
    }
    if (collected > remaining) {
      return {
        Message: "Error",
        Error: "You can't collect money more than remaining amount",
      };
    }

    const newStatus = collected === remaining ? "Credit paied" : "Partially paid";
    await pool.query(
      `UPDATE salesTransaction SET salesTypeValues = ? WHERE saleId = ? AND businessId = ?`,
      [newStatus, saleId, businessId]
    );

    const [response] = await pool.query(
      `INSERT INTO creditCollection
        (collectedBy, collectionDate, collectionAmount, registrationSource, transactionId,
         businessId, targtedProductId, collectionAttachedFiles)
       VALUES (?,?,?,?,?,?,?,?)`,
      [
        userID,
        creditPaymentDate,
        collected,
        "Single",
        saleId,
        businessId,
        sale.ProductId,
        attachedFilesName ?? "No file",
      ]
    );
    if (response.affectedRows > 0) {
      let eirmsReceipt = null;
      if (sale.invoiceId) {
        try {
          const eirmsService = require("./eirms.service");
          eirmsReceipt = await eirmsService.tryIssueCreditCollectionReceipt({
            businessId,
            userId: userID,
            invoiceId: sale.invoiceId,
            collectedAmount: collected,
            remainingAfter: Math.max(0, Number((remaining - collected).toFixed(2))),
            paymentDate: creditPaymentDate,
            isFull: collected === remaining,
          });
        } catch (eirmsErr) {
          console.error("EIRMS credit receipt hook failed:", eirmsErr.message);
          eirmsReceipt = { status: "ERROR", error: eirmsErr.message };
        }
      }
      return { Message: "Success", data: "SUCCESS", ...(eirmsReceipt ? { eirmsReceipt } : {}) };
    }
    return { Message: "Error", Error: "Unable to save payment" };
  } catch (error) {
    console.error("confirmPayments error:", error);
    return { Type: "error", error: "Internal Server Error" };
  }
};

module.exports = { getCreditList, updatePartiallyPaidInfo, confirmPayments };
