const { pool } = require("../Config/db.config");
let getUniqueBusinessName = async (businessId, userID) => {
  try {
    let getBusinessData = `select * from Business where BusinessID=? and ownerId=?`;
    // userIdInEmployee int,BusinessIDEmployee int, employerId
    let selectAsEmployee = `select * from employeeTable,Business where userIdInEmployee=? and BusinessIDEmployee=? and BusinessID=BusinessIDEmployee`;
    let [businessData] = await pool.query(getBusinessData, [businessId, userID]);
    if (businessData.length == 0) {
      // check if u r employee
      let [employeeResult] = await pool.query(selectAsEmployee, [
        userID,
        businessId,
      ]);
      if (employeeResult.length > 0) {
        let { uniqueBusinessName } = employeeResult[0];
        return uniqueBusinessName;
      }
      return "you are not owner of this business";
    }

    let { uniqueBusinessName } = businessData[0];
    return uniqueBusinessName;
  } catch (error) {
    console.log("error", error);
    return "Error in server 456";
  }
};
module.exports.getUniqueBusinessName = getUniqueBusinessName;
