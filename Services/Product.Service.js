const { pool } = require("../Config/db.config");
const { getUniqueBusinessName } = require("../Utility/UniqueBusinessName");
const { CurrentYMD } = require("../DateFormatter.js");
let addProducts = async (body) => {
  try {
    const rowData = body;
    const {
      businessId,
      userID,
      minimumQty,
      productUnitPrice,
      productUnitCost,
      productName,
      productRegistrationDate,
    } = rowData;

    const selectBusiness = `SELECT * FROM Business WHERE businessId = ?`;
    const [businessRows] = await pool.query(selectBusiness, [businessId]);

    if (businessRows.length === 0) {
      return { data: "businessNotFound", businessId };
    }

    const business = businessRows[0];

    if (business.ownerId !== userID) {
      return { data: "notAllowedFroYou" };
    }

    const businessName = business.uniqueBusinessName;
    const selectProduct = `SELECT productName FROM products WHERE productName = ? and Status = 'active' AND businessId = ?`;
    const [productRows] = await pool.query(selectProduct, [
      productName,
      businessId,
    ]);

    if (productRows.length === 0) {
      const insertProduct = `INSERT INTO products (registeredBy, productRegistrationDate, productsUnitCost, productsUnitPrice, productName, minimumQty, Status, businessId) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
      let [insertValues] = await pool.query(insertProduct, [
        userID,
        productRegistrationDate,
        productUnitCost,
        productUnitPrice,
        productName,
        minimumQty,
        "active",
        businessId,
      ]);
      console.log("insertValues", insertValues);
      if (insertValues.affectedRows > 0) {
        let { insertId } = insertValues;
        let updateMainProductID = `UPDATE products SET mainProductId = ? WHERE ProductId = ? AND businessId = ?`;
        let [updateId] = await pool.query(updateMainProductID, [
          insertId,
          insertId,
          businessId,
        ]);
        if (updateId.affectedRows > 0)
          return { Message: "Success", data: "productIsAdded" };
        else return { Message: "Error", Error: "Internal Server Error" };
      }
    } else {
      return { Message: "Error", Error: "Product is already added before" };
    }
  } catch (error) {
    console.error(error);

    return { Message: "Error", Error: "Internal Server Error" };
  }
};
const searchProducts = async (body, query) => {
    try {
      let businessName = "";
      let { toDate, fromDate, selectSearches, productName, businessId } = query;
      let { userID } = body;
      businessName = await getUniqueBusinessName(businessId, userID);
      if (businessName === "you are not owner of this business") {
        return { data: "Error", Error: businessName };
      }
      let selectProducts = `select * from products where (Status='active' || Status IS NULL) and businessId = ?`;
      const [rows] = await pool.query(selectProducts, [businessId]);
      return { products: rows };
    } catch (error) {
      console.log("Error", error);
      return { Error: error.message };
    }
  },
  deleteProducts = async (body) => {
    try {
      let { ProductId, mainProductId, businessId, userID, userPassword } = body;
      let businessName = await getUniqueBusinessName(businessId, userID);
      if (
        businessName === "you are not the owner of this business" ||
        businessName === `Error in server 456`
      ) {
        return { data: businessName };
      }
      let select = `select * from usersTable where userId = ?`;
      let [rows] = await pool.query(select, [userID]);
      if (rows.length == 0) {
        return {
          data: "Error",
          Messages: "Your are not allowed to do this action",
        };
      }

      let deleteData = `update products set status = 'deleted', changedAt = NOW(), changedBy = ? WHERE ProductId = ? AND businessId = ?`;
      if (mainProductId == null) mainProductId = ProductId;

      let [results] = await pool.query(deleteData, [
        userID,
        ProductId,
        businessId,
      ]);
      return { data: results };
    } catch (error) {
      console.log("error", error);
    }
  },
  updateProducts = async (body) => {
    try {
      let {
        businessId,
        userID,
        id,
        productName,
        productPrice,
        productCost,
        minimumQty,
      } = body;
      let businessName = await getUniqueBusinessName(businessId, userID);
      if (
        businessName === "you are not the owner of this business" ||
        businessName === `Error in server 456`
      ) {
        return { data: businessName };
      }
      // Retrieve current product details
      const [currentProductResult] = await pool.query(
        `SELECT * FROM products WHERE ProductId = ? AND businessId = ?`,
        [id, businessId]
      );
      const currentProduct = currentProductResult[0];

      // Insert updated product as a new entry with historical data
      const insertQuery = `
            INSERT INTO products 
                (productRegistrationDate, productsUnitCost, productsUnitPrice, productName, minimumQty, mainProductId, prevUnitCost, prevUnitPrice, prevProductName, prevMinimumQty, Status, businessId)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;
      const insertValues = [
        CurrentYMD,
        productCost,
        productPrice,
        productName,
        minimumQty,
        currentProduct.mainProductId || currentProduct.ProductId,
        currentProduct.productsUnitCost,
        currentProduct.productsUnitPrice,
        currentProduct.productName,
        currentProduct.minimumQty,
        "active",
        businessId,
      ];
      await pool.query(insertQuery, insertValues);

      // Mark the current product as changed
      await pool.query(
        `UPDATE products SET status = 'changed' WHERE ProductId = ? AND businessId = ?`,
        [id, businessId]
      );

      return { data: "Updated successfully" };
    } catch (error) {
      console.error("Error in updateProducts:", error);
      return { error: "Unable to update products" };
    }
  },
  registrableProductsServices = async (body) => {
    try {
      let productName = body.searchInput;
      let { businessId, Target, userID } = body;
      let businessName = await getUniqueBusinessName(businessId, userID);
      if (
        businessName === "you are not the owner of this business" ||
        businessName === `Error in server 456`
      ) {
        return { data: businessName };
      }
      let query = `SELECT * FROM products WHERE productName LIKE ? and Status=? AND businessId=?`;
      let values = [
        "%" + productName + "%",
        "active",
        businessId,
      ];

      if (Target === "All Products") {
        query = `SELECT * FROM products WHERE Status=? AND businessId=?`;
        values = ["active", businessId];
      }

      const [rows] = await pool.query(query, values);
      return { data: rows };
    } catch (error) {
      console.error("An error occurred:", error);
      return { data: "Error", Error: error.message };
    }
  },
  getRegisteredProducts = async (body) => {
    try {
      let { userID, BusinessId, businessName } = body;
      businessName = await getUniqueBusinessName(BusinessId, userID);
      if (businessName == "you are not owner of this business") {
        return businessName;
      }
      let select = "SELECT * FROM products where Status='active' AND businessId=?";
      let [rows] = await pool.query(select, [BusinessId]);
      return { data: rows };
    } catch (error) {
      console.log("error", error);
      return { data: "Error" };
    }
  };
module.exports = {
  addProducts,
  searchProducts,
  deleteProducts,
  updateProducts,
  registrableProductsServices,
  getRegisteredProducts,
};
