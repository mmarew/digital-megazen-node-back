const Config = require("../Config/app.config");
const { pool, withDbLock } = require("../Config/db.config");
const { AppError } = require("../Utility/AppError");
const Ledger = require("./Ledger.service");
const {
  encryptSecret,
  decryptSecret,
  signEnvelope,
  postMorJson,
  getValidToken,
  clearTokenCache,
} = require("./eirmsAuth.service");
const {
  formatMorReceiptDate,
  buildSellerDetails,
  buildV2InvoicePayload,
} = require("./eirmsV2Tax.service");

const parseJsonSafe = (text) => {
  if (!text) return null;
  try {
    return typeof text === "string" ? JSON.parse(text) : text;
  } catch {
    return { raw: String(text) };
  }
};

const extractMorError = (res) => {
  const json = res?.json || {};
  return {
    httpStatus: res?.status || 502,
    statusCode: json.statusCode || res?.status || 502,
    message: json.message || "MOR request failed",
    details: json.details || json.body || json.errors || json.raw || null,
  };
};

const normalizePaymentTerm = (term) => {
  const upper = String(term || "IMMIDIATE").toUpperCase();
  if (upper === "IMMEDIATE") return "IMMIDIATE";
  return upper;
};

/**
 * Calls a protected MOR endpoint with Bearer token + RSA-SHA512 signed envelope.
 * Retries once if MOR responds 401 (expired/revoked session token).
 */
const postMorSigned = async (cfg, endpoint, requestObj) => {
  const privateKeyPem = cfg.privateKeyPem || decryptSecret(cfg.privateKeyEnc);
  const envelope = signEnvelope(requestObj, privateKeyPem, cfg.certPem);

  const sendOnce = async (forceRefresh) => {
    const tokenEntry = await getValidToken(cfg, { forceRefresh });
    return postMorJson(endpoint, envelope, { bearerToken: tokenEntry.accessToken });
  };

  let response = await sendOnce(false);
  if (response.status === 401) {
    clearTokenCache(cfg.businessId);
    response = await sendOnce(true);
  }
  return response;
};

const maskConfig = (row) => {
  if (!row) return null;
  return {
    configId: row.configId,
    businessId: row.businessId,
    tin: row.tin,
    legalName: row.legalName,
    vatNumber: row.vatNumber,
    vatRegDate: row.vatRegDate,
    regionCode: row.regionCode,
    cityCode: row.cityCode,
    weredaCode: row.weredaCode,
    kebele: row.kebele,
    houseNumber: row.houseNumber,
    phone: row.phone,
    email: row.email,
    systemType: row.systemType,
    systemNumber: row.systemNumber,
    clientId: row.clientId,
    hasClientSecret: Boolean(row.clientSecretEnc),
    hasApiKey: Boolean(row.apiKeyEnc),
    hasCertificate: Boolean(row.certPem),
    hasPrivateKey: Boolean(row.privateKeyEnc),
    isVatExempt: Boolean(row.isVatExempt),
    drfCode: row.drfCode,
    hotelTaxEnabled: Boolean(row.hotelTaxEnabled),
    lastIrn: row.lastIrn,
    lastInvoiceCounter: Number(row.lastInvoiceCounter || 0),
    lastDocumentNumber: Number(row.lastDocumentNumber || 0),
    lastReceiptCounter: Number(row.lastReceiptCounter || 0),
    updatedAt: row.updatedAt,
  };
};

const loadRawConfig = async (db, businessId, { forUpdate = false } = {}) => {
  const suffix = forUpdate ? " FOR UPDATE" : "";
  const [rows] = await db.query(
    `SELECT * FROM eirms_business_config WHERE businessId = ? LIMIT 1${suffix}`,
    [businessId]
  );
  return rows[0] || null;
};

const getConfig = async (businessId) => {
  const row = await loadRawConfig(pool, businessId);
  return { configured: Boolean(row), config: maskConfig(row) };
};

