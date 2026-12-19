// Helpers for public API shapes. API responses never include internal ids.
const rolePublic = (row) => ({
  roleUniqueId: row.roleUniqueId,
  roleName: row.roleName,
  roleDescription: row.roleDescription,
});

const depositPublic = (row) => ({
  depositUniqueId: row.uniqueId,
  customerUniqueId: row.customerUniqueId,
  amount: Number(row.amount),
  currency: row.currency,
  method: row.method,
  provider: row.provider,
  status: row.status,
  reference: row.reference,
  payerPhone: row.payerPhone,
  receiptFileName: row.receiptFileName,
  checkoutUrl: row.checkoutUrl,
  paymentMethod: row.paymentMethod,
  gatewayMessage: row.gatewayMessage,
  paidAt: row.paidAt,
  rejectReason: row.rejectReason,
  reviewedByUniqueId: row.reviewedByUniqueId || null,
  reviewedAt: row.reviewedAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const balancePublic = (row) => ({
  balanceUniqueId: row.uniqueId,
  customerUniqueId: row.customerUniqueId,
  transactionType: row.transactionType,
  transactionUniqueId: row.transactionUniqueId,
  adjustmentType: row.adjustmentType,
  amount: Number(row.amount),
  netBalance: Number(row.netBalance),
  note: row.note,
  createdByUniqueId: row.createdByUniqueId || null,
  createdAt: row.createdAt,
});

const planPublic = (row) => ({
  planUniqueId: row.planUniqueId,
  planCode: row.planCode,
  planName: row.planName,
  description: row.description,
  isFree: Boolean(row.isFree),
  isActive: Boolean(row.isActive),
  maxBusinesses: Number(row.maxBusinesses),
  maxProducts: Number(row.maxProducts),
  maxEmployees: Number(row.maxEmployees),
  maxSalesPerMonth: Number(row.maxSalesPerMonth),
  maxPurchasesPerMonth: Number(row.maxPurchasesPerMonth),
  createdByUniqueId: row.createdByUniqueId || null,
  updatedByUniqueId: row.updatedByUniqueId || null,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const pricingPublic = (row) => ({
  pricingUniqueId: row.pricingUniqueId,
  planUniqueId: row.planUniqueId,
  planCode: row.planCode,
  price: Number(row.price),
  currency: row.currency,
  durationDays: Number(row.durationDays),
  effectiveFrom: row.effectiveFrom,
  effectiveTo: row.effectiveTo,
  isActive: Boolean(row.isActive),
  createdByUniqueId: row.createdByUniqueId || null,
  updatedByUniqueId: row.updatedByUniqueId || null,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const subscriptionPublic = (row) => ({
  subscriptionUniqueId: row.subscriptionUniqueId,
  customerUniqueId: row.customerUniqueId,
  pricingUniqueId: row.pricingUniqueId,
  planCode: row.planCode,
  planName: row.planName,
  pricePaid: Number(row.pricePaid),
  currency: row.currency,
  durationDays: Number(row.durationDays),
  startDate: row.startDate,
  endDate: row.endDate,
  status: row.status,
  purchasedByUniqueId: row.purchasedByUniqueId || null,
  cancelledByUniqueId: row.cancelledByUniqueId || null,
  cancelledAt: row.cancelledAt,
  cancelReason: row.cancelReason,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

module.exports = {
  rolePublic,
  depositPublic,
  balancePublic,
  planPublic,
  pricingPublic,
  subscriptionPublic,
};
