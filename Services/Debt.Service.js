const { pool } = require("../Config/db.config");
const { getUniqueBusinessName } = require("../Utility/UniqueBusinessName");
const { deleteFiles } = require("../Utility/DeleteFiles");
const { deletePurchase } = require("./Purchase.service");

let getDebtData = async (body) => {
  try {
    let { businessId, userID, searchTarget } = body;
    let businessName = await getUniqueBusinessName(businessId, userID);
    if (businessName == "you are not owner of this business") {
      return { data: businessName };
    }

    let statuses = ["initial", "partially paid"];
    if (searchTarget == "History") statuses.push("fully paid");
    const [Information] = await pool.query(
      `SELECT p.purchaseId AS dailySalesId, p.businessId, p.ProductId,
        p.mainProductId, p.registeredBy, p.registeredTimeDaily, p.purchaseQty,
        p.brokenQty, p.unitCost, p.purchasePaymentType, p.debtDueDate, p.debtStatus,
        p.Description, p.itemDetailInfo, p.attachedFilesName,
        pr.productName, pr.productsUnitPrice, pr.productsUnitCost, pr.minimumQty
       FROM purchaseTransaction p
       JOIN products pr ON pr.ProductId = p.ProductId
       WHERE p.purchasePaymentType = 'On debt'
         AND p.debtStatus IN (?)
         AND p.businessId = ?`,
      [statuses, businessId]
    );
    const [paiedMoney] = await pool.query(
      `SELECT dp.*, ut.employeeName FROM debtPayment dp
       JOIN usersTable ut ON ut.userId = dp.paierId
       WHERE dp.businessId = ?`,
      [businessId]
    );
    return { Message: "Success", data: Information, paiedMoney };
  } catch (error) {
    console.error("getDebtData error:", error);
    return { Message: "Error", Error: "unable to fetch data" };
  }
};

const updateStatusOfDebt = async ({ dailySalesId, businessId, tobePaid, paidAmount }) => {
  const status =
    Number(tobePaid) - Number(paidAmount) === 0 ? "fully paid" : "partially paid";
  try {
    await pool.query(
      `UPDATE purchaseTransaction SET debtStatus = ? WHERE purchaseId = ? AND businessId = ?`,
      [status, dailySalesId, businessId]
    );
    return { Message: "Success" };
  } catch (error) {
    console.error("updateStatusOfDebt error:", error);
    return { Message: "Error" };
  }
};

const getPaidMoney = async ({ dailySalesId, businessId }) => {
  const [paiedMoney] = await pool.query(
    `SELECT paidAmount FROM debtPayment WHERE dailySalesId = ? AND businessId = ?`,
    [dailySalesId, businessId]
  );
  const previouslyPaidAmount = paiedMoney.reduce(
    (sum, item) => sum + Number(item.paidAmount || 0),
    0
  );
  const [selectData] = await pool.query(
    `SELECT purchaseQty, unitCost FROM purchaseTransaction
     WHERE purchaseId = ? AND businessId = ?`,
    [dailySalesId, businessId]
  );
  if (selectData.length === 0) return null;
  const { purchaseQty, unitCost } = selectData[0];
  return Number(purchaseQty) * Number(unitCost) - previouslyPaidAmount;
};