const upsertConfig = async (businessId, data) => {
  const existing = await loadRawConfig(pool, businessId);

  const clientSecretEnc = data.clientSecret
    ? encryptSecret(data.clientSecret.trim())
    : existing?.clientSecretEnc;
  const apiKeyEnc = data.apiKey
    ? encryptSecret(data.apiKey.trim())
    : existing?.apiKeyEnc;
  const certPem = data.certPem ? data.certPem.trim() : existing?.certPem;
  const privateKeyEnc = data.privateKeyPem
    ? encryptSecret(data.privateKeyPem.trim())
    : existing?.privateKeyEnc;

  if (!clientSecretEnc || !apiKeyEnc || !certPem || !privateKeyEnc) {
    throw new AppError(
      "clientSecret, apiKey, certPem, and privateKeyPem are required when configuring EIRMS for the first time."
    );
  }

  const nextInvCounter = data.nextInvoiceCounter
    ? Math.max(0, Number(data.nextInvoiceCounter) - 1)
    : Number(existing?.lastInvoiceCounter || 0);
  const nextDocNum = data.nextDocumentNumber
    ? Math.max(0, Number(data.nextDocumentNumber) - 1)
    : Number(existing?.lastDocumentNumber || 0);
  const nextRecCounter = data.nextReceiptCounter
    ? Math.max(0, Number(data.nextReceiptCounter) - 1)
    : Number(existing?.lastReceiptCounter || 0);

  if (existing) {
    await pool.query(
      `UPDATE eirms_business_config SET
        tin = ?, legalName = ?, vatNumber = ?, vatRegDate = ?,
        regionCode = ?, cityCode = ?, weredaCode = ?, kebele = ?, houseNumber = ?,
        phone = ?, email = ?, systemType = ?, systemNumber = ?, clientId = ?,
        clientSecretEnc = ?, apiKeyEnc = ?, certPem = ?, privateKeyEnc = ?,
        isVatExempt = ?, drfCode = ?, hotelTaxEnabled = ?,
        lastInvoiceCounter = ?, lastDocumentNumber = ?, lastReceiptCounter = ?
      WHERE businessId = ?`,
      [
        data.tin,
        data.legalName,
        data.vatNumber || null,
        data.vatRegDate || null,
        data.regionCode,
        data.cityCode,
        data.weredaCode,
        data.kebele || null,
        data.houseNumber || null,
        data.phone,
        data.email || null,
        data.systemType || "POS",
        data.systemNumber,
        data.clientId,
        clientSecretEnc,
        apiKeyEnc,
        certPem,
        privateKeyEnc,
        data.isVatExempt ? 1 : 0,
        data.drfCode || null,
        data.hotelTaxEnabled ? 1 : 0,
        nextInvCounter,
        nextDocNum,
        nextRecCounter,
        businessId,
      ]
    );
  } else {
    await pool.query(
      `INSERT INTO eirms_business_config
        (businessId, tin, legalName, vatNumber, vatRegDate, regionCode, cityCode, weredaCode,
         kebele, houseNumber, phone, email, systemType, systemNumber, clientId,
         clientSecretEnc, apiKeyEnc, certPem, privateKeyEnc, isVatExempt, drfCode, hotelTaxEnabled,
         lastInvoiceCounter, lastDocumentNumber, lastReceiptCounter)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        businessId,
        data.tin,
        data.legalName,
        data.vatNumber || null,
        data.vatRegDate || null,
        data.regionCode,
        data.cityCode,
        data.weredaCode,
        data.kebele || null,
        data.houseNumber || null,
        data.phone,
        data.email || null,
        data.systemType || "POS",
        data.systemNumber,
        data.clientId,
        clientSecretEnc,
        apiKeyEnc,
        certPem,
        privateKeyEnc,
        data.isVatExempt ? 1 : 0,
        data.drfCode || null,
        data.hotelTaxEnabled ? 1 : 0,
        nextInvCounter,
        nextDocNum,
        nextRecCounter,
      ]
    );
  }

  clearTokenCache(businessId);
  return getConfig(businessId);
};

const testConfigConnection = async (businessId) => {
  const cfg = await loadRawConfig(pool, businessId);
  if (!cfg) {
    throw new AppError("EIRMS is not configured for this business.", AppError.NOT_FOUND);
  }
  const tokenEntry = await getValidToken(cfg, { forceRefresh: true });
  return {
    connected: true,
    tin: cfg.tin,
    systemNumber: cfg.systemNumber,
    systemType: cfg.systemType,
    hasEncryptionKey: Boolean(tokenEntry.encryptionKey),
    expiresAt: new Date(tokenEntry.expiresAt).toISOString(),
  };
};

const resolveReceiptRequest = ({
  cfg,
  invoice,
  receiptCounter,
  receiptNumber,
  collectedAmount,
  remainingAfter,
  isFull,
  modeOfPayment,
  reason,
  receiptDate,
  manualReceiptNumber,
  collectorName,
  txDetails = {},
}) => ({
  ReceiptNumber: receiptNumber,
  ReceiptType: "Sales Receipts",
  Reason: reason || "Payment for goods purchased",
  ReceiptDate: formatMorReceiptDate(receiptDate || new Date()),
  ReceiptCounter: String(receiptCounter),
  ManualReceiptNumber: String(manualReceiptNumber || receiptCounter),
  SourceSystemType: String(cfg.systemType || "POS"),
  SourceSystemNumber: String(cfg.systemNumber),
  ReceiptCurrency: String(invoice.currency || "ETB"),
  ExchangeRate:
    String(invoice.currency || "ETB") === "ETB" ? null : Number(invoice.exchangeRate || 1),
  CollectedAmount: Number(collectedAmount),
  SellerTIN: String(cfg.tin),
  Invoices: [
    {
      InvoiceIRN: invoice.irn,
      PaymentCoverage: isFull ? "FULL" : "PARTIAL",
      InvoicePaidAmount: Number(collectedAmount),
      DiscountAmount: null,
      RemainingAmount: isFull
        ? null
        : Number(remainingAfter ?? Math.max(0, Number(invoice.totalValue || 0) - Number(collectedAmount))),
      TotalAmount: Number(invoice.totalValue || collectedAmount),
    },
  ],
  TransactionDetails: {
    ModeOfPayment: String(modeOfPayment || "CASH").toUpperCase(),
    ChequeNumber: txDetails.chequeNumber || null,
    CPONumber: txDetails.cpoNumber || null,
    DocumentNumber: txDetails.documentNumber || null,
    CollectorName: collectorName || "Cashier",
    PaymentServiceProvider: txDetails.paymentServiceProvider || null,
    OtherPaymentServiceProviderName: txDetails.otherPaymentServiceProviderName || null,
    AccountNumber: txDetails.accountNumber || null,
    TransactionNumber: txDetails.transactionNumber || `TRX-${receiptNumber}`,
  },
});

const submitSalesReceiptInternal = async ({
  cfg,
  businessId,
  userId,
  invoice,
  collectedAmount,
  remainingAfter = null,
  isFull = true,
  modeOfPayment = "CASH",
  reason,
  receiptDate,
  manualReceiptNumber,
  collectorName,
  txDetails = {},
}) => {
  const conn = await pool.getConnection();
  let receiptId;
  let receiptNumber;
  let receiptCounter;
  try {
    await conn.beginTransaction();
    const lockedCfg = await loadRawConfig(conn, businessId, { forUpdate: true });
    receiptCounter = Number(lockedCfg.lastReceiptCounter || 0) + 1;
    receiptNumber = `REC-${businessId}-${receiptCounter}-${Date.now().toString().slice(-6)}`;
    await conn.query(
      `UPDATE eirms_business_config SET lastReceiptCounter = ? WHERE businessId = ?`,
      [receiptCounter, businessId]
    );
    const [recIns] = await conn.query(
      `INSERT INTO eirms_receipts
        (businessId, invoiceId, invoiceIrn, receiptNumber, receiptCounter, receiptType,
         paymentCoverage, collectedAmount, modeOfPayment, status, createdBy)
       VALUES (?,?,?,?,?,?,?,?,?,'PENDING',?)`,
      [
        businessId,
        invoice.invoiceId,
        invoice.irn,
        receiptNumber,
        receiptCounter,
        "Sales Receipts",
        isFull ? "FULL" : "PARTIAL",
        collectedAmount,
        String(modeOfPayment || "CASH").toUpperCase(),
        userId,
      ]
    );
    receiptId = recIns.insertId;
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  const morReq = resolveReceiptRequest({
    cfg,
    invoice,
    receiptCounter,
    receiptNumber,
    collectedAmount,
    remainingAfter,
    isFull,
    modeOfPayment,
    reason,
    receiptDate,
    manualReceiptNumber,
    collectorName,
    txDetails,
  });

  try {
    let res = await postMorSigned(cfg, "/v1/receipt/sales", morReq);
    // MOR occasionally needs a brief moment after /v2/register before /v1/receipt/sales sees the IRN
    for (let attempt = 0; attempt < 2; attempt++) {
      const hasUnknownIrn =
        Array.isArray(res.json?.body?.unknownIrn) && res.json.body.unknownIrn.length > 0;
      const errText = JSON.stringify(res.json || "");
      if (res.ok && res.json?.body?.status === "A") break;
      if (!hasUnknownIrn && !/No matching Eirp record/i.test(errText)) break;
      await new Promise((resolve) => setTimeout(resolve, 1200));
      res = await postMorSigned(cfg, "/v1/receipt/sales", morReq);
    }
    if (res.ok && res.json?.body?.status === "A") {
      await pool.query(
        `UPDATE eirms_receipts SET rrn = ?, qr = ?, status = 'A', errorDetails = NULL WHERE receiptId = ?`,
        [res.json.body.rrn || null, res.json.body.qr || null, receiptId]
      );
      return {
        receiptId,
        receiptNumber,
        receiptCounter,
        status: "A",
        rrn: res.json.body.rrn,
        qr: res.json.body.qr,
        collectedAmount,
      };
    }
    const errInfo = extractMorError(res);
    await pool.query(
      `UPDATE eirms_receipts SET status = 'ERROR', errorDetails = ? WHERE receiptId = ?`,
      [JSON.stringify(errInfo), receiptId]
    );
    return { receiptId, receiptNumber, status: "ERROR", errorDetails: errInfo };
  } catch (err) {
    const errInfo = { message: err.message };
    await pool.query(
      `UPDATE eirms_receipts SET status = 'ERROR', errorDetails = ? WHERE receiptId = ?`,
      [JSON.stringify(errInfo), receiptId]
    );
    return { receiptId, receiptNumber, status: "ERROR", errorDetails: errInfo };
  }
};

/**
 * Atomic fiscal checkout:
 * 1) Acquires per-business DB lock for sequential PreviousIrn & InvoiceCounter.
 * 2) Persists eirms_invoices + salesTransaction + productBalance rows in one DB transaction.
 * 3) Calls MOR POST /v2/register and optionally POST /v1/receipt/sales.
 */
const checkout = async ({ businessId, userId, payload }) => {
  const lockRes = await withDbLock(
    `eirms:invoice:${businessId}`,
    async () => {
      const conn = await pool.getConnection();
      let cfg;
      let invoiceId;
      let v2;
      const salesIds = [];
      let documentNumber;
      let invoiceCounter;

      try {
        await conn.beginTransaction();
        cfg = await loadRawConfig(conn, businessId, { forUpdate: true });
        if (!cfg) {
          throw new AppError("EIRMS is not configured for this business.", AppError.NOT_FOUND);
        }

        const enrichedItems = [];
        for (const item of payload.items) {
          const [prodRows] = await conn.query(
            `SELECT * FROM products WHERE ProductId = ? AND businessId = ? LIMIT 1`,
            [item.productId, businessId]
          );
          if (prodRows.length === 0) {
            throw new AppError(`Product ${item.productId} not found in this business.`);
          }
          const prod = prodRows[0];
          const mainProductId = item.mainProductId ?? prod.mainProductId ?? prod.ProductId;

          if (!payload.allowNegativeStock) {
            const [stockRows] = await conn.query(
              `SELECT COALESCE(SUM(qtyChange), 0) AS stock FROM productBalance
               WHERE businessId = ? AND COALESCE(mainProductId, ProductId) = ?`,
              [businessId, mainProductId]
            );
            const available = Ledger.asNumber(stockRows?.[0]?.stock);
            if (Number(item.quantity) > available) {
              throw new AppError(
                `Not enough stock for ${prod.productName}. Available: ${available}, requested: ${item.quantity}.`
              );
            }
          }

          let parsedTaxCodes = item.taxCodes;
          if (!parsedTaxCodes && prod.taxCodes) {
            const parsed = parseJsonSafe(prod.taxCodes);
            if (Array.isArray(parsed) && parsed.length > 0) parsedTaxCodes = parsed;
          }

          enrichedItems.push({
            productId: prod.ProductId,
            mainProductId,
            itemCode: item.itemCode || prod.itemCode || String(prod.ProductId),
            name: item.name || prod.productName,
            natureOfSupplies: item.natureOfSupplies || prod.natureOfSupplies || "goods",
            unit: item.unit || prod.unit || "PCS",
            quantity: Number(item.quantity),
            unitPrice:
              item.unitPrice !== undefined ? Number(item.unitPrice) : Number(prod.productsUnitPrice || 0),
            discount: Number(item.discount || 0),
            harmonizationCode: item.harmonizationCode ?? prod.harmonizationCode ?? null,
            taxCodes: parsedTaxCodes || ["VAT15"],
          });
        }

        invoiceCounter = Number(cfg.lastInvoiceCounter || 0) + 1;
        documentNumber = String(Number(cfg.lastDocumentNumber || 0) + 1);
        const previousIrn = cfg.lastIrn || null;
        const paymentTerm = normalizePaymentTerm(payload.paymentTerm);
        const buyer = payload.buyer || {};

        v2 = buildV2InvoicePayload({
          config: cfg,
          invoice: {
            documentNumber,
            invoiceCounter,
            date: payload.date,
            invoiceType: payload.invoiceType,
            transactionType: payload.transactionType,
            reason: payload.reason,
            relatedDocumentIrn: payload.relatedDocumentIrn,
            paymentMode: payload.paymentMode,
            paymentTerm,
            currency: payload.currency,
            exchangeRate: payload.exchangeRate,
            cashierName: payload.cashierName,
            salesPersonName: payload.salesPersonName,
            incomeWithholdValue: payload.incomeWithholdValue,
            transactionWithholdValue: payload.transactionWithholdValue,
            buyerTin: buyer.tin,
            buyerVatNumber: buyer.vatNumber,
            buyerLegalName: buyer.legalName,
            buyerIdType: buyer.idType,
            buyerIdNumber: buyer.idNumber,
            buyerCountry: buyer.country,
            buyerRegion: buyer.region,
            buyerCity: buyer.city,
            buyerZone: buyer.zone,
            buyerWereda: buyer.wereda,
            buyerKebele: buyer.kebele,
            buyerHouseNumber: buyer.houseNumber,
            buyerPhone: buyer.phone,
            buyerEmail: buyer.email,
          },
          items: enrichedItems,
          previousIrn,
        });

        await conn.query(
          `UPDATE eirms_business_config SET lastInvoiceCounter = ?, lastDocumentNumber = ? WHERE businessId = ?`,
          [invoiceCounter, Number(documentNumber), businessId]
        );

        const [invRes] = await conn.query(
          `INSERT INTO eirms_invoices
            (businessId, documentNumber, invoiceCounter, invoiceType, transactionType, reason,
             buyerLegalName, buyerTin, buyerVatNumber, buyerIdType, buyerIdNumber,
             currency, exchangeRate, preTaxTotal, discountTotal, taxTotal,
             incomeWithholdValue, transactionWithholdValue, totalValue,
             previousIrn, relatedDocumentIrn, status, requestPayload, createdBy)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'PENDING',?,?)`,
          [
            businessId,
            documentNumber,
            invoiceCounter,
            payload.invoiceType || "INV",
            payload.transactionType || "B2C",
            payload.reason || null,
            v2.request.BuyerDetails.LegalName,
            v2.request.BuyerDetails.Tin,
            v2.request.BuyerDetails.VatNumber,
            v2.request.BuyerDetails.IdType,
            v2.request.BuyerDetails.IdNumber,
            v2.request.ValueDetails.InvoiceCurrency,
            v2.request.ValueDetails.ExchangeRate || null,
            v2.totals.preTaxTotal,
            v2.totals.discountTotal,
            v2.totals.taxTotal,
            v2.totals.incomeWithholdValue,
            v2.totals.transactionWithholdValue,
            v2.totals.totalValue,
            previousIrn,
            payload.relatedDocumentIrn || null,
            JSON.stringify(v2.request),
            userId,
          ]
        );
        invoiceId = invRes.insertId;

        const isCreditSale = payload.paymentMode === "CREDIT" || paymentTerm === "CREDIT";
        const saleDate = Ledger.dateKey(payload.date || new Date());

        for (let i = 0; i < enrichedItems.length; i++) {
          const item = enrichedItems[i];
          const calcLine = v2.lines[i];
          const saleId = await Ledger.insertSale(conn, {
            businessId,
            ProductId: item.productId,
            mainProductId: item.mainProductId,
            registeredBy: userId,
            registeredTimeDaily: saleDate,
            cashQty: isCreditSale ? 0 : item.quantity,
            creditQty: isCreditSale ? item.quantity : 0,
            brokenQty: 0,
            unitPrice: item.unitPrice,
            salesTypeValues: isCreditSale ? "On credit" : "On cash",
            creditPaymentDate: payload.creditPaymentDate || null,
            Description: `EIRMS #${documentNumber} (${payload.invoiceType || "INV"})`,
            invoiceId,
            discount: item.discount,
            taxAmount: calcLine.linePayload.TaxAmount,
            taxBreakdown: calcLine.linePayload.Taxes,
          });
          salesIds.push(saleId);
        }

        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      // Send to MOR outside the DB transaction so local sales/stock remain persisted on outage
      let morRegistered = false;
      let morError = null;
      let receipt = null;

      try {
        const res = await postMorSigned(cfg, "/v2/register", v2.request);
        if (res.ok && res.json?.body?.status === "A" && res.json?.body?.irn) {
          const body = res.json.body;
          await pool.query(
            `UPDATE eirms_invoices SET status = 'A', irn = ?, ackDate = ?, signedQR = ?, signedInvoice = ?, errorDetails = NULL WHERE invoiceId = ?`,
            [
              body.irn,
              body.ackDate || null,
              body.signedQR || null,
              body.signedInvoice || null,
              invoiceId,
            ]
          );
          await pool.query(
            `UPDATE eirms_business_config SET lastIrn = ? WHERE businessId = ?`,
            [body.irn, businessId]
          );
          morRegistered = true;

          const paymentTerm = normalizePaymentTerm(payload.paymentTerm);
          const isImmediatePaid =
            payload.issueReceiptImmediately !== false &&
            payload.paymentMode !== "CREDIT" &&
            paymentTerm === "IMMIDIATE";

          if (isImmediatePaid) {
            receipt = await submitSalesReceiptInternal({
              cfg,
              businessId,
              userId,
              invoice: {
                invoiceId,
                irn: body.irn,
                currency: v2.request.ValueDetails.InvoiceCurrency,
                exchangeRate: v2.request.ValueDetails.ExchangeRate,
              },
              collectedAmount: v2.totals.totalValue,
              isFull: true,
              modeOfPayment: payload.paymentMode || "CASH",
              collectorName: payload.cashierName,
              txDetails: payload.transactionDetails || {},
            });
          }
        } else {
          morError = extractMorError(res);
          await pool.query(
            `UPDATE eirms_invoices SET status = 'ERROR', errorDetails = ? WHERE invoiceId = ?`,
            [JSON.stringify(morError), invoiceId]
          );
        }
      } catch (err) {
        morError = { message: err.message };
        await pool.query(
          `UPDATE eirms_invoices SET status = 'ERROR', errorDetails = ? WHERE invoiceId = ?`,
          [JSON.stringify(morError), invoiceId]
        );
      }

      const [invRows] = await pool.query(
        `SELECT * FROM eirms_invoices WHERE invoiceId = ? LIMIT 1`,
        [invoiceId]
      );
      return {
        morRegistered,
        invoice: invRows[0],
        salesIds,
        receipt,
        morError,
      };
    },
    5
  );

  if (!lockRes.locked) {
    throw new AppError(
      "Another fiscal invoice is currently being registered for this business. Please retry.",
      AppError.CONFLICT
    );
  }
  return lockRes.value;
};

