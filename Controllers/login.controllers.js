const loginService = require("../Services/login.service");

let login = async (req, res) => {
  try {
    const { phoneNumber, Password } = req.body;
    const result = await loginService.login(phoneNumber, Password);
    if (result.Message == "Error") return res.status(result.statusCode || 400).json(result);
    return res.json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

let verifyLoginController = async (req, res) => {
  const result = await loginService.verifyLogin(req.body);
  res.json(result);
};

let verifyPin = async (req, res) => {
  const result = await loginService.verifyPin(req.body);
  if (result.Message == "Error") return res.status(400).json(result);
  return res.json(result);
};

let forgetRequest = async (req, res) => {
  const result = await loginService.forgetRequest(req.body);
  if (result.Message == "Error") return res.status(400).json(result);
  return res.json(result);
};

let updateChangeInpassword = async (req, res) => {
  const result = await loginService.updateChangeInpassword(req.body);
  if (result.Message == "Error") return res.status(400).json(result);
  return res.json(result);
};

module.exports = {
  updateChangeInpassword,
  forgetRequest,
  login,
  verifyLoginController,
  verifyPin,
};
