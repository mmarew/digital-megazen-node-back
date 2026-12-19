// SMS delivery for password reset codes.
// Provider: Sent (https://sent.dm) - one HTTP API for SMS.
// Required env vars: SENT_API_KEY, SENT_PROJECT_ID.
// In development without keys the code is logged to the server console only.
const Config = require("../Config/app.config");

const sentEndpoint = () =>
  `https://api.sent.dm/v1/projects/${encodeURIComponent(
    process.env.SENT_PROJECT_ID
  )}/messages`;

const isConfigured = () =>
  Boolean(process.env.SENT_API_KEY && process.env.SENT_PROJECT_ID);

const sendSms = async ({ to, body }) => {
  if (!isConfigured()) {
    if (Config.IS_PRODUCTION) {
      throw new Error("SMS provider is not configured (SENT_API_KEY, SENT_PROJECT_ID).");
    }
    console.log(`[sms:dev] To ${to}: ${body}`);
    return { Message: "Success", data: { skipped: true } };
  }

  const response = await fetch(sentEndpoint(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.SENT_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ to, body, channel: "sms" }),
    signal: AbortSignal.timeout(10000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`SMS provider error ${response.status}: ${text.slice(0, 300)}`);
  }
  return { Message: "Success", data: { skipped: false } };
};

const sendPasswordResetPin = async (phoneNumber, pin) => {
  const minutes = Config.PASSWORD_RESET_TTL_MINUTES;
  return sendSms({
    to: phoneNumber,
    body: `Your MegaZen password reset code is ${pin}. It expires in ${minutes} minutes. Do not share it with anyone.`,
  });
};

module.exports = { sendSms, sendPasswordResetPin, isConfigured };