const retryInvoice = async (businessId, invoiceId, userId) => {
  const lockRes = await withDbLock(
    `eirms:invoice:${businessId}`,
    async () => {
      const cfg = await loadRawConfig(pool, businessId);
      if (!cfg) {
        throw new AppError("EIRMS is not configured for this business.", AppError.NOT_FOUND);
      }
      const [rows] = await pool.query(
        `SELECT * FROM eirms_invoices WHERE invoiceId = ? AND businessId = ? LIMIT 1`,
        [invoiceId, businessId]
      );
      if (rows.length === 0) {
        throw new AppError("Invoice not found.", AppError.NOT_FOUND);
      }
      const inv = rows[0];
      if (inv.status === "A") {
        return { alreadyRegistered: true, invoice: inv };
      }
      if (inv.status === "CANCELLED") {
        throw new AppError("Cancelled invoices cannot be retried.");
      }

      const reqPayload = parseJsonSafe(inv.requestPayload);
      if (!reqPayload) {
        throw new AppError("Stored request payload is missing or invalid.");
      }
      reqPayload.SellerDetails = buildSellerDetails(cfg);
      if (reqPayload.SourceSystem) {
        reqPayload.SourceSystem.SystemNumber = String(cfg.systemNumber);
        reqPayload.SourceSystem.SystemType = String(cfg.systemType || "POS");
      }
      if (cfg.lastIrn) {
        reqPayload.ReferenceDetails = {
          ...(reqPayload.ReferenceDetails || {}),
          PreviousIrn: cfg.lastIrn,
        };
      }

      const res = await postMorSigned(cfg, "/v2/register", reqPayload);
      if (res.ok && res.json?.body?.status === "A" && res.json?.body?.irn) {
        const body = res.json.body;
        await pool.query(
          `UPDATE eirms_invoices SET status = 'A', irn = ?, ackDate = ?, signedQR = ?, signedInvoice = ?, previousIrn = ?, requestPayload = ?, errorDetails = NULL WHERE invoiceId = ?`,
          [
            body.irn,
            body.ackDate || null,
            body.signedQR || null,
            body.signedInvoice || null,
            reqPayload.ReferenceDetails?.PreviousIrn || null,
            JSON.stringify(reqPayload),
            invoiceId,
          ]
        );
        await pool.query(
          `UPDATE eirms_business_config SET lastIrn = ? WHERE businessId = ?`,
          [body.irn, businessId]
        );
        const [updated] = await pool.query(
          `SELECT * FROM eirms_invoices WHERE invoiceId = ? LIMIT 1`,
          [invoiceId]
        );
        return { morRegistered: true, invoice: updated[0] };
      }

      const errInfo = extractMorError(res);
      await pool.query(
        `UPDATE eirms_invoices SET status = 'ERROR', errorDetails = ? WHERE invoiceId = ?`,
        [JSON.stringify(errInfo), invoiceId]
      );
      throw new AppError(
        { message: `MOR retry failed: ${errInfo.message}`, code: "MOR_ERROR", details: errInfo },
        502
      );
    },
    5
  );

  if (!lockRes.locked) {
    throw new AppError("Business fiscal lock is busy. Please retry.", AppError.CONFLICT);
  }
  return lockRes.value;
};

