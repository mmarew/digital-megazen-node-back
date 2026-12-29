const crypto = require("crypto");
const Config = require("../Config/app.config");
const { AppError } = require("../Utility/AppError");

const tokenCache = new Map();
const inFlightTokens = new Map();

const getMasterKey = () => {
  const secret = Config.EIRMS.MASTER_KEY || Config.TOKEN_KEY;
  if (!secret) {
    throw new AppError(
      "EIRMS encryption key is not configured.",
      AppError.INTERNAL_SERVER_ERROR
    );
  }
  return crypto.createHash("sha256").update(String(secret), "utf8").digest();
};

/** Encrypts a sensitive string using AES-256-GCM for storage in eirms_business_config. */
const encryptSecret = (plainText) => {
  const text = String(plainText || "");
  if (!text) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getMasterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
};

/** Decrypts an AES-256-GCM secret stored by encryptSecret. */
const decryptSecret = (encoded) => {
  if (!encoded) return "";
  const parts = String(encoded).split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new AppError("Invalid encrypted EIRMS credential format.", AppError.INTERNAL_SERVER_ERROR);
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getMasterKey(),
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
};

/**
 * Wraps and signs a MOR EIRMS payload using RSA-SHA512 over compact JSON.stringify
 * (preserving key order) and Base64-encodes the LF-normalized PEM certificate chain.
 */
const signEnvelope = (requestObj, privateKeyPem, certPem) => {
  if (!privateKeyPem || !certPem) {
    throw new AppError(
      "Business EIRMS private key and certificate are required.",
      AppError.BAD_REQUEST
    );
  }
  try {
    const signer = crypto.createSign("RSA-SHA512");
    signer.update(JSON.stringify(requestObj), "utf8");
    signer.end();

    return {
      request: requestObj,
      signature: signer.sign(privateKeyPem, "base64"),
      certificate: Buffer.from(String(certPem).replace(/\r\n/g, "\n"), "utf8").toString("base64"),
    };
  } catch (err) {
    throw new AppError(
      { message: `Failed to sign EIRMS payload: ${err.message}`, code: "EIRMS_SIGN_ERROR" },
      AppError.BAD_REQUEST
    );
  }
};

const postMorJson = async (endpoint, body, { bearerToken } = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Config.EIRMS.TIMEOUT_MS);
  try {
    const headers = { "Content-Type": "application/json" };
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
    const res = await fetch(`${Config.EIRMS.BASE_URL}${endpoint}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    return { ok: res.ok, status: res.status, json };
  } catch (err) {
    const cause = err?.cause?.code || err?.cause?.message || err?.message || "Unknown network error";
    throw new AppError(
      { message: `MOR connection error (${endpoint}): ${cause}`, code: "MOR_NETWORK_ERROR" },
      502
    );
  } finally {
    clearTimeout(timer);
  }
};

const clearTokenCache = (businessId) => {
  tokenCache.delete(Number(businessId));
};

const loginWithMor = async (cfg) => {
  const clientSecret = cfg.clientSecret || decryptSecret(cfg.clientSecretEnc);
  const apikey = cfg.apiKey || decryptSecret(cfg.apiKeyEnc);
  const privateKeyPem = cfg.privateKeyPem || decryptSecret(cfg.privateKeyEnc);

  const envelope = signEnvelope(
    {
      clientId: String(cfg.clientId).trim(),
      clientSecret: String(clientSecret).trim(),
      apikey: String(apikey).trim(),
      tin: String(cfg.tin).trim(),
    },
    privateKeyPem,
    cfg.certPem
  );

  const res = await postMorJson("/auth/login", envelope);
  if (!res.ok || !res.json?.data?.accessToken) {
    const detail =
      res.json?.details?.[0]?.errorMessage ||
      res.json?.errors?.[0]?.message ||
      res.json?.message ||
      "MOR authentication failed.";
    throw new AppError(`MOR login failed (${res.status}): ${detail}`, 502);
  }
  return res.json.data;
};

const refreshWithMor = async (refreshToken) => {
  const res = await postMorJson("/auth/refresh-token", { refreshToken });
  if (!res.ok || !res.json?.data?.accessToken) {
    return null;
  }
  return res.json.data;
};

/**
 * Returns a valid MOR Bearer token + session encryptionKey for the business,
 * refreshing or re-authenticating automatically and deduplicating concurrent logins.
 */
const getValidToken = async (cfg, { forceRefresh = false } = {}) => {
  const key = Number(cfg.businessId || 0);
  const cached = tokenCache.get(key);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt - 60_000) {
    return cached;
  }

  if (inFlightTokens.has(key)) {
    return inFlightTokens.get(key);
  }

  const task = (async () => {
    let data = null;
    if (!forceRefresh && cached?.refreshToken) {
      data = await refreshWithMor(cached.refreshToken);
    }
    if (!data) {
      data = await loginWithMor(cfg);
    }
    const ttlMs = (Number(data.expiresIn) || 3600) * 1000;
    const entry = {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken || cached?.refreshToken || null,
      encryptionKey: data.encryptionKey || null,
      expiresAt: Date.now() + ttlMs,
    };
    if (key > 0) tokenCache.set(key, entry);
    return entry;
  })();

  inFlightTokens.set(key, task);
  try {
    return await task;
  } finally {
    inFlightTokens.delete(key);
  }
};

module.exports = {
  encryptSecret,
  decryptSecret,
  signEnvelope,
  postMorJson,
  getValidToken,
  clearTokenCache,
  loginWithMor,
};
