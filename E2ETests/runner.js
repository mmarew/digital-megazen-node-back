#!/usr/bin/env node
// E2E test runner — megazen backend
//
//   node E2ETests/runner.js            # all suites
//   node E2ETests/runner.js 01 03      # only matching suite prefixes
//
// Prerequisites:
//   - MySQL up with credentials in .env
//   - Backend running on SERVER_PORT (default 2020): npm start
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const { usersData, backendURL } = require("./constants");
const { cleanupTestRows } = require("./db");
const { report } = require("./Reporter");
const { api } = require("./Utils");

const SUITES = [
  ["01", "./suites/01-auth.test.js", "runAuthTests"],
  ["02", "./suites/02-business.test.js", "runBusinessTests"],
  ["03", "./suites/03-employees.test.js", "runEmployeeTests"],
  ["04", "./suites/04-ledger.test.js", "runLedgerTests"],
  ["05", "./suites/05-tenancy.test.js", "runTenancyTests"],
  ["06", "./suites/06-roles.test.js", "runRoleTests"],
  ["07", "./suites/07-billing.test.js", "runBillingTests"],
  ["08", "./suites/08-all-apis.test.js", "runAllApisTests"],
];

const filterArgs = process.argv.slice(2);
const selected = SUITES.filter(
  ([id]) => filterArgs.length === 0 || filterArgs.includes(id)
);

const serverUp = async () => {
  try {
    const res = await fetch(`${backendURL}/health`, {
      signal: AbortSignal.timeout(4000),
    });
    return res.status < 500;
  } catch {
    return false;
  }
};

(async () => {
  console.log(`E2E against ${backendURL}`);
  if (!(await serverUp())) {
    console.error(
      `Backend not reachable at ${backendURL}. Start it first (npm start).`
    );
    process.exit(1);
  }

  // best-effort pre-clean so re-runs never collide
  try {
    await cleanupTestRows([usersData.owner.registerPhone, usersData.employee.registerPhone]);
  } catch (e) {
    console.warn("pre-run cleanup warning:", e.message);
  }

  for (const [id, file, fn] of selected) {
    try {
      const suite = require(file);
      await suite[fn]();
    } catch (error) {
      report.fail(`suite ${id} crashed`, error);
    }
  }

  // final cleanup of everything this run created
  try {
    await cleanupTestRows([
      usersData.owner.registerPhone,
      usersData.employee.registerPhone,
    ]);
    console.log("cleanup: all test rows removed");
  } catch (e) {
    console.warn("final cleanup warning:", e.message);
  }

  const ok = report.summary();
  process.exit(ok ? 0 : 1);
})();