const issueSalesReceipt = async ({ businessId, invoiceId, userId, payload }) => {
  const lockRes = await withDbLock(
    `eirms:receipt:${businessId}`,
    async () => {
      const cfg = await loadRawConfig(pool, businessId);
      if (!cfg) {
        throw new AppError("EIRMS is not configured for this business.", AppError.NOT_FOUND);
      }
      const [invRows] = await pool.query(
        `SELECT * FROM eirms_invoices WHERE invoiceId = ? AND businessId = ? LIMIT 1`,
        [invoiceId, businessId]
      );
      if (invRows.length === 0) {
        throw new AppError("Invoice not found.", AppError.NOT_FOUND);
      }
      const inv = invRows[0];
      if (inv.status !== "A" || !inv.irn) {
        throw new AppError("Only registered MOR invoices (status A) can receive a sales receipt.");
      }

      const [[paidSummary]] = await pool.query(
        `SELECT COALESCE(SUM(collectedAmount), 0) AS paidTotal,
                COALESCE(MAX(CASE WHEN paymentCoverage = 'FULL' THEN 1 ELSE 0 END), 0) AS hasFull
         FROM eirms_receipts
         WHERE invoiceId = ? AND businessId = ? AND status = 'A'`,
        [invoiceId, businessId]
      );
      if (Number(paidSummary?.hasFull) === 1 || Number(paidSummary?.paidTotal || 0) >= Number(inv.totalValue)) {
        throw new AppError("This invoice already has a completed sales receipt on MOR.");
      }

      const collectedAmount = Number(payload.collectedAmount);
      const isFull = payload.paymentCoverage
        ? payload.paymentCoverage === "FULL"
        : collectedAmount >= Number(inv.totalValue);

      return submitSalesReceiptInternal({
        cfg,
        businessId,
        userId,
        invoice: inv,
        collectedAmount,
        remainingAfter: isFull ? null : payload.remainingAmount ?? 0,
        isFull,
        modeOfPayment: payload.modeOfPayment,
        reason: payload.reason,
        receiptDate: payload.receiptDate,
        manualReceiptNumber: payload.manualReceiptNumber,
        collectorName: payload.collectorName,
        txDetails: payload,
      });
    },
    5
  );

  if (!lockRes.locked) {
    throw new AppError("Receipt sequence lock is busy. Please retry.", AppError.CONFLICT);
  }
  return lockRes.value;
};

