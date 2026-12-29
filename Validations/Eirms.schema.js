const { Joi, id, amount, date } = require("./shared.schema");

const TAX_CODES = ["VAT15", "VAT0", "VATEX", "DRF1", "DRF5", "HOTEL5"];

const businessIdBody = Joi.object({
  businessId: id().required(),
});

const businessIdQuery = Joi.object({
  businessId: id().required(),
});

const upsertConfig = Joi.object({
  businessId: id().required(),
  tin: Joi.string().trim().min(5).max(20).required(),
  legalName: Joi.string().trim().min(2).max(200).required(),
  vatNumber: Joi.string().trim().max(30).allow("", null),
  vatRegDate: date().allow("", null),
  regionCode: Joi.string().trim().max(10).required(),
  cityCode: Joi.string().trim().max(100).required(),
  weredaCode: Joi.string().trim().max(50).required(),
  kebele: Joi.string().trim().max(100).allow("", null),
  houseNumber: Joi.string().trim().max(50).allow("", null),
  phone: Joi.string().trim().min(6).max(20).required(),
  email: Joi.string().trim().email().max(150).allow("", null),
  systemType: Joi.string().trim().uppercase().valid("POS", "ERP", "EBM").default("POS"),
  systemNumber: Joi.string().trim().min(2).max(20).required(),
  clientId: Joi.string().trim().min(5).max(100).required(),
  clientSecret: Joi.string().trim().allow("", null),
  apiKey: Joi.string().trim().allow("", null),
  certPem: Joi.string().trim().allow("", null),
  privateKeyPem: Joi.string().trim().allow("", null),
  isVatExempt: Joi.boolean().default(false),
  drfCode: Joi.string().trim().uppercase().valid("DRF1", "DRF5").allow("", null),
  hotelTaxEnabled: Joi.boolean().default(false),
  nextInvoiceCounter: Joi.number().integer().min(1).optional(),
  nextDocumentNumber: Joi.number().integer().min(1).optional(),
  nextReceiptCounter: Joi.number().integer().min(1).optional(),
});

const checkoutItem = Joi.object({
  productId: id().required(),
  mainProductId: id().allow(null),
  itemCode: Joi.string().trim().max(100).allow("", null),
  name: Joi.string().trim().max(255).allow("", null),
  natureOfSupplies: Joi.string().trim().lowercase().valid("goods", "services").allow("", null),
  unit: Joi.string().trim().max(20).allow("", null),
  quantity: Joi.number().greater(0).required(),
  unitPrice: amount().optional(),
  discount: Joi.number().min(0).default(0),
  harmonizationCode: Joi.string().trim().max(50).allow("", null),
  taxCodes: Joi.array().items(Joi.string().trim().uppercase().valid(...TAX_CODES)).min(1).optional(),
});

const buyerSchema = Joi.object({
  tin: Joi.string().trim().max(20).allow("", null),
  vatNumber: Joi.string().trim().max(25).allow("", null),
  legalName: Joi.string().trim().max(100).allow("", null),
  idType: Joi.string().trim().max(10).allow("", null),
  idNumber: Joi.string().trim().max(30).allow("", null),
  country: Joi.string().trim().max(10).allow("", null),
  region: Joi.string().trim().max(50).allow("", null),
  city: Joi.string().trim().max(50).allow("", null),
  zone: Joi.string().trim().max(50).allow("", null),
  wereda: Joi.string().trim().max(50).allow("", null),
  kebele: Joi.string().trim().max(50).allow("", null),
  houseNumber: Joi.string().trim().max(50).allow("", null),
  phone: Joi.string().trim().max(30).allow("", null),
  email: Joi.string().trim().email().max(150).allow("", null),
});

