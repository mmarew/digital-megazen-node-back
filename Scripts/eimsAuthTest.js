#!/usr/bin/env node
// Local helper to sign MOR EIMS requests with the INSA key/cert (RSA-SHA512)
// and test /auth/login or /v2/register, or print signed Postman JSON bodies.
//
// Usage:
//   node Scripts/eimsAuthTest.js               (tests /auth/login, hides secrets)
//   node Scripts/eimsAuthTest.js --show-token  (also prints accessToken for Postman)
//   node Scripts/eimsAuthTest.js --copy-token  (copies accessToken to clipboard cleanly)
//   node Scripts/eimsAuthTest.js --print-body  (prints signed /auth/login JSON for Postman)
//   node Scripts/eimsAuthTest.js --print-v2    (prints signed /v2/register JSON for Postman)
//   node Scripts/eimsAuthTest.js --print-verify [--irn <irn>] [--copy]
//   node Scripts/eimsAuthTest.js --print-sales-receipt [--irn <irn>] [--amount <n>] [--copy]
//   node Scripts/eimsAuthTest.js --sign-file <file.json> [--copy] (signs any JSON file)
//   node Scripts/eimsAuthTest.js --test-v2     (logs in + submits signed /v2/register test)

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const ROOT_DIR = path.resolve(__dirname, "../..");
const KEY_PATH = process.env.MOR_PRIVATE_KEY_PATH || path.join(ROOT_DIR, "private_key.key");
const CERT_PATH =
  process.env.MOR_CERT_PATH ||
  path.join(ROOT_DIR, `${process.env.MOR_TIN}-${process.env.MOR_SYSTEM_NUMBER}.pem.txt`);

const baseUrl = (process.env.MOR_BASE_URL || "https://core.mor.gov.et").replace(/\/+$/, "");

const pad2 = (n) => String(n).padStart(2, "0");
const formatMorDate = (d = new Date()) =>
  `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

const canonicalize = (value) => {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
};

const signString = (dataStr, privateKeyPem, algorithm) => {
  const signer = crypto.createSign(algorithm);
  signer.update(dataStr, "utf8");
  signer.end();
  return signer.sign(privateKeyPem, "base64");
};

const loadCertAndKey = () => {
  const privateKeyPem = fs.readFileSync(KEY_PATH, "utf8");
  const certRaw = fs.readFileSync(CERT_PATH, "utf8");
  const certBlocks = certRaw.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
  return { privateKeyPem, certRaw, certBlocks };
};

const signEnvelope = (requestObj, { algorithm = "RSA-SHA512", sortKeys = false, certMode = "raw_lf" } = {}) => {
  const { privateKeyPem, certRaw, certBlocks } = loadCertAndKey();

  const toSign = sortKeys ? canonicalize(requestObj) : JSON.stringify(requestObj);
  let certText = certRaw;
  if (certMode === "raw_lf") certText = certRaw.replace(/\r\n/g, "\n");
  else if (certMode === "blocks_only") certText = certBlocks.join("\n") + "\n";
  else if (certMode === "leaf_only") certText = (certBlocks[0] || certRaw) + "\n";

  return {
    request: requestObj,
    signature: signString(toSign, privateKeyPem, algorithm),
    certificate: Buffer.from(certText, "utf8").toString("base64"),
  };
};

const buildLoginRequest = () => {
  const required = ["MOR_CLIENT_ID", "MOR_CLIENT_SECRET", "MOR_API_KEY", "MOR_TIN"];
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    throw new Error(`Missing .env variables: ${missing.join(", ")}`);
  }
  return {
    clientId: process.env.MOR_CLIENT_ID.trim(),
    clientSecret: process.env.MOR_CLIENT_SECRET.trim(),
    apikey: process.env.MOR_API_KEY.trim(),
    tin: process.env.MOR_TIN.trim(),
  };
};

const buildSampleV2Invoice = () => ({
  BuyerDetails: {
    City: "0",
    Email: "buyer@example.com",
    HouseNumber: "NEW",
    IdNumber: "11122222222222222",
    IdType: "KID",
    Tin: null,
    LegalName: "Test Customer",
    Phone: "0912345678",
    Region: "13",
    Country: "70",
    Zone: "SHA",
    Kebele: "03",
    VatNumber: null,
    Wereda: "574",
  },
  DocumentDetails: {
    DocumentNumber: String(process.env.MOR_TEST_DOC_NO || "1"),
    Date: formatMorDate(),
    Type: "INV",
  },
  ItemList: [
    {
      LineNumber: 1,
      ItemCode: "1111",
      ProductDescription: "Sample Item",
      NatureOfSupplies: "goods",
      Unit: "PCS",
      Quantity: 1,
      UnitPrice: 1000,
      Discount: 0,
      PreTaxValue: 1000,
      ExciseTaxValue: null,
      Taxes: [
        {
          TaxCode: "VAT15",
          Amount: 150,
        },
      ],
      TaxAmount: 150,
      TotalLineAmount: 1150,
      HarmonizationCode: null,
    },
  ],
  PaymentDetails: {
    Mode: "CASH",
    PaymentTerm: "IMMIDIATE",
  },
  ReferenceDetails: {
    PreviousIrn: process.env.MOR_PREVIOUS_IRN || null,
    RelatedDocument: null,
  },
  SellerDetails: {
    City: process.env.MOR_SELLER_CITY || "Dire Dawa",
    Email: process.env.MOR_SELLER_EMAIL || "mmarew@gmail.com",
    HouseNumber: null,
    LegalName: process.env.MOR_SELLER_LEGAL_NAME || "Dynamics Design and Development",
    Locality: null,
    Phone: process.env.MOR_SELLER_PHONE || "0983222221",
    Region: process.env.MOR_SELLER_REGION || "14",
    SubCity: null,
    Tin: process.env.MOR_TIN.trim(),
    VatNumber: process.env.MOR_SELLER_VAT || "3215840010",
    Wereda: process.env.MOR_SELLER_WEREDA || "01",
  },
  SourceSystem: {
    CashierName: "Cashier 1",
    InvoiceCounter: Number(process.env.MOR_INVOICE_COUNTER || 1),
    SalesPersonName: "Sales 1",
    SystemNumber: (process.env.MOR_SYSTEM_NUMBER || "2DFD8EEF58").trim(),
    SystemType: (process.env.MOR_SYSTEM_TYPE || "POS").trim(),
  },
  TransactionType: "B2C",
  ValueDetails: {
    Discount: 0,
    ExciseValue: 0,
    IncomeWithholdValue: 0,
    TaxValue: 150,
    TotalValue: 1150,
    TransactionWithholdValue: 0,
    InvoiceCurrency: "ETB",
  },
  Version: "2",
});

const formatReceiptDate = (d = new Date()) => {
  const pad3 = (n) => String(n).padStart(3, "0");
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(d.getMilliseconds())}+03:00`;
};

