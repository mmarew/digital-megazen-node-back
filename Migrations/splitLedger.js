// One-time, idempotent move from the old mixed dailyTransaction table to the
// split salesTransaction / purchaseTransaction / productBalance tables.
//
// - Sale rows keep their old dailySalesId as saleId, so creditCollection
//   references stay valid.
// - Purchase-only rows keep their old id as purchaseId, so debtPayment
//   references stay valid.
// - A legacy row that has both purchase and sales is split. The sale keeps the
//   old id. The purchase gets a new id and any debtPayment rows are moved to it.
// - dailyTransaction is left untouched as a backup.
const {
  insertSale,
  insertPurchase,
  rebuildBalances,
  dateKey,
  asNumber,
} = require("../Services/Ledger.service");

const cleanDate = (value) => {
  if (!value) return null;
  const key = dateKey(value);
  if (!key || key === "1900-01-01" || key.startsWith("0000-00-00")) return null;
  return key;
};

const migrateSplitLedger = async (pool) => {
  const [legacyCountRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM dailyTransaction`
  );
  const legacyTotal = Number(legacyCountRows?.[0]?.total || 0);
  if (legacyTotal === 0) return { skipped: true, reason: "no legacy rows" };

  const [salesCountRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM salesTransaction`
  );
  const [purchaseCountRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM purchaseTransaction`
  );
  const newTotal =
    Number(salesCountRows?.[0]?.total || 0) +
    Number(purchaseCountRows?.[0]?.total || 0);
  if (newTotal > 0) {
    return { skipped: true, reason: "new tables already hold rows" };
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // Make sure new ids created for split rows never collide with kept ids.
    const [maxLegacyRows] = await pool.query(
      `SELECT COALESCE(MAX(dailySalesId), 0) AS maxId FROM dailyTransaction`
    );
    const maxLegacyId = Number(maxLegacyRows?.[0]?.maxId || 0);
    const [seqRow] = await connection.query(
      `INSERT INTO ledgerSequence () VALUES ()`
    );
    if (seqRow.insertId <= maxLegacyId) {
      await connection.query(
        `ALTER TABLE ledgerSequence AUTO_INCREMENT = ${maxLegacyId + 1}`
      );
    }

    const [legacyRows] = await connection.query(
      `SELECT * FROM dailyTransaction ORDER BY registeredTimeDaily, dailySalesId`
    );

    const summary = { sales: 0, purchases: 0, splitRows: 0 };

    for (const row of legacyRows) {
      const legacyId = Number(row.dailySalesId);
      const purchaseQty = asNumber(row.purchaseQty);
      const cashQty = asNumber(row.salesQty);
      const creditQty = asNumber(row.creditsalesQty);
      const brokenQty = asNumber(row.brokenQty);
      const hasSales = cashQty + creditQty > 0;
      const hasPurchase = purchaseQty > 0;
      const salesTypeValues = row.salesTypeValues || null;
      const purchasePaymentType = row.purchasePaymentType || "On cash";
      const itemDetailInfo = row.itemDetailInfo || null;

      if (hasSales) {
        const saleId = await insertSale(connection, {
          ...row,
          saleIdOverride: undefined,
          businessId: row.businessId,
          ProductId: row.ProductId,
          mainProductId: row.mainProductId ?? row.ProductId,
          registeredBy: row.registeredBy,
          registeredTimeDaily: cleanDate(row.registeredTimeDaily),
          cashQty,
          creditQty,
          brokenQty,
          unitPrice: row.unitPrice,
          salesTypeValues:
            salesTypeValues ||
            (creditQty > 0 && cashQty === 0 ? "On credit" : "On cash"),
          creditPaymentDate: cleanDate(row.creditPaymentDate),
          Description: row.Description,
          itemDetailInfo,
          attachedFilesName: row.attachedFilesName,
        });
        // insertSale allocated a fresh id. Replace it with the legacy id so
        // creditCollection keeps pointing at the same sale.
        if (saleId !== legacyId) {
          await connection.query(
            `UPDATE salesTransaction SET saleId = ? WHERE saleId = ?`,
            [legacyId, saleId]
          );
          await connection.query(
            `UPDATE productBalance SET sourceId = ? WHERE sourceType IN ('sale','broken') AND sourceId = ?`,
            [legacyId, saleId]
          );
        }
        summary.sales += 1;
      }

      if (hasPurchase) {
        const newPurchaseId = await insertPurchase(connection, {
          businessId: row.businessId,
          ProductId: row.ProductId,
          mainProductId: row.mainProductId ?? row.ProductId,
          registeredBy: row.registeredBy,
          registeredTimeDaily: cleanDate(row.registeredTimeDaily),
          purchaseQty,
          brokenQty: hasSales ? 0 : brokenQty,
          unitCost: row.unitCost,
          purchasePaymentType,
          debtDueDate: cleanDate(row.debtDueDate),
          debtStatus: row.debtStatus || "initial",
          Description: row.Description,
          itemDetailInfo,
          attachedFilesName: row.attachedFilesName,
        });
        if (hasSales) {
          // Mixed row: this purchase got a fresh id. Move its debt payments.
          summary.splitRows += 1;
          if (newPurchaseId !== legacyId) {
            await connection.query(
              `UPDATE debtPayment SET dailySalesId = ? WHERE dailySalesId = ?`,
              [newPurchaseId, legacyId]
            );
          }
        } else if (newPurchaseId !== legacyId) {
          // Purchase-only row: keep the legacy id so debtPayment matches.
          await connection.query(
            `UPDATE purchaseTransaction SET purchaseId = ? WHERE purchaseId = ?`,
            [legacyId, newPurchaseId]
          );
          await connection.query(
            `UPDATE productBalance SET sourceId = ? WHERE sourceType IN ('purchase','broken') AND sourceId = ?`,
            [legacyId, newPurchaseId]
          );
        }
        summary.purchases += 1;
      }

      if (!hasSales && !hasPurchase) {
        // Broken-only or empty legacy row: keep it as a purchase row so the
        // breakage still reduces stock and stays visible in the audit view.
        const newPurchaseId = await insertPurchase(connection, {
          businessId: row.businessId,
          ProductId: row.ProductId,
          mainProductId: row.mainProductId ?? row.ProductId,
          registeredBy: row.registeredBy,
          registeredTimeDaily: cleanDate(row.registeredTimeDaily),
          purchaseQty: 0,
          brokenQty,
          unitCost: row.unitCost,
          purchasePaymentType,
          debtDueDate: cleanDate(row.debtDueDate),
          debtStatus: row.debtStatus || "initial",
          Description: row.Description,
          itemDetailInfo,
          attachedFilesName: row.attachedFilesName,
        });
        if (newPurchaseId !== legacyId) {
          await connection.query(
            `UPDATE purchaseTransaction SET purchaseId = ? WHERE purchaseId = ?`,
            [legacyId, newPurchaseId]
          );
          await connection.query(
            `UPDATE productBalance SET sourceId = ? WHERE sourceType IN ('purchase','broken') AND sourceId = ?`,
            [legacyId, newPurchaseId]
          );
        }
        summary.purchases += 1;
      }
    }

    // Rebuild balance rows once, cleanly, from the two source tables.
    const [businessRows] = await connection.query(
      `SELECT DISTINCT businessId FROM dailyTransaction WHERE businessId IS NOT NULL`
    );
    for (const { businessId } of businessRows) {
      await rebuildBalances(connection, businessId);
    }

    // Move the id sequence above every used id.
    const [maxRows] = await connection.query(
      `SELECT GREATEST(
        COALESCE((SELECT MAX(saleId) FROM salesTransaction), 0),
        COALESCE((SELECT MAX(purchaseId) FROM purchaseTransaction), 0)
      ) AS maxId`
    );
    const maxUsed = Number(maxRows?.[0]?.maxId || 0);
    const [nextSeq] = await connection.query(
      `INSERT INTO ledgerSequence () VALUES ()`
    );
    if (nextSeq.insertId <= maxUsed) {
      await connection.query(
        `ALTER TABLE ledgerSequence AUTO_INCREMENT = ${maxUsed + 1}`
      );
    }

    await connection.commit();
    console.log(
      `[migration] split ledger done: sales=${summary.sales}, purchases=${summary.purchases}, splitRows=${summary.splitRows}`
    );
    return { skipped: false, ...summary };
  } catch (error) {
    await connection.rollback();
    console.error("[migration] split ledger failed:", error);
    throw error;
  } finally {
    connection.release();
  }
};

module.exports = { migrateSplitLedger };
