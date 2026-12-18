require("dotenv").config();

// Env flags are explicit for production; in non-production they default ON for
// local development, but can always be turned OFF with USE_*=false.
const envFlag = (value, { defaultInDev = false } = {}) => {
  if (value === "true") return true;
  if (value === "false") return false;
  return defaultInDev && process.env.NODE_ENV !== "production";
};

const testOtpEnabled = envFlag(process.env.USE_TEST_OTP, {
  defaultInDev: true,
});
const testOtp = process.env.TEST_OTP || "101010";

const testPasswordEnabled = envFlag(process.env.USE_TEST_PASSWORD, {
  defaultInDev: true,
});
const testPassword = process.env.TEST_PASSWORD || "101010";

const Config = {
  NODE_ENV: process.env.NODE_ENV || "development",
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

module.exports = Config;
