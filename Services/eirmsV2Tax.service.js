const { AppError } = require("../Utility/AppError");

const MAX_V2_ITEMS = 150;
const B2C_TYPES = new Set(["B2C", "G2C"]);
const DOC_TYPES_REQUIRING_REASON = new Set(["CRE", "DEB", "INT", "FIN"]);

const pad2 = (n) => String(n).padStart(2, "0");
const pad3 = (n) => String(n).padStart(3, "0");

/** Formats a Date as MOR Invoice Date: DD-MM-YYYYTHH:mm:ss */
const formatMorInvoiceDate = (input = new Date()) => {
  const d = input instanceof Date ? input : new Date(input);
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
};

/** Formats a Date as MOR Sales Receipt ISO timestamp with +03:00 offset. */
const formatMorReceiptDate = (input = new Date()) => {
  const d = input instanceof Date ? input : new Date(input);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(d.getMilliseconds())}+03:00`;
};

const toCents = (val) => Math.round((Number(val) || 0) * 100);
const fromCents = (cents) => Math.round(cents) / 100;

const parseTaxCodes = (raw, config = {}) => {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || "VAT15")
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);

  const normalized = new Set(list.length ? list : ["VAT15"]);
  if (config.isVatExempt) {
    normalized.delete("VAT15");
    if (!normalized.has("VAT0") && !normalized.has("VATEX")) {
      normalized.add("VATEX");
    }
  }
  if (config.drfCode && !normalized.has("DRF1") && !normalized.has("DRF5")) {
    normalized.add(config.drfCode);
  }
  return Array.from(normalized);
};

/**
 * Calculates EIRMS V2 item-level taxes using integer cents:
 * - DRF1 (1%) / DRF5 (5%) ignore discount and are included in the VAT15 base.
 * - HOTEL5 (5%) is excluded from the VAT15 base.
 * - ExciseTaxValue is null unless a positive excise amount is provided.
 */
const calculateLineTaxes = (item, lineNumber, config = {}) => {
  const qty = Number(item.quantity ?? item.Quantity ?? 0);
  const unitPrice = Number(item.unitPrice ?? item.UnitPrice ?? 0);
  const discount = Number(item.discount ?? item.Discount ?? 0);

  if (!(qty > 0)) {
    throw new AppError(`Item line ${lineNumber}: quantity must be greater than 0.`);
  }
  if (unitPrice < 0 || discount < 0) {
    throw new AppError(`Item line ${lineNumber}: unitPrice and discount cannot be negative.`);
  }

  const grossCents = Math.round(qty * unitPrice * 100);
  const discountCents = toCents(discount);
  if (discountCents > grossCents) {
    throw new AppError(`Item line ${lineNumber}: discount cannot exceed gross amount.`);
  }

  const preTaxCents = grossCents - discountCents;
  const exciseRaw = item.exciseTaxValue ?? item.ExciseTaxValue ?? null;
  const exciseCents = exciseRaw !== null && Number(exciseRaw) > 0 ? toCents(exciseRaw) : 0;
  const codes = parseTaxCodes(item.taxCodes ?? item.Taxes, config);

  const taxes = [];
  let drfCents = 0;

  if (codes.includes("DRF1")) {
    drfCents = Math.round(grossCents * 0.01);
    taxes.push({ TaxCode: "DRF1", Amount: fromCents(drfCents) });
  } else if (codes.includes("DRF5")) {
    drfCents = Math.round(grossCents * 0.05);
    taxes.push({ TaxCode: "DRF5", Amount: fromCents(drfCents) });
  }

  let hotelCents = 0;
  if (codes.includes("HOTEL5")) {
    hotelCents = Math.round(preTaxCents * 0.05);
    taxes.push({ TaxCode: "HOTEL5", Amount: fromCents(hotelCents) });
  }

  let vatCents = 0;
  if (codes.includes("VAT15")) {
    const vatBaseCents = preTaxCents + drfCents + exciseCents;
    vatCents = Math.round(vatBaseCents * 0.15);
    taxes.push({ TaxCode: "VAT15", Amount: fromCents(vatCents) });
  } else if (codes.includes("VAT0")) {
    taxes.push({ TaxCode: "VAT0", Amount: 0 });
  } else if (codes.includes("VATEX")) {
    taxes.push({ TaxCode: "VATEX", Amount: 0 });
  }

  const taxCents = drfCents + hotelCents + vatCents;
  const totalLineCents = preTaxCents + exciseCents + taxCents;

  return {
    linePayload: {
      LineNumber: lineNumber,
      ItemCode: String(item.itemCode || item.ItemCode || item.ProductId || "ITEM").slice(0, 15),
      ProductDescription: String(item.productName || item.ProductDescription || "Item").slice(0, 300),
      NatureOfSupplies: item.natureOfSupplies === "services" ? "services" : "goods",
      Unit: String(item.unit || item.Unit || "PCS").slice(0, 8),
      Quantity: qty,
      UnitPrice: fromCents(toCents(unitPrice)),
      Discount: fromCents(discountCents),
      PreTaxValue: fromCents(preTaxCents),
      ExciseTaxValue: exciseCents > 0 ? fromCents(exciseCents) : null,
      Taxes: taxes,
      TaxAmount: fromCents(taxCents),
      TotalLineAmount: fromCents(totalLineCents),
      HarmonizationCode: item.harmonizationCode || null,
    },
    preTaxCents,
    discountCents,
    exciseCents,
    taxCents,
    totalLineCents,
  };
};

const buildSellerDetails = (config) => ({
  City: String(config.cityCode),
  Email: config.email || null,
  HouseNumber: config.houseNumber || null,
  LegalName: String(config.legalName),
  Locality: null,
  Phone: String(config.phone),
  Region: String(config.regionCode),
  SubCity: null,
  Tin: String(config.tin),
  VatNumber: config.vatNumber || null,
  Wereda: String(config.weredaCode),
});

/**
 * Validates and builds a complete MOR EIRMS V2 /v2/register request payload.
 */
const buildV2InvoicePayload = ({ config, invoice, items, previousIrn = null }) => {
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError("At least one item is required for an EIRMS invoice.");
  }
  if (items.length > MAX_V2_ITEMS) {
    throw new AppError(`EIRMS V2 supports at most ${MAX_V2_ITEMS} items per invoice.`);
  }

  const txType = String(invoice.transactionType || "B2C").toUpperCase();
  const docType = String(invoice.invoiceType || "INV").toUpperCase();
  const isB2C = B2C_TYPES.has(txType);

  const buyerTin = isB2C ? null : String(invoice.buyerTin || "").trim() || null;
  const buyerVatNumber = isB2C ? null : String(invoice.buyerVatNumber || "").trim() || null;

  if (!isB2C && !buyerTin) {
    throw new AppError(`BuyerDetails.Tin is required for ${txType} transactions.`);
  }
  if (DOC_TYPES_REQUIRING_REASON.has(docType)) {
    if (!invoice.reason || String(invoice.reason).trim().length < 3) {
      throw new AppError(`DocumentDetails.Reason is required for ${docType} invoices.`);
    }
    if (!invoice.relatedDocumentIrn) {
      throw new AppError(`ReferenceDetails.RelatedDocument is required for ${docType} invoices.`);
    }
  }

  const currency = String(invoice.currency || "ETB").toUpperCase();
  const exchangeRate = currency === "ETB" ? null : Number(invoice.exchangeRate || 0);
  if (currency !== "ETB" && !(exchangeRate >= 1)) {
    throw new AppError("ExchangeRate (>= 1) is required for non-ETB invoices.");
  }

  let preTaxTotalCents = 0;
  let discountTotalCents = 0;
  let exciseTotalCents = 0;
  let taxTotalCents = 0;
  let totalValueCents = 0;

  const calculatedLines = items.map((item, idx) => {
    const calc = calculateLineTaxes(item, idx + 1, config);
    preTaxTotalCents += calc.preTaxCents;
    discountTotalCents += calc.discountCents;
    exciseTotalCents += calc.exciseCents;
    taxTotalCents += calc.taxCents;
    totalValueCents += calc.totalLineCents;
    return calc;
  });

  const incomeWithholdCents = toCents(invoice.incomeWithholdValue || 0);
  const txWithholdCents = toCents(invoice.transactionWithholdValue || 0);

  const documentDetails = {
    DocumentNumber: String(invoice.documentNumber),
    Date: formatMorInvoiceDate(invoice.date || new Date()),
    Type: docType,
  };
  if (invoice.reason) {
    documentDetails.Reason = String(invoice.reason).trim();
  }

  const sellerHasVat = calculatedLines.some((l) =>
    l.linePayload.Taxes.some((t) => String(t.TaxCode).startsWith("VAT"))
  );
  if (sellerHasVat && !config.vatNumber) {
    throw new AppError("Seller VAT number is required when charging VAT items.");
  }

  const request = {
    BuyerDetails: {
      City: invoice.buyerCity || "0",
      Email: invoice.buyerEmail || null,
      HouseNumber: invoice.buyerHouseNumber || null,
      IdNumber: invoice.buyerIdNumber || null,
      IdType: invoice.buyerIdType || null,
      Tin: buyerTin,
      LegalName: String(invoice.buyerLegalName || "Walk-in Customer").trim(),
      Phone: invoice.buyerPhone || null,
      Region: invoice.buyerRegion || null,
      Country: invoice.buyerCountry || "70",
      Zone: invoice.buyerZone || null,
      Kebele: invoice.buyerKebele || null,
      VatNumber: buyerVatNumber,
      Wereda: invoice.buyerWereda || null,
    },
    DocumentDetails: documentDetails,
    ItemList: calculatedLines.map((c) => c.linePayload),
    PaymentDetails: {
      Mode: String(invoice.paymentMode || "CASH").toUpperCase(),
      PaymentTerm: String(invoice.paymentTerm || "IMMIDIATE").toUpperCase(),
    },
    ReferenceDetails: {
      PreviousIrn: previousIrn || null,
      RelatedDocument: invoice.relatedDocumentIrn || null,
    },
    SellerDetails: buildSellerDetails(config),
    SourceSystem: {
      CashierName: String(invoice.cashierName || "Cashier").slice(0, 100),
      InvoiceCounter: Number(invoice.invoiceCounter),
      SalesPersonName: String(invoice.salesPersonName || invoice.cashierName || "Sales").slice(0, 100),
      SystemNumber: String(config.systemNumber),
      SystemType: String(config.systemType || "POS"),
    },
    TransactionType: txType,
    ValueDetails: {
      Discount: discountTotalCents > 0 ? fromCents(discountTotalCents) : null,
      ExciseValue: fromCents(exciseTotalCents),
      IncomeWithholdValue: fromCents(incomeWithholdCents),
      TaxValue: fromCents(taxTotalCents),
      TotalValue: fromCents(totalValueCents),
      TransactionWithholdValue: fromCents(txWithholdCents),
      InvoiceCurrency: currency,
      ...(exchangeRate ? { ExchangeRate: exchangeRate } : {}),
    },
    Version: "2",
  };

  return {
    request,
    totals: {
      preTaxTotal: fromCents(preTaxTotalCents),
      discountTotal: fromCents(discountTotalCents),
      taxTotal: fromCents(taxTotalCents),
      incomeWithholdValue: fromCents(incomeWithholdCents),
      transactionWithholdValue: fromCents(txWithholdCents),
      totalValue: fromCents(totalValueCents),
    },
    lines: calculatedLines,
  };
};

module.exports = {
  MAX_V2_ITEMS,
  formatMorInvoiceDate,
  formatMorReceiptDate,
  calculateLineTaxes,
  buildSellerDetails,
  buildV2InvoicePayload,
};
