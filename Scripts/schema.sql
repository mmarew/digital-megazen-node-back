-- MegaZen schema. One source of truth for a clean database.
-- Run `npm run db:reset` in development to drop and rebuild everything.

CREATE TABLE IF NOT EXISTS usersTable (
  userId INT NOT NULL AUTO_INCREMENT,
  uniqueId VARCHAR(37) NOT NULL,
  userName VARCHAR(600),
  phoneNumber VARCHAR(200) NOT NULL,
  employeeName VARCHAR(600) NOT NULL,
  PRIMARY KEY (userId),
  UNIQUE KEY uniq_users_uniqueId (uniqueId),
  UNIQUE KEY uniq_users_phone (phoneNumber)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS userCredential (
  credentialId INT NOT NULL AUTO_INCREMENT,
  userId INT NOT NULL,
  uniqueId VARCHAR(90) NOT NULL,
  password VARCHAR(200) NOT NULL,
  passwordStatus VARCHAR(90) NOT NULL DEFAULT 'active',
  passwordResetPinHash VARCHAR(255) NULL,
  passwordResetExpiresAt DATETIME NULL,
  passwordResetAttempts INT NOT NULL DEFAULT 0,
  passwordResetVerifiedAt DATETIME NULL,
  PRIMARY KEY (credentialId),
  UNIQUE KEY uniq_credential_user (userId),
  UNIQUE KEY uniq_credential_uniqueId (uniqueId),
  CONSTRAINT fk_credential_user FOREIGN KEY (userId) REFERENCES usersTable(userId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Business (
  BusinessID INT NOT NULL AUTO_INCREMENT,
  businessUUID CHAR(36) NULL,
  BusinessName VARCHAR(500) NOT NULL,
  uniqueBusinessName VARCHAR(500) NOT NULL,
  createdDate DATETIME NULL,
  ownerId INT NOT NULL,
  status VARCHAR(300) NOT NULL DEFAULT 'active',
  plan VARCHAR(30) NOT NULL DEFAULT 'trial',
  planExpiresAt DATETIME NULL,
  PRIMARY KEY (BusinessID),
  UNIQUE KEY uniq_business_uuid (businessUUID),
  UNIQUE KEY uniq_business_uniqueName (uniqueBusinessName),
  KEY idx_business_owner (ownerId),
  CONSTRAINT fk_business_owner FOREIGN KEY (ownerId) REFERENCES usersTable(userId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS employeeTable (
  employeeId INT NOT NULL AUTO_INCREMENT,
  hiredDate DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  userIdInEmployee INT NOT NULL,
  BusinessIDEmployee INT NOT NULL,
  employerId INT NULL,
  employeeRole VARCHAR(300) NOT NULL DEFAULT '[]',
  PRIMARY KEY (employeeId),
  UNIQUE KEY uniq_employee_membership (userIdInEmployee, BusinessIDEmployee),
  KEY idx_employee_business (BusinessIDEmployee),
  CONSTRAINT fk_employee_business FOREIGN KEY (BusinessIDEmployee) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS products (
  ProductId INT NOT NULL AUTO_INCREMENT,
  productRegistrationDate DATE NULL,
  registeredBy INT NULL,
  mainProductId INT NULL,
  productsUnitCost FLOAT NOT NULL DEFAULT 0,
  prevUnitCost FLOAT NULL,
  productsUnitPrice FLOAT NOT NULL DEFAULT 0,
  prevUnitPrice FLOAT NULL,
  productName VARCHAR(900) NOT NULL,
  prevProductName VARCHAR(1000) NULL,
  minimumQty FLOAT NOT NULL DEFAULT 0,
  prevMinimumQty FLOAT NULL,
  Status ENUM('active','changed','replaced','active_but_updated','deleted','updated') NOT NULL DEFAULT 'active',
  changedBy INT NULL,
  changedAt DATE NULL,
  businessId INT NOT NULL,
  PRIMARY KEY (ProductId),
  KEY idx_products_business_status (businessId, Status),
  CONSTRAINT fk_products_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ledgerSequence (
  seqId INT NOT NULL AUTO_INCREMENT,
  PRIMARY KEY (seqId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS salesTransaction (
  saleId INT NOT NULL,
  businessId INT NOT NULL,
  ProductId INT NOT NULL,
  mainProductId INT NULL,
  registeredBy INT NOT NULL,
  registeredTimeDaily DATE NOT NULL,
  cashQty FLOAT NOT NULL DEFAULT 0,
  creditQty FLOAT NOT NULL DEFAULT 0,
  brokenQty FLOAT NOT NULL DEFAULT 0,
  unitPrice FLOAT NOT NULL DEFAULT 0,
  salesTypeValues VARCHAR(50) NULL,
  creditPaymentDate DATE NULL,
  Description VARCHAR(2000) NULL,
  itemDetailInfo TEXT NULL,
  attachedFilesName VARCHAR(4000) NULL,
  PRIMARY KEY (saleId),
  KEY idx_sales_business_date (businessId, registeredTimeDaily),
  KEY idx_sales_product_date (businessId, ProductId, registeredTimeDaily),
  CONSTRAINT fk_sales_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS purchaseTransaction (
  purchaseId INT NOT NULL,
  businessId INT NOT NULL,
  ProductId INT NOT NULL,
  mainProductId INT NULL,
  registeredBy INT NOT NULL,
  registeredTimeDaily DATE NOT NULL,
  purchaseQty FLOAT NOT NULL DEFAULT 0,
  brokenQty FLOAT NOT NULL DEFAULT 0,
  unitCost FLOAT NOT NULL DEFAULT 0,
  purchasePaymentType VARCHAR(50) NULL,
  debtDueDate DATE NULL,
  debtStatus VARCHAR(30) NOT NULL DEFAULT 'initial',
  Description VARCHAR(2000) NULL,
  itemDetailInfo TEXT NULL,
  attachedFilesName VARCHAR(4000) NULL,
  PRIMARY KEY (purchaseId),
  KEY idx_purchase_business_date (businessId, registeredTimeDaily),
  KEY idx_purchase_product_date (businessId, ProductId, registeredTimeDaily),
  CONSTRAINT fk_purchase_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS productBalance (
  balanceId INT NOT NULL AUTO_INCREMENT,
  businessId INT NOT NULL,
  ProductId INT NOT NULL,
  mainProductId INT NULL,
  movementDate DATE NOT NULL,
  sourceType ENUM('sale','purchase','broken','adjustment') NOT NULL,
  sourceId INT NOT NULL,
  qtyChange FLOAT NOT NULL DEFAULT 0,
  registeredBy INT NULL,
  note VARCHAR(500) NULL,
  PRIMARY KEY (balanceId),
  UNIQUE KEY uniq_balance_source (sourceType, sourceId),
  KEY idx_balance_product_date (businessId, mainProductId, movementDate),
  KEY idx_balance_source (sourceType, sourceId),
  CONSTRAINT fk_balance_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ledgerArchive (
  archiveId INT NOT NULL AUTO_INCREMENT,
  businessId INT NOT NULL,
  sourceType ENUM('sale','purchase') NOT NULL,
  sourceId INT NOT NULL,
  payload LONGTEXT NOT NULL,
  deletedBy INT NULL,
  deletedAt DATETIME NOT NULL,
  restoredAt DATETIME NULL,
  PRIMARY KEY (archiveId),
  KEY idx_archive_business (businessId, deletedAt),
  CONSTRAINT fk_archive_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bankDeposits (
  bankDepositsId INT NOT NULL AUTO_INCREMENT,
  clientSideUniqueId VARCHAR(100) NOT NULL,
  depositedAmount FLOAT NOT NULL,
  depositedDate DATE NULL,
  depositedBy INT NULL,
  businessId INT NOT NULL,
  accountNumber VARCHAR(20) NULL,
  depositsDescriptions VARCHAR(900) NULL,
  attachedFilesName VARCHAR(300) NOT NULL DEFAULT 'No file',
  PRIMARY KEY (bankDepositsId),
  UNIQUE KEY uniq_bank_business_clientId (businessId, clientSideUniqueId),
  KEY idx_bank_business_date (businessId, depositedDate),
  CONSTRAINT fk_bank_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS debtPayment (
  paymentId INT NOT NULL AUTO_INCREMENT,
  dailySalesId INT NOT NULL,
  paidDate DATE NULL,
  paidAmount FLOAT NOT NULL,
  paierId INT NULL,
  businessId INT NOT NULL,
  productId INT NULL,
  Descriptions VARCHAR(3000) NULL,
  paymentType ENUM('On cash','By bank') NULL,
  attachedDebtPaymbentFilesName VARCHAR(300) NULL,
  PRIMARY KEY (paymentId),
  KEY idx_debt_business (businessId),
  KEY idx_debt_purchase (dailySalesId),
  CONSTRAINT fk_debt_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS creditCollection (
  collectionId INT NOT NULL AUTO_INCREMENT,
  collectionDate DATE NULL,
  userId INT NULL,
  collectionAmount FLOAT NOT NULL,
  registrationSource ENUM('total','Single') NOT NULL DEFAULT 'total',
  businessId INT NOT NULL,
  targtedProductId INT NULL,
  transactionId INT NULL,
  collectionAttachedFiles VARCHAR(300) NOT NULL DEFAULT 'No file',
  collectedBy VARCHAR(3000) NULL,
  descriptions VARCHAR(3000) NULL,
  PRIMARY KEY (collectionId),
  KEY idx_credit_business (businessId),
  KEY idx_credit_sale (transactionId),
  CONSTRAINT fk_credit_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS costs (
  costsId INT NOT NULL AUTO_INCREMENT,
  costName VARCHAR(3000) NOT NULL,
  registeredBy INT NULL,
  expItemRegistrationDate DATE NULL,
  unitCost FLOAT NOT NULL DEFAULT 0,
  attachedExpItemFiles VARCHAR(1000) NULL,
  status ENUM('active','deleted','updated') NOT NULL DEFAULT 'active',
  deletedAt DATE NULL,
  deletedBy INT NULL,
  businessId INT NOT NULL,
  PRIMARY KEY (costsId),
  KEY idx_costs_business (businessId, status),
  CONSTRAINT fk_costs_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS expenses (
  expenseId INT NOT NULL AUTO_INCREMENT,
  costId INT NOT NULL,
  registeredBy INT NULL,
  costAmount FLOAT NOT NULL,
  costDescription VARCHAR(9000) NOT NULL,
  costRegisteredDate DATE NOT NULL,
  status ENUM('active','deleted','updated') NOT NULL DEFAULT 'active',
  deletedAt DATE NULL,
  deletedBy INT NULL,
  attachedFilesName VARCHAR(1000) NULL,
  businessId INT NOT NULL,
  PRIMARY KEY (expenseId),
  KEY idx_expenses_business_date (businessId, costRegisteredDate),
  CONSTRAINT fk_expenses_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS CashOnHand (
  cashOnHandId INT NOT NULL AUTO_INCREMENT,
  cashOnHandAmount FLOAT NOT NULL,
  cashOnHandStatus ENUM('active','inactive') NOT NULL DEFAULT 'active',
  businessId INT NOT NULL,
  PRIMARY KEY (cashOnHandId),
  KEY idx_cash_business (businessId),
  CONSTRAINT fk_cash_business FOREIGN KEY (businessId) REFERENCES Business(BusinessID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Fixed platform roles. Role ids are fixed internal values and are never
-- returned by an API. roleUniqueId is the public uuidv4 value.
CREATE TABLE IF NOT EXISTS roles (
  roleId TINYINT UNSIGNED NOT NULL,
  roleUniqueId CHAR(36) NOT NULL,
  roleName VARCHAR(50) NOT NULL,
  roleDescription VARCHAR(255) NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NULL,
  PRIMARY KEY (roleId),
  UNIQUE KEY uniq_roles_uniqueId (roleUniqueId),
  UNIQUE KEY uniq_roles_name (roleName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS userRoles (
  userRoleId INT NOT NULL AUTO_INCREMENT,
  userRoleUniqueId CHAR(36) NOT NULL,
  userId INT NOT NULL,
  roleId TINYINT UNSIGNED NOT NULL,
  status ENUM('active','inactive','suspend') NOT NULL DEFAULT 'active',
  statusReason VARCHAR(500) NULL,
  createdBy INT NULL,
  updatedBy INT NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (userRoleId),
  UNIQUE KEY uniq_userRoles_uniqueId (userRoleUniqueId),
  UNIQUE KEY uniq_userRoles_pair (userId, roleId),
  KEY idx_userRoles_user_status (userId, status),
  KEY idx_userRoles_role_status (roleId, status),
  CONSTRAINT fk_userRoles_user FOREIGN KEY (userId) REFERENCES usersTable(userId) ON DELETE CASCADE,
  CONSTRAINT fk_userRoles_role FOREIGN KEY (roleId) REFERENCES roles(roleId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS userRoleStatusHistory (
  historyId INT NOT NULL AUTO_INCREMENT,
  historyUniqueId CHAR(36) NOT NULL,
  userRoleId INT NOT NULL,
  userRoleUniqueId CHAR(36) NOT NULL,
  userId INT NOT NULL,
  userUniqueId CHAR(36) NOT NULL,
  roleId TINYINT UNSIGNED NOT NULL,
  roleUniqueId CHAR(36) NOT NULL,
  oldStatus ENUM('active','inactive','suspend') NULL,
  newStatus ENUM('active','inactive','suspend') NOT NULL,
  reason VARCHAR(500) NULL,
  changedBy INT NULL,
  changedByUniqueId CHAR(36) NULL,
  changedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (historyId),
  UNIQUE KEY uniq_userRoleHistory_uniqueId (historyUniqueId),
  KEY idx_userRoleHistory_userRole (userRoleUniqueId, changedAt),
  KEY idx_userRoleHistory_user (userUniqueId, changedAt),
  KEY idx_userRoleHistory_changedAt (changedAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS customerDeposit (
  depositId INT NOT NULL AUTO_INCREMENT,
  uniqueId CHAR(36) NOT NULL,
  customerId INT NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'ETB',
  method ENUM('manual','gateway') NOT NULL,
  provider VARCHAR(30) NULL,
  status ENUM('requested','PENDING','approved','COMPLETED','rejected','FAILED') NOT NULL DEFAULT 'requested',
  reference VARCHAR(100) NULL,
  payerPhone VARCHAR(30) NULL,
  externalTransactionId VARCHAR(255) NULL,
  receiptFileName VARCHAR(300) NULL,
  checkoutUrl TEXT NULL,
  paymentMethod VARCHAR(100) NULL,
  gatewayMessage VARCHAR(2000) NULL,
  paidAt DATETIME NULL,
  rejectReason VARCHAR(2000) NULL,
  reviewedBy INT NULL,
  reviewedAt DATETIME NULL,
  createdBy INT NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (depositId),
  UNIQUE KEY uniq_deposit_uniqueId (uniqueId),
  UNIQUE KEY uniq_deposit_externalTxn (externalTransactionId),
  KEY idx_deposit_customer_created (customerId, createdAt),
  KEY idx_deposit_status (status),
  KEY idx_deposit_customer_status (customerId, status),
  CONSTRAINT fk_deposit_customer FOREIGN KEY (customerId) REFERENCES usersTable(userId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS customerBalance (
  balanceId INT NOT NULL AUTO_INCREMENT,
  uniqueId CHAR(36) NOT NULL,
  customerId INT NOT NULL,
  transactionType ENUM('Deposit','Subscription','Refund','Adjustment') NOT NULL,
  transactionUniqueId CHAR(36) NOT NULL,
  adjustmentType ENUM('creation','reversal','adjustment') NOT NULL DEFAULT 'creation',
  amount DECIMAL(12,2) NOT NULL,
  netBalance DECIMAL(12,2) NOT NULL,
  note VARCHAR(500) NULL,
  createdBy INT NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (balanceId),
  UNIQUE KEY uniq_balance_uniqueId (uniqueId),
  UNIQUE KEY uniq_balance_event (transactionType, transactionUniqueId, adjustmentType),
  KEY idx_balance_customer_row (customerId, balanceId),
  KEY idx_balance_txn (transactionType, transactionUniqueId),
  CONSTRAINT fk_balance_customer FOREIGN KEY (customerId) REFERENCES usersTable(userId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS subscriptionPlan (
  planId INT NOT NULL AUTO_INCREMENT,
  planUniqueId CHAR(36) NOT NULL,
  planCode VARCHAR(30) NOT NULL,
  planName VARCHAR(100) NOT NULL,
  description VARCHAR(1000) NULL,
  isFree TINYINT(1) NOT NULL DEFAULT 0,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  maxBusinesses INT NOT NULL,
  maxProducts INT NOT NULL,
  maxEmployees INT NOT NULL,
  maxSalesPerMonth INT NOT NULL,
  maxPurchasesPerMonth INT NOT NULL,
  createdBy INT NULL,
  updatedBy INT NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (planId),
  UNIQUE KEY uniq_plan_uniqueId (planUniqueId),
  UNIQUE KEY uniq_plan_code (planCode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS subscriptionPricing (
  pricingId INT NOT NULL AUTO_INCREMENT,
  pricingUniqueId CHAR(36) NOT NULL,
  planId INT NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'ETB',
  durationDays INT NOT NULL,
  effectiveFrom DATE NOT NULL,
  effectiveTo DATE NULL,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  createdBy INT NULL,
  updatedBy INT NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (pricingId),
  UNIQUE KEY uniq_pricing_uniqueId (pricingUniqueId),
  KEY idx_pricing_plan_dates (planId, isActive, effectiveFrom, effectiveTo),
  CONSTRAINT fk_pricing_plan FOREIGN KEY (planId) REFERENCES subscriptionPlan(planId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS customerSubscription (
  subscriptionId INT NOT NULL AUTO_INCREMENT,
  subscriptionUniqueId CHAR(36) NOT NULL,
  customerId INT NOT NULL,
  pricingId INT NOT NULL,
  planCode VARCHAR(30) NOT NULL,
  planName VARCHAR(100) NOT NULL,
  pricePaid DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  durationDays INT NOT NULL,
  startDate DATETIME NOT NULL,
  endDate DATETIME NOT NULL,
  status ENUM('active','expired','cancelled') NOT NULL DEFAULT 'active',
  purchasedBy INT NULL,
  cancelledBy INT NULL,
  cancelledAt DATETIME NULL,
  cancelReason VARCHAR(1000) NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (subscriptionId),
  UNIQUE KEY uniq_subscription_uniqueId (subscriptionUniqueId),
  KEY idx_subscription_customer_status (customerId, status, endDate),
  KEY idx_subscription_customer_start (customerId, startDate),
  CONSTRAINT fk_subscription_customer FOREIGN KEY (customerId) REFERENCES usersTable(userId) ON DELETE CASCADE,
  CONSTRAINT fk_subscription_pricing FOREIGN KEY (pricingId) REFERENCES subscriptionPricing(pricingId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Fixed roles seed. UUIDs stay constant across seed runs.
INSERT IGNORE INTO roles (roleId, roleUniqueId, roleName, roleDescription) VALUES
  (1, '2e508ef2-2089-49e3-a062-38926b14696b', 'super_admin', 'Full platform control.'),
  (2, '2ffc3d7b-72b3-4bb1-b884-38a1e753470a', 'admin', 'Daily platform operations.'),
  (3, 'a3ec30ee-aaa8-4ac6-b67a-38935d49b08d', 'customer', 'Customer and business owner.'),
  (4, '9c4daf23-8d2b-43e0-bdd7-27238974db64', 'system', 'Internal automated system actor.');

-- Internal system account: no credential row, so it cannot log in.
INSERT IGNORE INTO usersTable (uniqueId, userName, employeeName, phoneNumber)
VALUES ('e9bac27e-73d0-4a82-a7fa-de7dde7d3e22', 'system', 'MegaZen System', 'system');

INSERT IGNORE INTO userRoles (userRoleUniqueId, userId, roleId, status, statusReason, createdBy, updatedBy, createdAt, updatedAt)
SELECT '69ca4f40-4ec6-43c2-925f-68554c3d12ac', u.userId, 4, 'active', 'system seed', NULL, NULL, NOW(), NOW()
FROM usersTable u WHERE u.uniqueId = 'e9bac27e-73d0-4a82-a7fa-de7dde7d3e22';

INSERT IGNORE INTO userRoleStatusHistory
  (historyUniqueId, userRoleId, userRoleUniqueId, userId, userUniqueId, roleId, roleUniqueId, oldStatus, newStatus, reason, changedBy, changedByUniqueId, changedAt)
SELECT '4ffcd2ee-f8b2-49b5-b874-a40ef0d04a6b', ur.userRoleId, ur.userRoleUniqueId, ur.userId, u.uniqueId, ur.roleId, r.roleUniqueId, NULL, 'active', 'system seed', NULL, NULL, NOW()
FROM userRoles ur JOIN usersTable u ON u.userId = ur.userId JOIN roles r ON r.roleId = ur.roleId
WHERE ur.userRoleUniqueId = '69ca4f40-4ec6-43c2-925f-68554c3d12ac';