const buildSampleSalesReceipt = (irn, amount = 12650, receiptCounter = "1") => ({
  ReceiptNumber: `REC-${Date.now()}`,
  ReceiptType: "Sales Receipts",
  Reason: "Payment for goods purchased",
  ReceiptDate: formatReceiptDate(),
  ReceiptCounter: String(receiptCounter),
  ManualReceiptNumber: String(receiptCounter),
  SourceSystemType: (process.env.MOR_SYSTEM_TYPE || "POS").trim(),
  SourceSystemNumber: (process.env.MOR_SYSTEM_NUMBER || "2DFD8EEF58").trim(),
  ReceiptCurrency: "ETB",
  ExchangeRate: null,
  CollectedAmount: Number(amount),
  SellerTIN: process.env.MOR_TIN.trim(),
  Invoices: [
    {
      InvoiceIRN: irn,
      PaymentCoverage: "FULL",
      InvoicePaidAmount: Number(amount),
      DiscountAmount: null,
      RemainingAmount: null,
      TotalAmount: Number(amount),
    },
  ],
  TransactionDetails: {
    ModeOfPayment: "CASH",
    ChequeNumber: null,
    CPONumber: null,
    DocumentNumber: null,
    CollectorName: "Cashier 1",
    PaymentServiceProvider: "Bank",
    OtherPaymentServiceProviderName: null,
    AccountNumber: "123456789",
    TransactionNumber: `TRX-${Date.now()}`,
  },
});

const postJson = async (endpoint, body, token) => {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { ok: res.ok, status: res.status, json };
};

const copyToClipboard = (text, label) => {
  const res = spawnSync("clip.exe", [], { input: text, encoding: "utf8" });
  if (res.status === 0) {
    console.log(`Copied ${label} to clipboard (length: ${text.length})`);
  } else {
    console.error("Failed to copy to clipboard:", res.error?.message || res.stderr);
    process.exitCode = 1;
  }
};

