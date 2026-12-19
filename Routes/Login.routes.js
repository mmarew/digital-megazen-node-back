const express = require("express");
const rateLimit = require("express-rate-limit");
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

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { Message: "Error", Error: "Too many attempts. Try again later." },
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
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
