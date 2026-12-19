const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const Config = require("../Config/app.config");
const { AppError } = require("../Utility/AppError");

const PRODUCTION_BASE_URL = "https://services.santimpay.com/api/v1/gateway";

// SantimPay production public key. Override with SANTIMPAY_WEBHOOK_PUBLIC_KEY
// when SantimPay rotates keys or in tests.
const DEFAULT_SANTIMPAY_PUBLIC_KEY = `
-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEolRRlv+Mb6VLwSe1fPIL0O570Al2
jvTIJQdQVjj4z354gSJ3oBUI5JQXDW3pPSfqhCXyuqu3xsqJVapup3RpuA==
-----END PUBLIC KEY-----
`.trim();

const normalizePem = (value) => {
  if (!value || typeof value !== "string") return "";
  return value.replace(/[`"']/g, "").replace(/\\n/g, "\n").trim();
};

const formatPhone = (phoneNumber) => {
  if (!phoneNumber) return null;
  let clean = String(phoneNumber).replace(/\D/g, "");
  if (clean.startsWith("0")) clean = clean.slice(1);
  if (clean.startsWith("251")) clean = clean.slice(3);
  if (clean.length === 9) return `+251${clean}`;
  return clean ? `+${clean}` : null;
};

const getClient = () => {
  const { MERCHANT_ID, PRIVATE_KEY, BASE_URL } = Config.SANTIMPAY;
  if (!MERCHANT_ID || !PRIVATE_KEY) {
    throw new AppError("SantimPay is temporarily unavailable.", 502);
  }
  const privateKey = normalizePem(PRIVATE_KEY);
  let fallbackPublicKey = null;
  try {
    fallbackPublicKey = crypto
      .createPublicKey(privateKey)
      .export({ type: "spki", format: "pem" });
  } catch (error) {
    throw new AppError("SantimPay is temporarily unavailable.", 502);
  }
  const publicKey =
    normalizePem(Config.SANTIMPAY.WEBHOOK_PUBLIC_KEY) || DEFAULT_SANTIMPAY_PUBLIC_KEY;
  return {
    merchantId: MERCHANT_ID,
    privateKey,
    publicKey,
    fallbackPublicKey,
    baseUrl: BASE_URL || PRODUCTION_BASE_URL,
  };
};

const signES256 = (payload, privateKey) => {
  const stringified =
    typeof payload === "string" ? payload : JSON.stringify(payload);
  return jwt.sign(stringified, privateKey, { algorithm: "ES256" });
};

const generatePaymentUrl = async ({ id, amount, paymentReason, phoneNumber = "" }) => {
  let client;
  try {
    client = getClient();
  } catch (error) {
    throw error;
  }
  const {
    WEBHOOK_URL,
    SUCCESS_REDIRECT_URL,
    FAILURE_REDIRECT_URL,
    CANCEL_REDIRECT_URL,
  } = Config.SANTIMPAY;
  if (!WEBHOOK_URL || !SUCCESS_REDIRECT_URL || !FAILURE_REDIRECT_URL || !CANCEL_REDIRECT_URL) {
    throw new AppError("SantimPay is temporarily unavailable.", 502);
  }

  const signedToken = signES256(
    {
      amount: Number(amount),
      paymentReason,
      merchantId: client.merchantId,
      generated: Math.floor(Date.now() / 1000),
    },
    client.privateKey
  );
  const payload = {
    id,
    amount: Number(amount),
    reason: paymentReason,
    merchantId: client.merchantId,
    signedToken,
    successRedirectUrl: SUCCESS_REDIRECT_URL,
    failureRedirectUrl: FAILURE_REDIRECT_URL,
    cancelRedirectUrl: CANCEL_REDIRECT_URL,
    notifyUrl: WEBHOOK_URL,
  };
  const phone = formatPhone(phoneNumber);
  if (phone) payload.phoneNumber = phone;

  let response;
  let data;
  try {
    response = await fetch(`${client.baseUrl}/initiate-payment`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "megazen-backend/1.0",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
    const text = await response.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
  } catch (error) {
    throw new AppError("SantimPay is temporarily unavailable. Please try again later.", 502);
  }

  if (response.ok && data?.url) return data.url;

  const rawReason = data?.Reason || data?.reason || data?.message;
  if (
    response.status >= 400 &&
    response.status < 500 &&
    rawReason &&
    /invalid\s*key|unauthori[sz]ed|forbidden|authentication|merchant/i.test(rawReason)
  ) {
    throw new AppError("SantimPay is temporarily unavailable. Please try again later.", 502);
  }
  if (response.status >= 400 && response.status < 500 && rawReason && rawReason.length <= 200) {
    throw new AppError(`SantimPay rejected the payment request: ${rawReason}`, 400);
  }
  throw new AppError("SantimPay is temporarily unavailable. Please try again later.", 502);
};

const parseBody = (body) => {
  if (typeof body === "string") {
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  return body && typeof body === "object" ? body : null;
};

const payloadMatchesBody = (payload, body) => {
  const parsedBody = parseBody(body);
  if (!parsedBody) return false;
  return Object.keys(parsedBody).every((key) => {
    if (JSON.stringify(parsedBody[key]) === JSON.stringify(payload[key])) return true;
    if (key === "Status" && JSON.stringify(parsedBody[key]) === JSON.stringify(payload.status)) return true;
    if (key === "status" && JSON.stringify(parsedBody[key]) === JSON.stringify(payload.Status)) return true;
    return false;
  });
};

const verifyWebhookToken = (token, body) => {
  try {
    const client = getClient();
    const candidates = [client.publicKey, client.fallbackPublicKey].filter(
      (key, index, arr) => key && arr.indexOf(key) === index
    );
    let payload = null;
    for (const key of candidates) {
      try {
        const decoded = jwt.verify(token, key, { algorithms: ["ES256"] });
        payload = typeof decoded === "string" ? JSON.parse(decoded) : decoded;
        break;
      } catch {
        // try next key
      }
    }
    if (!payload) return false;
    if (!payloadMatchesBody(payload, body)) return false;
    const merchantId = payload.merId || payload.merchantId;
    if (!merchantId || merchantId !== client.merchantId) return false;
    return true;
  } catch (error) {
    return false;
  }
};

module.exports = {
  getClient,
  signES256,
  generatePaymentUrl,
  verifyWebhookToken,
  formatPhone,
};
