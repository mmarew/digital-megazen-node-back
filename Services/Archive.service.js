const { pool } = require("../Config/db.config");

// Deleted sales and purchases are copied to ledgerArchive before removal.
// These functions list the deleted rows and put one back.

// Archived rows may carry ISO date strings. MySQL needs 'YYYY-MM-DD HH:mm:ss'.
const normalizeDates = (row) => {
  const out = { ...row };
  for (const key of Object.keys(out)) {
    const value = out[key];
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
      const d = new Date(value);
      if (!Number.isNaN(d.getTime())) {
        const pad = (n) => String(n).padStart(2, "0");
        out[key] = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      }
    }
  }
  return out;
};

const listArchives = async (query) => {
  try {
    const { businessId, page = 1, limit = 10 } = query;
    const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 100);
    const safePage = Math.min(Math.max(Number(page) || 1, 1), 100000);
    const offset = (safePage - 1) * safeLimit;

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM ledgerArchive WHERE businessId = ?`,
      [businessId]
    );
    const [rows] = await pool.query(
      `SELECT a.archiveId, a.businessId, a.sourceType, a.sourceId,
         a.deletedBy, a.deletedAt, a.restoredAt, a.payload,
         ut.employeeName, ut.userName
       FROM ledgerArchive a
       LEFT JOIN usersTable ut ON ut.userId = a.deletedBy
       WHERE a.businessId = ?
       ORDER BY a.archiveId DESC
       LIMIT ? OFFSET ?`,
      [businessId, safeLimit, offset]
    );

    return {
      Message: "Success",
      data: rows.map((row) => {
        let payload = {};
        try {
          payload = JSON.parse(row.payload || "{}");
        } catch {
          payload = {};
        }
        return {
          archiveId: row.archiveId,
          businessId: row.businessId,
          sourceType: row.sourceType,
          sourceId: row.sourceId,
          deletedBy: row.deletedBy,
          deletedByName:
            row.employeeName || row.userName || row.deletedBy || null,
          deletedAt: row.deletedAt,
          restoredAt: row.restoredAt,
          productName: payload?.row?.productName ?? null,
          summary:
            row.sourceType === "sale"
              ? {
                  qty:
                    Number(payload?.row?.cashQty || 0) +
                    Number(payload?.row?.creditQty || 0),
                  unitPrice: Number(payload?.row?.unitPrice || 0),
                }
              : {
                  qty: Number(payload?.row?.purchaseQty || 0),
                  unitCost: Number(payload?.row?.unitCost || 0),
                },
          row: payload?.row ?? null,
        };
      }),
      total: Number(countRows?.[0]?.total || 0),
      page: safePage,
      limit: safeLimit,
    };
  } catch (error) {
    console.log("error in listArchives", error);
    return { Message: "Error", Error: error.message };
  }
};

const restoreArchive = async (archiveId, businessId) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [archives] = await conn.query(
      `SELECT * FROM ledgerArchive WHERE archiveId = ? AND businessId = ? LIMIT 1`,
      [archiveId, businessId]
    );
    if (archives.length === 0) {
      await conn.rollback();
      return { Message: "Error", Error: "archive row not found" };
    }
    const archive = archives[0];
    if (archive.restoredAt) {
      await conn.rollback();
      return { Message: "Error", Error: "this row is already restored" };
    }

    const payload = JSON.parse(archive.payload || "{}");
    const row = payload.row;
    const balanceRows = payload.balanceRows || [];
    if (!row) {
      await conn.rollback();
      return { Message: "Error", Error: "archive data is empty" };
    }

    if (archive.sourceType === "sale") {
      const [exists] = await conn.query(
        `SELECT saleId FROM salesTransaction WHERE saleId = ? AND businessId = ? LIMIT 1`,
        [archive.sourceId, businessId]
      );
      if (exists.length > 0) {
        await conn.rollback();
        return { Message: "Error", Error: "a sale with this id exists now" };
      }
      const { productName, ...saleRow } = row;
      await conn.query(`INSERT INTO salesTransaction SET ?`, [
        normalizeDates(saleRow),
      ]);
      await conn.query(
        `DELETE FROM productBalance WHERE sourceId = ? AND sourceType IN ('sale','broken')`,
        [archive.sourceId]
      );
      for (const balanceRow of balanceRows) {
        const { balanceId, productName: _name, ...rest } = balanceRow;
        await conn.query(`INSERT INTO productBalance SET ?`, [normalizeDates(rest)]);
      }
    } else if (archive.sourceType === "purchase") {
      const [exists] = await conn.query(
        `SELECT purchaseId FROM purchaseTransaction WHERE purchaseId = ? AND businessId = ? LIMIT 1`,
        [archive.sourceId, businessId]
      );
      if (exists.length > 0) {
        await conn.rollback();
        return { Message: "Error", Error: "a purchase with this id exists now" };
      }
      const { productName, ...purchaseRow } = row;
      await conn.query(`INSERT INTO purchaseTransaction SET ?`, [
        normalizeDates(purchaseRow),
      ]);
      await conn.query(
        `DELETE FROM productBalance WHERE sourceId = ? AND sourceType IN ('purchase','broken')`,
        [archive.sourceId]
      );
      for (const balanceRow of balanceRows) {
        const { balanceId, productName: _name, ...rest } = balanceRow;
        await conn.query(`INSERT INTO productBalance SET ?`, [normalizeDates(rest)]);
      }
    } else {
      await conn.rollback();
      return { Message: "Error", Error: "unknown archive type" };
    }

    await conn.query(
      `UPDATE ledgerArchive SET restoredAt = NOW() WHERE archiveId = ?`,
      [archiveId]
    );
    await conn.commit();
    return {
      Message: "Success",
      data: {
        archiveId: Number(archiveId),
        sourceType: archive.sourceType,
        sourceId: archive.sourceId,
        restored: true,
      },
    };
  } catch (error) {
    await conn.rollback();
    console.log("error in restoreArchive", error);
    return { Message: "Error", Error: error.message };
  } finally {
    conn.release();
  }
};

module.exports = { listArchives, restoreArchive };