const tryIssueCreditCollectionReceipt = async ({
  businessId,
  userId,
  invoiceId,
  collectedAmount,
  remainingAfter,
  paymentDate,
  isFull,
}) => {
  const [invRows] = await pool.query(
    `SELECT * FROM eirms_invoices WHERE invoiceId = ? AND businessId = ? LIMIT 1`,
    [invoiceId, businessId]
  );
  if (invRows.length === 0 || invRows[0].status !== "A" || !invRows[0].irn) {
    return null;
  }
  const cfg = await loadRawConfig(pool, businessId);
  if (!cfg) return null;

  return issueSalesReceipt({
    businessId,
    invoiceId,
    userId,
    payload: {
      collectedAmount,
      paymentCoverage: isFull ? "FULL" : "PARTIAL",
      remainingAmount: isFull ? null : remainingAfter,
      modeOfPayment: "CASH",
      reason: "Credit collection payment",
      receiptDate: paymentDate,
    },
  });
};

const verifyInvoice = async ({ businessId, invoiceId, irn }) => {
  const cfg = await loadRawConfig(pool, businessId);
  if (!cfg) {
    throw new AppError("EIRMS is not configured for this business.", AppError.NOT_FOUND);
  }
  let targetIrn = irn;
  if (!targetIrn && invoiceId) {
    const [rows] = await pool.query(
      `SELECT irn FROM eirms_invoices WHERE invoiceId = ? AND businessId = ? LIMIT 1`,
      [invoiceId, businessId]
    );
    if (rows.length === 0) {
      throw new AppError("Invoice not found.", AppError.NOT_FOUND);
    }
    targetIrn = rows[0].irn;
  }
  if (!targetIrn) {
    throw new AppError("Invoice does not have an IRN to verify.");
  }

  // Verified live against MOR core: /v1/verify works (/v2/verify returns 404)
  const res = await postMorSigned(cfg, "/v1/verify", { irn: targetIrn });
  if (!res.ok) {
    const errInfo = extractMorError(res);
    throw new AppError(
      { message: `MOR verify failed: ${errInfo.message}`, code: "MOR_ERROR", details: errInfo },
      502
    );
  }
  return res.json;
};

