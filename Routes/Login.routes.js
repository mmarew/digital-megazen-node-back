const express = require("express");
const rateLimit = require("express-rate-limit");
const Router = express.Router();
const loginController = require("../Controllers/login.controllers");
const { authMiddleware } = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const Config = require("../Config/app.config");
const {
  login,
  verifyLogin,
  verifyPin,
  forgetRequest,
  updateChangeInpassword,
} = require("../Validations/Login.schema");

const skipInTestMode = () => Config.TEST.OTP_ENABLED || Config.TEST.PASSWORD_ENABLED;

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  skip: skipInTestMode,
  standardHeaders: true,
  legacyHeaders: false,
  message: { Message: "Error", Error: "Too many attempts. Try again later." },
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  skip: skipInTestMode,
  standardHeaders: true,
  legacyHeaders: false,
  message: { Message: "Error", Error: "Too many attempts. Try again later." },
});

Router.post("/Login/", loginLimiter, validator(login), loginController.login);
Router.post(
  "/Login/verifyLogin/",
  authMiddleware,
  validator(verifyLogin),
  loginController.verifyLoginController
);

Router.post("/verifyPin", resetLimiter, validator(verifyPin), loginController.verifyPin);
Router.post(
  "/forgetRequest",
  resetLimiter,
  validator(forgetRequest),
  loginController.forgetRequest
);
Router.post(
  "/updateChangeInpassword/",
  resetLimiter,
  validator(updateChangeInpassword),
  loginController.updateChangeInpassword
);

module.exports = Router;
