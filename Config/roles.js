// Fixed platform roles. These ids and UUIDs must match Scripts/schema.sql.
const ROLES = {
  SUPER_ADMIN: {
    roleId: 1,
    roleUniqueId: "2e508ef2-2089-49e3-a062-38926b14696b",
    roleName: "super_admin",
    roleDescription: "Full platform control.",
  },
  ADMIN: {
    roleId: 2,
    roleUniqueId: "2ffc3d7b-72b3-4bb1-b884-38a1e753470a",
    roleName: "admin",
    roleDescription: "Daily platform operations.",
  },
  CUSTOMER: {
    roleId: 3,
    roleUniqueId: "a3ec30ee-aaa8-4ac6-b67a-38935d49b08d",
    roleName: "customer",
    roleDescription: "Customer and business owner.",
  },
  SYSTEM: {
    roleId: 4,
    roleUniqueId: "9c4daf23-8d2b-43e0-bdd7-27238974db64",
    roleName: "system",
    roleDescription: "Internal automated system actor.",
  },
};

const SYSTEM_ACCOUNT_UNIQUE_ID = "e9bac27e-73d0-4a82-a7fa-de7dde7d3e22";
const SYSTEM_USER_ROLE_UNIQUE_ID = "69ca4f40-4ec6-43c2-925f-68554c3d12ac";

const ROLE_LIST = Object.values(ROLES);

const ROLE_BY_NAME = Object.fromEntries(ROLE_LIST.map((r) => [r.roleName, r]));

module.exports = {
  ROLES,
  ROLE_LIST,
  ROLE_BY_NAME,
  SYSTEM_ACCOUNT_UNIQUE_ID,
  SYSTEM_USER_ROLE_UNIQUE_ID,
};