const cancelInvoice = async ({ businessId, invoiceId, reasonCode, remark }) => {
  const cfg = await loadRawConfig(pool, businessId);
  if (!cfg) {
    throw new AppError("EIRMS is not configured for this business.", AppError.NOT_FOUND);
  }
  const [rows] = await pool.query(
    `SELECT * FROM eirms_invoices WHERE invoiceId = ? AND businessId = ? LIMIT 1`,
    [invoiceId, businessId]
  );
  if (rows.length === 0) {
    throw new AppError("Invoice not found.", AppError.NOT_FOUND);
  }
  const inv = rows[0];
  if (inv.status !== "A" || !inv.irn) {
    throw new AppError("Only registered MOR invoices (status A) can be cancelled.");
  }

  const res = await postMorSigned(cfg, "/v1/cancel", {
    Irn: inv.irn,
    ReasonCode: String(reasonCode),
    Remark: remark || "",
  });
  if (!res.ok) {
    const errInfo = extractMorError(res);
    throw new AppError(
      { message: `MOR cancel failed: ${errInfo.message}`, code: "MOR_ERROR", details: errInfo },
      502
    );
  }

  await pool.query(`UPDATE eirms_invoices SET status = 'CANCELLED' WHERE invoiceId = ?`, [
    invoiceId,
  ]);
  return { cancelled: true, invoiceId, irn: inv.irn, morResponse: res.json };
};

