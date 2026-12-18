const express = require("express");
const Router = express.Router();
const ProductsData = require("./Products.routes.js");
const Credit = require("./Credit.routes.js");
const Business = require("./Business.routes.js");
const MaxMin = require("./MaxMin.Routes.js");
const Expences = require("./Expences.routes.js");
const Employee = require("./Employee.routes.js");
const Transaction = require("./Transaction.routes.js");
const Login = require("./Login.routes.js");
const User = require("./Users.Routes.js");
const Debt = require("./Debt.routes.js");
const bankDeposite = require("./BankDeposit.routes.js");

Router.use(bankDeposite);
Router.use(Debt);
Router.use(User);
Router.use(MaxMin);
Router.use(Login);
Router.use(Expences);
Router.use(ProductsData);
Router.use(Transaction);
Router.use(Credit);
Router.use(Business);
Router.use(Employee);
module.exports = Router;

