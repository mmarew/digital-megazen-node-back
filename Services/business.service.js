const database = require("../Database");
const { pool } = require("../Config/db.config");
const {
  getActiveSubscription,
  getPlanByCode,
  createTrialForFirstBusiness,
  syncBusinessPlan,
} = require("./subscription.service");
require("dotenv").config();
////////////////////
const date = new Date();
const year = date.getFullYear();
const month = String(date.getMonth() + 1).padStart(2, "0");
const day = String(date.getDate()).padStart(2, "0");
const hour = String(date.getHours()).padStart(2, "0");
const minute = String(date.getMinutes()).padStart(2, "0");

const fullTime = `${year}-${month}-${day} ${hour}:${minute}`;

let createBusiness = async (body) => {
  let { businessName, userID, createdDate } = body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [Results] = await conn.query(
      `SELECT BusinessID FROM Business WHERE BusinessName = ? AND ownerId = ? LIMIT 1`,
      [businessName, userID]
    );
    if (Results.length > 0) {
      await conn.rollback();
      return { Message: "Error", Error: "already created business" };
    }
    const [[ownedRows]] = await conn.query(
      `SELECT COUNT(*) AS total FROM Business WHERE ownerId = ?`,
      [userID]
    );
    const ownedCount = Number(ownedRows.total);

    let activeSub = await getActiveSubscription(conn, userID, { forUpdate: true });
    const [[historyRow]] = await conn.query(
      `SELECT COUNT(*) AS total FROM customerSubscription WHERE customerId = ?`,
      [userID]
    );
    const hadSubscription = Number(historyRow.total) > 0;

    if (!activeSub) {
      if (hadSubscription || ownedCount > 0) {
        await conn.rollback();
        return {
          Message: "Error",
          Error: "Your subscription has ended. Buy a plan to create another business.",
          code: "SUBSCRIPTION_REQUIRED",
          statusCode: 402,
        };
      }
    } else {
      const plan = await getPlanByCode(conn, activeSub.planCode);
      if (!plan || ownedCount >= Number(plan.maxBusinesses)) {
        await conn.rollback();
        return {
          Message: "Error",
          Error: `Your ${plan ? plan.planName : activeSub.planCode} plan allows ${plan ? plan.maxBusinesses : 0} business. Upgrade your plan to add more.`,
          code: "PLAN_LIMIT_REACHED",
          statusCode: 402,
        };
      }
    }

    const created = await database.createBusiness({
      businessName,
      ownerId: userID,
      source: fullTime,
      createdDate,
      plan: activeSub ? activeSub.planCode : "trial",
      planExpiresAt: activeSub ? activeSub.endDate : null,
      executor: conn,
    });
    if (created.Message === "Error") {
      await conn.rollback();
      return created;
    }

    if (!hadSubscription) {
      await createTrialForFirstBusiness(conn, userID, userID);
    } else if (activeSub) {
      await syncBusinessPlan(conn, userID);
    }

    await conn.commit();
    return { Message: "Success", data: "Business created successfully" };
  } catch (error) {
    await conn.rollback();
    console.error("createBusiness error:", error);
    return { Message: "Error", Error: "Unable to create business" };
  } finally {
    conn.release();
  }
};

let deleteBusiness = async (body) => {
  let responces = await database.deleteBusiness(body);
  return responces;
};

let getBusiness = async (userID) => {
  try {
    let getBusiness = `SELECT * FROM Business, usersTable WHERE ownerId = ? and usersTable.userId = Business.ownerId`;
    let myBusiness = "";
    let employeerBusiness = "";
    let [rows] = await pool.query(getBusiness, [userID]);
    myBusiness = rows;
    let getEmployeerBusiness = `SELECT * FROM employeeTable, Business, usersTable WHERE userIdInEmployee = ? AND Business.BusinessID = employeeTable.BusinessIDEmployee and Business.ownerId = usersTable.userId`;
    let [row1] = await pool.query(getEmployeerBusiness, [userID]);
    employeerBusiness = row1;
    return { myBusiness, employeerBusiness };
  } catch (err) {
    console.error(err);
    return { error: "Invalid token" };
  }
};
// Resolves a public business UUID to the internal business context, but only
// if the authenticated user owns the business or is an employee of it. The
// numeric BusinessID is returned here (not in the URL) for legacy API calls.
let getBusinessByUUID = async (businessUUID, userID) => {
  try {
    const [owned] = await pool.query(
      `SELECT BusinessID, businessUUID, BusinessName, ownerId, 'myBusiness' AS openedBusiness
       FROM Business WHERE businessUUID = ? AND ownerId = ? LIMIT 1`,
      [businessUUID, userID]
    );
    if (owned.length > 0) {
      const row = owned[0];
      return {
        businessId: row.BusinessID,
        businessUUID: row.businessUUID,
        businessName: row.BusinessName,
        businessOwnreId: row.ownerId,
        openedBusiness: row.openedBusiness,
      };
    }
    const [employed] = await pool.query(
      `SELECT b.BusinessID, b.businessUUID, b.BusinessName, b.ownerId,
              e.employeeRole, 'employersBusiness' AS openedBusiness
       FROM employeeTable e
       INNER JOIN Business b ON b.BusinessID = e.BusinessIDEmployee
       WHERE b.businessUUID = ? AND e.userIdInEmployee = ? LIMIT 1`,
      [businessUUID, userID]
    );
    if (employed.length > 0) {
      const row = employed[0];
      return {
        businessId: row.BusinessID,
        businessUUID: row.businessUUID,
        businessName: row.BusinessName,
        businessOwnreId: row.ownerId,
        employeeRole: row.employeeRole,
        openedBusiness: row.openedBusiness,
      };
    }
    return null;
  } catch (err) {
    console.error("getBusinessByUUID error:", err);
    return null;
  }
};

let updateBusinessName = async (body) => {
  let { businessname, targetBusinessId, userID } = body;
  try {
    const query_updateBusinessName =
      "UPDATE Business SET businessName = ? WHERE businessId = ? AND ownerId = ?";
    const values_updateBusinessName = [businessname, targetBusinessId, userID];
    let results = await pool.query(
      query_updateBusinessName,
      values_updateBusinessName
    );

    return { data: "updated successfully" };
  } catch (error) {
    console.log(error);
    return { error };
  }
};
let removeEmployeersBusiness = async (body) => {
  try {
    const { userID, businessId } = body;
    const getEmployeerBusiness = `SELECT * FROM employeeTable WHERE userIdInEmployee = ? AND BusinessIDEmployee = ?`;
    const getEmployeerBusinessValues = [userID, businessId];
    if (userID === null || businessId === null) {
      return { data: "NoDataLikeThis" };
    }
    const [results] = await pool.query(
      getEmployeerBusiness,
      getEmployeerBusinessValues
    );

    if (results.length > 0) {
      const deleteData = `DELETE FROM employeeTable WHERE userIdInEmployee = ? AND BusinessIDEmployee = ?`;
      const deleteDataValues = [userID, businessId];

      const [resultOfDelete] = await pool.query(deleteData, deleteDataValues);

      if (resultOfDelete.affectedRows > 0) {
        return { data: resultOfDelete };
      } else {
        return { data: "alreadyDeleted" };
      }
    } else {
      return { data: "NoDataLikeThis" };
    }
  } catch (error) {
    console.error("Error in removeEmployeersBusiness:", error);
    return res.status(500).json({ data: "Internal Server Error" });
  }
};
module.exports = {
  removeEmployeersBusiness,
  createBusiness,
  getBusiness,
  getBusinessByUUID,
  deleteBusiness,
  updateBusinessName,
};