const checkout = Joi.object({
  businessId: id().required(),
  invoiceType: Joi.string()
    .trim()
    .uppercase()
    .valid("INV", "CRE", "DEB", "RTN", "INT", "FIN")
    .default("INV"),
  transactionType: Joi.string()
    .trim()
    .uppercase()
    .valid("B2B", "B2C", "B2G", "G2B", "G2C")
    .default("B2C"),
  reason: Joi.string().trim().max(100).allow("", null),
  relatedDocumentIrn: Joi.string().trim().length(64).allow("", null),
  paymentMode: Joi.string()
    .trim()
    .uppercase()
    .valid("CASH", "CREDIT", "CHEQUE", "BANK_TRANSFER", "MOBILE_MONEY", "OTHER")
    .default("CASH"),
  paymentTerm: Joi.string()
    .trim()
    .uppercase()
    .valid("IMMIDIATE", "IMMEDIATE", "CREDIT", "PARTIAL")
    .default("IMMIDIATE"),
  creditPaymentDate: date().allow("", null),
  currency: Joi.string().trim().uppercase().length(3).default("ETB"),
  exchangeRate: Joi.number().min(1).allow(null),
  cashierName: Joi.string().trim().max(100).allow("", null),
  salesPersonName: Joi.string().trim().max(100).allow("", null),
  date: Joi.string().trim().max(40).allow("", null),
  incomeWithholdValue: Joi.number().min(0).default(0),
  transactionWithholdValue: Joi.number().min(0).default(0),
  issueReceiptImmediately: Joi.boolean().default(true),
  allowNegativeStock: Joi.boolean().default(false),
  buyer: buyerSchema.default({}),
  items: Joi.array().items(checkoutItem).min(1).max(150).required(),
  transactionDetails: Joi.object({
    chequeNumber: Joi.string().trim().max(50).allow("", null),
    cpoNumber: Joi.string().trim().max(50).allow("", null),
    documentNumber: Joi.string().trim().max(50).allow("", null),
    paymentServiceProvider: Joi.string().trim().max(100).allow("", null),
    otherPaymentServiceProviderName: Joi.string().trim().max(100).allow("", null),
    accountNumber: Joi.string().trim().max(100).allow("", null),
    transactionNumber: Joi.string().trim().max(100).allow("", null),
  }).default({}),
});

const issueReceipt = Joi.object({
  businessId: id().required(),
  collectedAmount: Joi.number().greater(0).required(),
  paymentCoverage: Joi.string().trim().uppercase().valid("FULL", "PARTIAL").optional(),
  remainingAmount: Joi.number().min(0).allow(null),
  modeOfPayment: Joi.string()
    .trim()
    .uppercase()
    .valid("CASH", "CHEQUE", "BANK_TRANSFER", "MOBILE_MONEY", "OTHER")
    .default("CASH"),
  reason: Joi.string().trim().max(200).allow("", null),
  receiptDate: Joi.string().trim().max(40).allow("", null),
  manualReceiptNumber: Joi.string().trim().max(100).allow("", null),
  collectorName: Joi.string().trim().max(100).allow("", null),
  chequeNumber: Joi.string().trim().max(50).allow("", null),
  cpoNumber: Joi.string().trim().max(50).allow("", null),
  documentNumber: Joi.string().trim().max(50).allow("", null),
  paymentServiceProvider: Joi.string().trim().max(100).allow("", null),
  otherPaymentServiceProviderName: Joi.string().trim().max(100).allow("", null),
  accountNumber: Joi.string().trim().max(100).allow("", null),
  transactionNumber: Joi.string().trim().max(100).allow("", null),
});

const verifyInvoice = Joi.object({
  businessId: id().required(),
  irn: Joi.string().trim().length(64).optional(),
});

const cancelInvoice = Joi.object({
  businessId: id().required(),
  reasonCode: Joi.string().trim().min(1).max(20).required(),
  remark: Joi.string().trim().max(500).allow("", null),
});

const listInvoices = Joi.object({
  businessId: id().required(),
  status: Joi.string().trim().valid("PENDING", "A", "ERROR", "CANCELLED").allow("", null),
  invoiceType: Joi.string().trim().uppercase().valid("INV", "CRE", "DEB", "RTN", "INT", "FIN").allow("", null),
  transactionType: Joi.string().trim().uppercase().valid("B2B", "B2C", "B2G", "G2B", "G2C").allow("", null),
  fromDate: date().allow("", null),
  toDate: date().allow("", null),
  search: Joi.string().trim().max(200).allow("", null),
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

const bulkCallback = Joi.object({
  conversationId: Joi.string().trim().allow("", null),
  irn: Joi.string().trim().allow("", null),
  documentNumber: Joi.string().trim().allow("", null),
  status: Joi.string().trim().allow("", null),
}).unknown(true);

module.exports = {
  businessIdBody,
  businessIdQuery,
  upsertConfig,
  checkout,
  issueReceipt,
  verifyInvoice,
  cancelInvoice,
  listInvoices,
  bulkCallback,
};
