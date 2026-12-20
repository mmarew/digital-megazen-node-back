const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

// Unique per run so repeated runs coexist in the same database
const runId = String(Date.now()).slice(-6);

// NEVER hardcode 3000 here — port 3000 belongs to the transport project.
const PORT = process.env.SERVER_PORT || 2020;
const backendURL = `http://127.0.0.1:${PORT}`;

const usersData = {
  owner: {
    fullName: `Test Owner ${runId}`,
    registerPhone: `091100${runId}1`,
    registerPassword: "testPassword1",
    token: null,
    userID: null,
    uniqueId: null,
  },
  employee: {
    fullName: `Test Employee ${runId}`,
    registerPhone: `091100${runId}2`,
    registerPassword: "testPassword2",
    token: null,
    userID: null,
    uniqueId: null,
  },
};

const business = {
  businessName: `megazen_e2e_${runId}`,
  renamedBusinessName: `megazen_e2e_renamed_${runId}`,
  businessId: null,
  businessUUID: null,
  uniqueBusinessName: null,
};

const product = {
  productName: `e2eProduct${runId}`,
  ProductId: null,
  mainProductId: null,
  productsUnitCost: "10",
  productsUnitPrice: "15",
  minimumQty: "5",
};

const expenseItem = {
  Costname: `e2eCost${runId}`,
  costsId: null,
  expenseId: null,
};

const bankDeposit = { bankDepositsId: null, clientSideUniqueId: `dep-${runId}` };

module.exports = {
  runId,
  backendURL,
  PORT,
  usersData,
  business,
  product,
  expenseItem,
  bankDeposit,
};
