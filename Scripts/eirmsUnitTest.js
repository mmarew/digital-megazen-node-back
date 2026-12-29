const assert = require("assert");
const crypto = require("crypto");

process.env.EIRMS_MASTER_KEY =
  process.env.EIRMS_MASTER_KEY ||
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const PRIV_PEM = privateKey.export({ type: "pkcs8", format: "pem" });
const PUB_PEM = publicKey.export({ type: "spki", format: "pem" });
const CERT_PEM =
  "-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAwTEST\n-----END CERTIFICATE-----";

const run = async () => {
  const auth = require("../Services/eirmsAuth.service");
  const tax = require("../Services/eirmsV2Tax.service");
  const schemas = require("../Validations/Eirms.schema");
  const routes = require("../Routes/index");

  // 1. Router check
  const eirmsStack = routes.stack.find(
    (l) => l.name === "router" && l.handle?.stack?.some((r) => r.route?.path?.startsWith("/eirms"))
  );
  assert(eirmsStack, "EIRMS router must be mounted in Routes/index.js");

  // 2. Encryption roundtrip & tamper detection
  const cipher = auth.encryptSecret("mor-secret-123");
  assert.strictEqual(auth.decryptSecret(cipher), "mor-secret-123");
  assert.throws(() => auth.decryptSecret(`${cipher.slice(0, -2)}AA`), /Unsupported state|unable to authenticate/i);

  // 3. RSA-SHA512 signing preserves exact key order
  const payload = { ZKey: 1, AKey: 2 };
  const env = auth.signEnvelope(payload, PRIV_PEM, CERT_PEM);
  const verifier = crypto.createVerify("RSA-SHA512");
  verifier.update('{"ZKey":1,"AKey":2}');
  assert.strictEqual(verifier.verify(PUB_PEM, env.signature, "base64"), true);

  // 4. V2 tax & payload checks
  const cfg = {
    tin: "0045161562",
    legalName: "Test Enterprise",
    vatNumber: "3215840010",
    regionCode: "1",
    cityCode: "101",
    weredaCode: "11",
    phone: "+251911000000",
    email: "test@example.com",
    systemType: "POS",
    systemNumber: "SYS001",
  };

  const b2c = tax.buildV2InvoicePayload({
    config: cfg,
    invoice: { documentNumber: "1", invoiceCounter: 1, transactionType: "B2C" },
    items: [{ itemCode: "A1", name: "Pen", unit: "PCS", quantity: 2, unitPrice: 100, discount: 20, taxCodes: ["VAT15"] }],
  });
  assert.strictEqual(b2c.request.Version, "2");
  assert.strictEqual(b2c.request.BuyerDetails.Tin, null);
  assert.strictEqual(b2c.request.ItemList[0].ExciseTaxValue, null);
  assert.strictEqual(b2c.request.ItemList[0].PreTaxValue, 180);
  assert.strictEqual(b2c.request.ItemList[0].TaxAmount, 27);
  assert.strictEqual(b2c.request.ValueDetails.TotalValue, 207);

  const drf5 = tax.buildV2InvoicePayload({
    config: cfg,
    invoice: { documentNumber: "2", invoiceCounter: 2, transactionType: "B2B", buyerTin: "0999930000" },
    items: [{ itemCode: "F1", name: "Diesel", unit: "LTR", quantity: 1, unitPrice: 1000, taxCodes: ["DRF5", "VAT15"] }],
  });
  // DRF5 = 50, VAT15 = (1000 + 50)*0.15 = 157.5 => Total tax = 207.5
  assert.strictEqual(drf5.request.ItemList[0].TaxAmount, 207.5);

  const hotel = tax.buildV2InvoicePayload({
    config: cfg,
    invoice: { documentNumber: "3", invoiceCounter: 3, transactionType: "B2B", buyerTin: "0999930000" },
    items: [{ itemCode: "H1", name: "Room", natureOfSupplies: "services", unit: "PCS", quantity: 1, unitPrice: 1000, taxCodes: ["HOTEL5", "VAT15"] }],
  });
  assert.strictEqual(hotel.request.ItemList[0].TaxAmount, 200);

  // Over 150 items must fail
  assert.throws(() => {
    const many = Array.from({ length: 151 }, (_, i) => ({ itemCode: `I${i}`, name: `Item ${i}`, quantity: 1, unitPrice: 10 }));
    tax.buildV2InvoicePayload({ config: cfg, invoice: { documentNumber: "4", invoiceCounter: 4 }, items: many });
  }, /150 items/);

  // CRE without reason/relatedDocumentIrn must fail
  assert.throws(() => {
    tax.buildV2InvoicePayload({
      config: cfg,
      invoice: { documentNumber: "5", invoiceCounter: 5, invoiceType: "CRE" },
      items: [{ itemCode: "A1", name: "Pen", quantity: 1, unitPrice: 10 }],
    });
  }, /Reason is required/);

  // 5. Joi schema checks
  const { error: badCheckout } = schemas.checkout.validate({ businessId: 1, items: [] });
  assert(badCheckout, "Empty checkout items must fail Joi schema");
  const { error: goodCheckout } = schemas.checkout.validate({
    businessId: 1,
    items: [{ productId: 10, quantity: 2 }],
  });
  assert.strictEqual(goodCheckout, undefined);

  // 6. Mocked eirms.service checkout -> retry -> verify -> cancel
  const dbConfig = require("../Config/db.config");
  const Ledger = require("../Services/Ledger.service");

  const state = {
    configs: new Map(),
    invoices: new Map(),
    receipts: new Map(),
    nextInvId: 1,
    nextRecId: 1,
    nextSaleId: 100,
  };

  const mockQuery = async (sql, params = []) => {
    const q = sql.replace(/\s+/g, " ").trim();
    if (q.startsWith("SELECT GET_LOCK")) {
      return [[{ acquired: 1 }]];
    }
    if (q.startsWith("SELECT RELEASE_LOCK")) {
      return [[{ released: 1 }]];
    }
    if (q.startsWith("SELECT * FROM eirms_business_config WHERE businessId = ?")) {
      const row = state.configs.get(Number(params[0]));
      return [row ? [{ ...row }] : []];
    }
    if (q.startsWith("INSERT INTO eirms_business_config")) {
      state.configs.set(Number(params[0]), {
        configId: 1,
        businessId: Number(params[0]),
        tin: params[1],
        legalName: params[2],
        vatNumber: params[3],
        vatRegDate: params[4],
        regionCode: params[5],
        cityCode: params[6],
        weredaCode: params[7],
        kebele: params[8],
        houseNumber: params[9],
        phone: params[10],
        email: params[11],
        systemType: params[12],
        systemNumber: params[13],
        clientId: params[14],
        clientSecretEnc: params[15],
        apiKeyEnc: params[16],
        certPem: params[17],
        privateKeyEnc: params[18],
        isVatExempt: params[19],
        drfCode: params[20],
        hotelTaxEnabled: params[21],
        lastInvoiceCounter: params[22],
        lastDocumentNumber: params[23],
        lastReceiptCounter: params[24],
        lastIrn: null,
        updatedAt: new Date(),
      });
      return [{ affectedRows: 1 }];
    }
    if (q.startsWith("SELECT * FROM products WHERE ProductId = ? AND businessId = ?")) {
      return [[{
        ProductId: Number(params[0]),
        businessId: Number(params[1]),
        productName: "Laptop",
        productsUnitPrice: 1000,
        itemCode: "LAP-1",
        natureOfSupplies: "goods",
        unit: "PCS",
        taxCodes: JSON.stringify(["VAT15"]),
      }]];
    }
    if (q.startsWith("SELECT COALESCE(SUM(qtyChange), 0) AS stock FROM productBalance")) {
      return [[{ stock: 25 }]];
    }
    if (q.startsWith("UPDATE eirms_business_config SET lastInvoiceCounter = ?, lastDocumentNumber = ?")) {
      const c = state.configs.get(Number(params[2]));
      c.lastInvoiceCounter = params[0];
      c.lastDocumentNumber = params[1];
      return [{ affectedRows: 1 }];
    }
    if (q.startsWith("UPDATE eirms_business_config SET lastReceiptCounter = ?")) {
      const c = state.configs.get(Number(params[1]));
      c.lastReceiptCounter = params[0];
      return [{ affectedRows: 1 }];
    }
    if (q.startsWith("UPDATE eirms_business_config SET lastIrn = ?")) {
      const c = state.configs.get(Number(params[1]));
      c.lastIrn = params[0];
      return [{ affectedRows: 1 }];
    }
    if (q.startsWith("INSERT INTO eirms_invoices")) {
      const id = state.nextInvId++;
      state.invoices.set(id, {
        invoiceId: id,
        businessId: params[0],
        documentNumber: params[1],
        invoiceCounter: params[2],
        invoiceType: params[3],
        transactionType: params[4],
        currency: params[11],
        exchangeRate: params[12],
        totalValue: params[18],
        previousIrn: params[19],
        status: "PENDING",
        requestPayload: params[21],
        irn: null,
      });
      return [{ insertId: id }];
    }
    if (q.startsWith("UPDATE eirms_invoices SET status = 'A', irn = ?")) {
      const invId = Number(params[params.length - 1]);
      const inv = state.invoices.get(invId);
      inv.status = "A";
      inv.irn = params[0];
      inv.ackDate = params[1];
      inv.signedQR = params[2];
      inv.signedInvoice = params[3];
      return [{ affectedRows: 1 }];
    }
    if (q.startsWith("UPDATE eirms_invoices SET status = 'ERROR'")) {
      const inv = state.invoices.get(Number(params[1]));
      inv.status = "ERROR";
      inv.errorDetails = params[0];
      return [{ affectedRows: 1 }];
    }
    if (q.startsWith("UPDATE eirms_invoices SET status = 'CANCELLED'")) {
      const inv = state.invoices.get(Number(params[0]));
      inv.status = "CANCELLED";
      return [{ affectedRows: 1 }];
    }
    if (q.startsWith("SELECT * FROM eirms_invoices WHERE invoiceId = ? AND businessId = ?")) {
      const inv = state.invoices.get(Number(params[0]));
      return [inv && inv.businessId === Number(params[1]) ? [{ ...inv }] : []];
    }
    if (q.startsWith("SELECT * FROM eirms_invoices WHERE invoiceId = ? LIMIT 1")) {
      const inv = state.invoices.get(Number(params[0]));
      return [inv ? [{ ...inv }] : []];
    }
    if (q.startsWith("SELECT irn FROM eirms_invoices WHERE invoiceId = ?")) {
      const inv = state.invoices.get(Number(params[0]));
      return [inv ? [{ irn: inv.irn }] : []];
    }
    if (q.startsWith("INSERT INTO eirms_receipts")) {
      const id = state.nextRecId++;
      state.receipts.set(id, { receiptId: id, invoiceId: params[1], status: "PENDING" });
      return [{ insertId: id }];
    }
    if (q.startsWith("UPDATE eirms_receipts SET rrn = ?")) {
      const rec = state.receipts.get(Number(params[2]));
      rec.rrn = params[0];
      rec.qr = params[1];
      rec.status = "A";
      return [{ affectedRows: 1 }];
    }
    return [[]];
  };

  dbConfig.pool.query = mockQuery;
  dbConfig.pool.getConnection = async () => ({
    query: mockQuery,
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  });
  dbConfig.withDbLock = async (_name, fn) => ({ locked: true, value: await fn() });
  Ledger.insertSale = async (_conn, _data) => state.nextSaleId++;

  const fetchCalls = [];
  let failNextRegister = false;
  global.fetch = async (url, init) => {
    fetchCalls.push({ url, body: JSON.parse(init.body) });
    if (url.endsWith("/auth/login")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          status: "SUCCESS",
          data: { accessToken: "tok_123", refreshToken: "ref_123", encryptionKey: "enc_k", expiresIn: 3600 },
        }),
      };
    }
    if (url.endsWith("/v2/register")) {
      if (failNextRegister) {
        failNextRegister = false;
        throw new Error("Simulated MOR timeout");
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          statusCode: 200,
          message: "SUCCESS",
          body: {
            irn: "a".repeat(64),
            ackDate: "2026-12-28T10:00:00+03:00",
            signedQR: "QR_PNG_B64",
            signedInvoice: "SIGNED_INV",
            status: "A",
          },
        }),
      };
    }
    if (url.endsWith("/v1/receipt/sales")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          statusCode: 200,
          message: "Success",
          body: { status: "A", rrn: "b".repeat(64), qr: "REC_QR" },
        }),
      };
    }
    if (url.endsWith("/v1/verify")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ statusCode: 200, message: "SUCCESS", body: { status: "A" } }),
      };
    }
    if (url.endsWith("/v1/cancel")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ statusCode: 200, message: "SUCCESS" }),
      };
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const eirms = require("../Services/eirms.service");

  const savedCfg = await eirms.upsertConfig(1, {
    ...cfg,
    clientId: "client-id-1",
    clientSecret: "client-secret-1",
    apiKey: "api-key-1",
    certPem: CERT_PEM,
    privateKeyPem: PRIV_PEM,
  });
  assert.strictEqual(savedCfg.configured, true);
  assert.strictEqual(savedCfg.config.hasClientSecret, true);
  assert.strictEqual(savedCfg.config.clientSecret, undefined);

  // Success checkout + auto receipt
  const res1 = await eirms.checkout({
    businessId: 1,
    userId: 5,
    payload: { items: [{ productId: 10, quantity: 1 }] },
  });
  assert.strictEqual(res1.morRegistered, true);
  assert.strictEqual(res1.invoice.status, "A");
  assert.strictEqual(res1.invoice.irn, "a".repeat(64));
  assert.strictEqual(res1.receipt.status, "A");
  assert.strictEqual(res1.receipt.rrn, "b".repeat(64));
  assert.strictEqual(res1.salesIds.length, 1);

  // Verify uses /v1/verify
  const ver = await eirms.verifyInvoice({ businessId: 1, invoiceId: res1.invoice.invoiceId });
  assert.strictEqual(ver.statusCode, 200);
  assert(fetchCalls.some((c) => c.url.endsWith("/v1/verify")));

  // Failure during checkout keeps local invoice in ERROR, then retryInvoice recovers it
  failNextRegister = true;
  const res2 = await eirms.checkout({
    businessId: 1,
    userId: 5,
    payload: { items: [{ productId: 10, quantity: 1 }] },
  });
  assert.strictEqual(res2.morRegistered, false);
  assert.strictEqual(res2.invoice.status, "ERROR");

  const retried = await eirms.retryInvoice(1, res2.invoice.invoiceId, 5);
  assert.strictEqual(retried.morRegistered, true);
  assert.strictEqual(retried.invoice.status, "A");
  assert.strictEqual(retried.invoice.previousIrn, "a".repeat(64));

  // Cancel invoice
  const cancelled = await eirms.cancelInvoice({
    businessId: 1,
    invoiceId: res1.invoice.invoiceId,
    reasonCode: "1",
    remark: "Customer returned item",
  });
  assert.strictEqual(cancelled.cancelled, true);
  assert.strictEqual(state.invoices.get(res1.invoice.invoiceId).status, "CANCELLED");

  console.log("ALL_EIRMS_UNIT_TESTS_PASSED");
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