const run = async () => {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const irnFlagIdx = argv.indexOf("--irn");
  const irnValue =
    (irnFlagIdx !== -1 ? argv[irnFlagIdx + 1] : null) ||
    process.env.MOR_PREVIOUS_IRN ||
    "9bd4f81fe09c387c8bca6cc28eceebd03909f9e5c41bee1a8067a5f98d0f32f8";
  const amountFlagIdx = argv.indexOf("--amount");
  const amountValue = amountFlagIdx !== -1 ? Number(argv[amountFlagIdx + 1]) : 12650;

  if (args.has("--print-body")) {
    const env = signEnvelope(buildLoginRequest());
    if (args.has("--copy")) copyToClipboard(JSON.stringify(env), "signed login JSON");
    else console.log(JSON.stringify(env, null, 2));
    return;
  }

  if (args.has("--print-v2")) {
    const env = signEnvelope(buildSampleV2Invoice());
    if (args.has("--copy")) copyToClipboard(JSON.stringify(env), "signed V2 JSON");
    else console.log(JSON.stringify(env, null, 2));
    return;
  }

  if (args.has("--print-verify")) {
    const env = signEnvelope({ irn: irnValue });
    if (args.has("--copy")) copyToClipboard(JSON.stringify(env), "signed verify JSON");
    else console.log(JSON.stringify(env, null, 2));
    return;
  }

  if (args.has("--print-sales-receipt")) {
    const env = signEnvelope(
      buildSampleSalesReceipt(irnValue, amountValue, process.env.MOR_RECEIPT_COUNTER || "1")
    );
    if (args.has("--copy")) copyToClipboard(JSON.stringify(env), "signed sales receipt JSON");
    else console.log(JSON.stringify(env, null, 2));
    return;
  }

  const signFileIdx = argv.indexOf("--sign-file");
  if (signFileIdx !== -1) {
    const filePath = argv[signFileIdx + 1];
    if (!filePath) throw new Error("Provide a JSON file path after --sign-file");
    const raw = fs.readFileSync(path.resolve(process.cwd(), filePath), "utf8");
    const env = signEnvelope(JSON.parse(raw));
    if (args.has("--copy")) copyToClipboard(JSON.stringify(env), `signed ${filePath}`);
    else console.log(JSON.stringify(env, null, 2));
    return;
  }

  if (args.has("--probe")) {
    const reqObj = buildLoginRequest();
    const variants = [
      { algorithm: "RSA-SHA256", sortKeys: false, certMode: "raw_lf" },
      { algorithm: "RSA-SHA512", sortKeys: false, certMode: "raw_lf" },
      { algorithm: "RSA-SHA256", sortKeys: true, certMode: "raw_lf" },
      { algorithm: "RSA-SHA512", sortKeys: true, certMode: "raw_lf" },
      { algorithm: "RSA-SHA256", sortKeys: false, certMode: "blocks_only" },
      { algorithm: "RSA-SHA256", sortKeys: false, certMode: "leaf_only" },
      { algorithm: "RSA-SHA512", sortKeys: false, certMode: "leaf_only" },
    ];
    for (const v of variants) {
      const result = await postJson("/auth/login", signEnvelope(reqObj, v));
      const msg = result.json?.details?.[0]?.errorMessage || result.json?.message || result.json?.status;
      console.log(JSON.stringify(v), "=>", result.status, msg);
      if (result.ok) {
        console.log("MATCHED! accessToken available.");
        return;
      }
    }
    process.exitCode = 1;
    return;
  }

  const loginResult = await postJson("/auth/login", signEnvelope(buildLoginRequest()));
  if (!loginResult.ok) {
    console.error("LOGIN HTTP", loginResult.status, JSON.stringify(loginResult.json, null, 2));
    process.exitCode = 1;
    return;
  }

  const data = loginResult.json.data || {};
  console.log("LOGIN_OK:", {
    status: loginResult.json.status || loginResult.status,
    expiresIn: data.expiresIn,
    hasAccessToken: Boolean(data.accessToken),
    hasRefreshToken: Boolean(data.refreshToken),
    hasEncryptionKey: Boolean(data.encryptionKey),
  });

  if (args.has("--copy-token") && data.accessToken) {
    const clean = data.accessToken.trim();
    const res = spawnSync("clip.exe", [], { input: clean, encoding: "utf8" });
    if (res.status === 0) {
      console.log("Copied clean accessToken to clipboard (length:", clean.length, ")");
    } else {
      console.error("Failed to copy to clipboard:", res.error?.message || res.stderr);
    }
  }
  if (args.has("--show-token") && data.accessToken) {
    console.log("\naccessToken:\n" + data.accessToken);
  }

  if (args.has("--test-v2")) {
    const v2Envelope = signEnvelope(buildSampleV2Invoice());
    const regResult = await postJson("/v2/register", v2Envelope, data.accessToken);
    console.log("\nV2_REGISTER HTTP", regResult.status, JSON.stringify(regResult.json, null, 2));
    if (!regResult.ok) process.exitCode = 1;
  }
};

run().catch((err) => {
  console.error("Error:", err.message || err);
  process.exitCode = 1;
});
