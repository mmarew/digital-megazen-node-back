const express = require("express");
const Router = express.Router();
const loginController = require("../Controllers/login.controllers");
const { authMiddleware } = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const {
  login,
  verifyLogin,
  verifyPin,
  forgetRequest,
  updateChangeInpassword,
} = require("../Validations/Login.schema");

Router.post("/Login/", validator(login), loginController.login);
Router.post(
  "/Login/verifyLogin/",
  authMiddleware,
  validator(verifyLogin),
  loginController.verifyLoginController
);

Router.get("/requestPasswordReset/", loginController.requestPasswordReset);
Router.post("/verifyPin", validator(verifyPin), loginController.verifyPin);
Router.post(
  "/forgetRequest",
  validator(forgetRequest),
  loginController.forgetRequest
);
Router.post(
  "/updateChangeInpassword/",
  validator(updateChangeInpassword),
  loginController.updateChangeInpassword
);

module.exports = Router;
