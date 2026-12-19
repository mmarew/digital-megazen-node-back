// PM2 cluster config. Run: npm run start:cluster
// PM2 starts one Node process per instance on port 2020 (shared port).
require("dotenv").config();

const os = require("os");

const cpuCount = os.cpus().length || 1;
const poolSize = Math.max(2, Number(process.env.DB_CONNECTION_LIMIT) || 20);
const maxConnections = Number(process.env.DB_MAX_CONNECTIONS) || 151;
// Keep some DB connections free for admin, backups, and the expiry lock.
const maxWorkersByDb = Math.max(1, Math.floor((maxConnections - 11) / poolSize));
const defaultInstances = Math.max(1, Math.min(cpuCount, maxWorkersByDb, 8));
const instances = Math.max(1, Number(process.env.INSTANCES) || defaultInstances);

module.exports = {
  apps: [
    {
      name: "megazen-api",
      script: "./index.js",
      cwd: __dirname,
      instances,
      exec_mode: "cluster",
      watch: false,
      max_memory_restart: "600M",
      kill_timeout: 5000,
      listen_timeout: 10000,
      merge_logs: true,
      time: true,
      env: {
        NODE_ENV: "production",
      },
      env_production: {
        NODE_ENV: "production",
      },
    },
  ],
};
