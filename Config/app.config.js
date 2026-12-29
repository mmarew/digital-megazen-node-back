require("dotenv").config();
const path = require("path");

// Dev/test auth shortcuts. Default ON in non-production for local dev
// convenience, explicitly disableable with USE_*=false, and always blocked by
// assertProductionSafety() when NODE_ENV=production.
const envFlag = (value, { defaultInDev = false } = {}) => {
  if (value === "true") return true;
  if (value === "false") return false;
  return defaultInDev && process.env.NODE_ENV !== "production";
};

const testOtpEnabled = envFlag(process.env.USE_TEST_OTP, { defaultInDev: true });
const testOtp = process.env.TEST_OTP || "101010";

const testPasswordEnabled = envFlag(process.env.USE_TEST_PASSWORD, {
  defaultInDev: true,
});
const testPassword = process.env.TEST_PASSWORD || "soor";

const parseCsv = (value) =>
  String(value || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

const defaultAllowedClients = [
  "http://localhost:3000",
  "http://localhost:5173",
  "http://localhost:8081",
];

const allowedClients = parseCsv(process.env.ALLOWED_CLIENTS);
const allowedWsClients = parseCsv(process.env.ALLOWED_WS_CLIENTS);

const Config = {
  NODE_ENV: process.env.NODE_ENV || "development",
  IS_PRODUCTION: process.env.NODE_ENV === "production",
  PORT: Number(process.env.SERVER_PORT) || 2020,
  TOKEN_KEY: process.env.tokenKey,
  ALLOWED_CLIENTS: allowedClients.length ? allowedClients : defaultAllowedClients,
  // Shared disk path for uploaded files. Set UPLOAD_DIR on all servers so
  // every Node process reads and writes the same files.
  UPLOAD_DIR: path.resolve(__dirname, "..", process.env.UPLOAD_DIR || "uploads"),
  // WS SMS gateway is local/dev-only by default.
  ALLOWED_WS_CLIENTS: allowedWsClients,
  PASSWORD_RESET_TTL_MINUTES: Number(process.env.PASSWORD_RESET_TTL_MINUTES) || 10,
  PASSWORD_RESET_MAX_ATTEMPTS: Number(process.env.PASSWORD_RESET_MAX_ATTEMPTS) || 5,
  SANTIMPAY: {
    MERCHANT_ID: process.env.SANTIMPAY_MERCHANT_ID || "",
    PRIVATE_KEY: process.env.SANTIMPAY_PRIVATE_KEY || "",
    WEBHOOK_PUBLIC_KEY: process.env.SANTIMPAY_WEBHOOK_PUBLIC_KEY || "",
    BASE_URL: process.env.SANTIMPAY_BASE_URL || "",
    WEBHOOK_URL: process.env.SANTIMPAY_WEBHOOK_URL || "",
    SUCCESS_REDIRECT_URL: process.env.SANTIMPAY_SUCCESS_REDIRECT_URL || "",
    FAILURE_REDIRECT_URL: process.env.SANTIMPAY_FAILURE_REDIRECT_URL || "",
    CANCEL_REDIRECT_URL: process.env.SANTIMPAY_CANCEL_REDIRECT_URL || "",
  },
  EIRMS: {
    BASE_URL: (process.env.MOR_BASE_URL || "https://core.mor.gov.et").replace(/\/+$/, ""),
    TIMEOUT_MS: Number(process.env.MOR_TIMEOUT_MS) || 30000,
    MASTER_KEY: process.env.EIRMS_MASTER_KEY || "",
  },
  TEST: {
    OTP_ENABLED: testOtpEnabled,
    OTP: testOtp,
    PASSWORD_ENABLED: testPasswordEnabled,
    PASSWORD: testPassword,
    matchesOtp: (value) =>
      testOtpEnabled && String(value) === String(testOtp),
    matchesPassword: (value) =>
      testPasswordEnabled && String(value) === String(testPassword),
  },
};

const assertProductionSafety = () => {
  const errors = [];
  if (!Config.TOKEN_KEY || Config.TOKEN_KEY === "your_secret_token_key_here") {
    errors.push("tokenKey must be set to a strong secret.");
  }
  if (Config.TEST.OTP_ENABLED) {
    errors.push("USE_TEST_OTP must be false in production.");
  }
  if (Config.TEST.PASSWORD_ENABLED) {
    errors.push("USE_TEST_PASSWORD must be false in production.");
  }
  if (!process.env.SENT_API_KEY || !process.env.SENT_PROJECT_ID) {
    errors.push("SENT_API_KEY and SENT_PROJECT_ID must be set in production.");
  }
  if (
    !Config.SANTIMPAY.MERCHANT_ID ||
    !Config.SANTIMPAY.PRIVATE_KEY ||
    !Config.SANTIMPAY.WEBHOOK_URL ||
    !Config.SANTIMPAY.SUCCESS_REDIRECT_URL ||
    !Config.SANTIMPAY.FAILURE_REDIRECT_URL ||
    !Config.SANTIMPAY.CANCEL_REDIRECT_URL
  ) {
    errors.push("SantimPay merchant id, private key, webhook URL, and redirect URLs must be set in production.");
  }
  const hasLocalOrigin = Config.ALLOWED_CLIENTS.some((origin) =>
    /localhost|127\.0\.0\.1/i.test(origin)
  );
  if (hasLocalOrigin && !process.env.ALLOW_LOCALHOST_IN_PRODUCTION) {
    errors.push("ALLOWED_CLIENTS contains localhost in production.");
  }
  return errors;
};

Config.assertProductionSafety = assertProductionSafety;

module.exports = Config;

