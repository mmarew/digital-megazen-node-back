// Dump all tables of the megazen database to backups/backup-<timestamp>.json.
// Run: npm run backup
const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const { pool } = require("../Config/db.config");

const backupDir = path.resolve(__dirname, "..", process.env.BACKUP_DIR || "backups");

(async () => {
  try {
    const [tables] = await pool.query("SHOW TABLES");
    const names = tables.map((row) => Object.values(row)[0]);
    const data = { createdAt: new Date().toISOString(), tables: {} };
    for (const name of names) {
      const [rows] = await pool.query(`SELECT * FROM \`${name}\``);
      data.tables[name] = rows;
    }
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = path.join(backupDir, `backup-${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify(data));
    console.log(`Backup saved: ${file} (${names.length} tables)`);
  } catch (error) {
    console.error("Backup failed:", error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
