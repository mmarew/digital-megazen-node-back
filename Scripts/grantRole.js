#!/usr/bin/env node
// Server-side bootstrap: grant a role to a user by public UUIDs.
// Example:
//   node Scripts/grantRole.js --user-unique-id <uuidv4> --role-unique-id <uuidv4>
//   node Scripts/grantRole.js --user-unique-id <uuidv4> --role super_admin
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const { isUuid } = require("../Utils/uuid");
const roleService = require("../Services/role.service");
const { pool } = require("../Config/db.config");

const args = process.argv.slice(2);
const readArg = (name) => {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] : null;
};

const run = async () => {
  const userUniqueId = readArg("user-unique-id");
  const roleUniqueId = readArg("role-unique-id");
  const roleName = readArg("role");
  const reason = readArg("reason") || "bootstrap";

  if (!userUniqueId || !isUuid(userUniqueId)) {
    throw new Error("--user-unique-id must be a uuidv4");
  }
  if (roleUniqueId && !isUuid(roleUniqueId)) {
    throw new Error("--role-unique-id must be a uuidv4");
  }
  if (!roleUniqueId && !roleName) {
    throw new Error("Provide --role-unique-id <uuidv4> or --role <roleName>");
  }

  const result = await roleService.grantByBootstrap({
    userUniqueId,
    roleUniqueId,
    roleName,
    reason,
  });
  console.log(JSON.stringify(result));
};

run()
  .catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
