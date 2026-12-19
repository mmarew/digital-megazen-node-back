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
  BusinessName VARCHAR(500) NOT NULL,
  uniqueBusinessName VARCHAR(500) NOT NULL,
  createdDate DATETIME NULL,
  ownerId INT NOT NULL,
  status VARCHAR(300) NOT NULL DEFAULT 'active',
  plan VARCHAR(30) NOT NULL DEFAULT 'trial',
  planExpiresAt DATETIME NULL,
  PRIMARY KEY (BusinessID),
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
