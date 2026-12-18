const tokenKey = process.env.tokenKey;
const { pool } = require("../Config/db.config");
const { getUniqueBusinessName } = require("../Utility/UniqueBusinessName");
const jwt = require("jsonwebtoken");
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
    console.log("searchTarget", searchTarget, " ProductId", ProductId);
    console.log("creditSearchTarget", creditSearchTarget);
    // return;
    businessName = await getUniqueBusinessName(businessId, userId);
    if (businessName == "you are not owner of this business") {
      return { data: businessName };
    }
    const salesStatuses = ["On credit", "Partially paied", "Partially paid"];
    if (creditSearchTarget == "History") salesStatuses.push("Credit paied");

    // Credit sales live in salesTransaction. Aliases keep the old response
    // shape the credit screens expect.
    const selectSaleColumns = `s.saleId AS dailySalesId, s.businessId, s.ProductId, s.mainProductId,
      s.registeredBy, s.registeredTimeDaily, s.cashQty AS salesQty, s.creditQty AS creditsalesQty,
      s.unitPrice, s.salesTypeValues, s.creditPaymentDate, s.brokenQty, s.Description,
      s.itemDetailInfo, s.attachedFilesName, s.registeredTimeDaily,
      p.productName, p.productsUnitPrice, p.productsUnitCost, p.minimumQty`;

    let creditConditions = [
      `s.businessId = ?`,
      `s.salesTypeValues IN (?)`,
    ];
    const creditValues = [businessId, salesStatuses];
    if (fromDate !== "notInDateRange" && toDate !== "notInDateRange") {
      creditConditions.push(`s.registeredTimeDaily BETWEEN ? AND ?`);
      creditValues.push(fromDate, toDate);
    }
    if (searchTarget == "Single items Buy And Sell") {
      creditConditions.push(`s.ProductId = ?`);
      creditValues.push(ProductId);
    }
    const SelectOnCreditFromDaily = `SELECT ${selectSaleColumns}
      FROM salesTransaction s
      JOIN products p ON p.ProductId = s.ProductId
      WHERE ${creditConditions.join(" AND ")}`;

    const [Information] = await pool.query(SelectOnCreditFromDaily, creditValues);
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
    const partiallyPaidInTotal = [...FromSingleSales];
    return {
      partiallyPaidInTotal,

      soldInDaily_SoldOncredits,
    };
  } catch (error) {
    console.log("error", error);
    return { data: "error no 891" };
  }
};
let updatePartiallyPaidInfo = async (body) => {
  try {
    // console.log("in updatePartiallyPaidInfo body", body);
    // return;
    const { DeletableInfo } = body;
    const sanitizedCollectionIds = DeletableInfo.map((info) =>
      String(info.collectionId).replace(/'/g, "\\'")
    );
    let { collectionAttachedFiles } = DeletableInfo[0];
    // console.log("collectionAttachedFiles", collectionAttachedFiles);
    // return;
    const sql = `DELETE FROM creditCollection WHERE collectionId IN (?)`;
    await pool.query(sql, [sanitizedCollectionIds]);
    deleteFiles(collectionAttachedFiles);
    return { Message: "Success", data: "Updated successfully" };
  } catch (error) {
    console.error(error);
    return { Type: "error", error: "Internal Server Error" };
  }
};
let confirmPayments = async (body) => {
  try {
    let { textData, attachedFilesName } = body;
    console.log("attachedFilesName", attachedFilesName);
    // return;
    textData = JSON.parse(textData);
    const {
      businessId,
      userID,
      creditPaymentDate,
      collectedAmount,
      data: { dailySalesId, ProductId, creditsalesQty, unitPrice },
    } = textData;

    let previouslycollectedAmount = 0;

    const selectQuery = `SELECT * FROM creditCollection WHERE transactionId = ? AND businessId = ? AND registrationSource = 'Single'`;
    const [results] = await pool.query(selectQuery, [dailySalesId, businessId]);

    results.forEach((result) => {
      previouslycollectedAmount += Number(result.collectionAmount);
    });

    const SalesIncredit = creditsalesQty * unitPrice;
    const tobeCollected = SalesIncredit - previouslycollectedAmount;

    if (tobeCollected <= 0) {
      await pool.query(
        `UPDATE salesTransaction SET salesTypeValues='Credit paied' WHERE saleId=?`,
        [dailySalesId]
      );
      return {
        data: `You have collected all of your money previously. Now you can't collect money again`,
      };
    }

    if (Number(collectedAmount) > tobeCollected) {
      return {
        data: `You can't collect money more  than remaining amount`,
      };
    }

    if (tobeCollected === Number(collectedAmount)) {
      await pool.query(
        `UPDATE salesTransaction SET salesTypeValues='Credit paied' WHERE saleId=?`,
        [dailySalesId]
      );
    } else if (tobeCollected > Number(collectedAmount)) {
      await pool.query(
        `UPDATE salesTransaction SET salesTypeValues='Partially paid' WHERE saleId=?`,
        [dailySalesId]
      );
    }

    const InsertQuery = `INSERT INTO creditCollection (collectedBy,collectionDate, collectionAmount, transactionId,  businessId, targtedProductId,collectionAttachedFiles ) 
    VALUES (?,?,?,?,?,?,?)`;

    const [response] = await pool.query(InsertQuery, [
      userID,
      creditPaymentDate,
      collectedAmount,
      dailySalesId,
      businessId,
      ProductId,
      attachedFilesName ?? null,
    ]);
    console.log("response9999999999", response);
    if (response.affectedRows > 0) {
      return { Message: "success", data: "SUCCESS" };
    }
    console.log("response====", response);
  } catch (error) {
    console.error(error);
    return { Type: "error", error: "Internal Server Error" };
  }
};
module.exports = { getCreditList, updatePartiallyPaidInfo, confirmPayments };