const listInvoices = async (businessId, query) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const offset = (page - 1) * limit;

  const where = ["businessId = ?"];
  const params = [businessId];

  if (query.status) {
    where.push("status = ?");
    params.push(query.status);
  }
  if (query.invoiceType) {
    where.push("invoiceType = ?");
    params.push(query.invoiceType);
  }
  if (query.transactionType) {
    where.push("transactionType = ?");
    params.push(query.transactionType);
  }
  if (query.fromDate && query.toDate) {
    where.push("DATE(createdAt) BETWEEN ? AND ?");
    params.push(query.fromDate, query.toDate);
  }
  if (query.search) {
    const q = `%${query.search}%`;
    where.push("(documentNumber LIKE ? OR irn LIKE ? OR buyerLegalName LIKE ? OR buyerTin LIKE ?)");
    params.push(q, q, q, q);
  }

  const whereSql = where.join(" AND ");
  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM eirms_invoices WHERE ${whereSql}`,
    params
  );
  const [rows] = await pool.query(
    `SELECT invoiceId, businessId, documentNumber, invoiceCounter, invoiceType, transactionType,
            buyerLegalName, buyerTin, currency, preTaxTotal, discountTotal, taxTotal, totalValue,
            irn, previousIrn, relatedDocumentIrn, status, ackDate, createdAt
     FROM eirms_invoices
     WHERE ${whereSql}
     ORDER BY invoiceId DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    invoices: rows,
    total: Number(countRows[0]?.total || 0),
    page,
    limit,
  };
};