let confirmDebtPayment = async (body) => {
  try {
    const userID = body.userID;
    const depositData = JSON.parse(body.depositData);
    const {
      paidAmount,
      paidDate,
      Descriptions,
      businessId,
      paymentType,
      dailySalesId,
    } = depositData;
    const amount = Number(paidAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { Message: "Error", Error: "Paid amount must be greater than 0" };
    }

    const [purchaseRows] = await pool.query(
      `SELECT purchaseId, ProductId FROM purchaseTransaction
       WHERE purchaseId = ? AND businessId = ? AND purchasePaymentType = 'On debt' LIMIT 1`,
      [dailySalesId, businessId]
    );
    if (purchaseRows.length === 0) {
      return { Message: "Error", Error: "Debt record not found" };
    }

    const tobePaid = await getPaidMoney({ dailySalesId, businessId });
    if (tobePaid === null) {
      return { Message: "Error", Error: "Debt record not found" };
    }
    if (amount > Number(tobePaid)) {
      return {
        Message: "Error",
        Error: `Your current paid amount ${amount} is greater than the remaining debt ${tobePaid}`,
      };
    }

    const [results] = await pool.query(
      `INSERT INTO debtPayment
        (dailySalesId, paierId, paidAmount, paidDate, Descriptions, businessId,
         productId, paymentType, attachedDebtPaymbentFilesName)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        dailySalesId,
        userID,
        amount,
        paidDate,
        Descriptions ?? null,
        businessId,
        purchaseRows[0].ProductId,
        paymentType ?? null,
        body.attachedFilesName ?? "No file",
      ]
    );
    if (results.affectedRows === 0) {
      return { Message: "Error", Error: "unable to register payment data" };
    }

    const updateResponse = await updateStatusOfDebt({
      dailySalesId,
      businessId,
      tobePaid,
      paidAmount: amount,
    });
    if (updateResponse.Message !== "Success") {
      return { Message: "Error", Error: "unable to register payment data" };
    }
    if (Number(tobePaid) === amount) {
      return { Message: "Success", data: "You have paid all the debt" };
    }
    return { Message: "Success", data: "you have paid part of the debt" };
  } catch (error) {
    console.error("confirmDebtPayment error:", error);
    return { Message: "Error", Error: "unable to register payment data" };
  }
};

const deletePaidMoneyData = async (body) => {
  try {
    const { paymentId, businessId } = body;
    const [paymentRows] = await pool.query(
      `SELECT * FROM debtPayment WHERE paymentId = ? AND businessId = ? LIMIT 1`,
      [paymentId, businessId]
    );
    if (paymentRows.length === 0) {
      return { Message: "Error", Error: "Payment not found" };
    }
    const payment = paymentRows[0];
    await pool.query(
      `DELETE FROM debtPayment WHERE paymentId = ? AND businessId = ?`,
      [paymentId, businessId]
    );
    deleteFiles(payment.attachedDebtPaymbentFilesName);

    const tobePaid = await getPaidMoney({
      dailySalesId: payment.dailySalesId,
      businessId,
    });
    if (tobePaid !== null) {
      await updateStatusOfDebt({
        dailySalesId: payment.dailySalesId,
        businessId,
        tobePaid,
        paidAmount: 0,
      });
    }
    return { Message: "Success", data: "deleted" };
  } catch (error) {
    console.error("deletePaidMoneyData error:", error);
    return { Message: "Error", Error: "unable to delete payment data" };
  }
};

let deleteDebtData = async (body) => {
  try {
    const { deletableItem, businessId, userID } = body;
    const dailySalesId = deletableItem?.dailySalesId;
    const [purchaseRows] = await pool.query(
      `SELECT purchaseId FROM purchaseTransaction WHERE purchaseId = ? AND businessId = ? LIMIT 1`,
      [dailySalesId, businessId]
    );
    if (purchaseRows.length === 0) {
      return { Message: "Error", Error: "Debt record not found" };
    }
    await pool.query(
      `DELETE FROM debtPayment WHERE dailySalesId = ? AND businessId = ?`,
      [dailySalesId, businessId]
    );
    // deletePurchase also stores an archive copy and rebuilds stock.
    const deleted = await deletePurchase(dailySalesId, businessId, userID);
    if (deleted.Message !== "Success") {
      return { Message: "Error", Error: deleted.Error || "unable to delete payment data" };
    }
    return { Message: "Success", data: "deleted" };
  } catch (error) {
    console.error("deleteDebtData error:", error);
    return { Message: "Error", Error: "unable to delete payment data" };
  }
};

module.exports = {
  getDebtData,
  confirmDebtPayment,
  deletePaidMoneyData,
  deleteDebtData,
};