const getInvoiceById = async (businessId, invoiceId) => {
  const [invRows] = await pool.query(
    `SELECT * FROM eirms_invoices WHERE invoiceId = ? AND businessId = ? LIMIT 1`,
    [invoiceId, businessId]
  );
  if (invRows.length === 0) {
    throw new AppError("Invoice not found.", AppError.NOT_FOUND);
  }
  const [items] = await pool.query(
    `SELECT s.saleId, s.ProductId, p.productName, s.cashQty, s.creditQty, s.unitPrice,
            s.discount, s.taxAmount, s.taxBreakdown, s.salesTypeValues
     FROM salesTransaction s
     JOIN products p ON p.ProductId = s.ProductId
     WHERE s.invoiceId = ? AND s.businessId = ?`,
    [invoiceId, businessId]
  );
  const [receipts] = await pool.query(
    `SELECT * FROM eirms_receipts WHERE invoiceId = ? AND businessId = ? ORDER BY receiptId DESC`,
    [invoiceId, businessId]
  );
  return {
    invoice: invRows[0],
    items,
    receipts,
  };
};

const handleBulkCallback = async (payload) => {
  const results = Array.isArray(payload?.body) ? payload.body : Array.isArray(payload?.invoices) ? payload.invoices : [];
  let updated = 0;

  for (const entry of results) {
    if (!entry?.irn && !entry?.documentNumber) continue;
    const status = entry.status === "A" ? "A" : "ERROR";
    if (entry.documentNumber) {
      const [res] = await pool.query(
        `UPDATE eirms_invoices
         SET status = ?, irn = COALESCE(?, irn), ackDate = COALESCE(?, ackDate),
             signedQR = COALESCE(?, signedQR), signedInvoice = COALESCE(?, signedInvoice),
             errorDetails = ?
         WHERE documentNumber = ? AND status = 'PENDING'`,
        [
          status,
          entry.irn || null,
          entry.ackDate || null,
          entry.signedQR || null,
          entry.signedInvoice || null,
          entry.errorMessage ? JSON.stringify(entry) : null,
          String(entry.documentNumber),
        ]
      );
      updated += Number(res.affectedRows || 0);
    }
  }

  return { received: true, updated };
};

module.exports = {
  getConfig,
  upsertConfig,
  testConfigConnection,
  checkout,
  retryInvoice,
  issueSalesReceipt,
  tryIssueCreditCollectionReceipt,
  verifyInvoice,
  cancelInvoice,
  listInvoices,
  getInvoiceById,
  handleBulkCallback,
};
