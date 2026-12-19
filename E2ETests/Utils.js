const { backendURL } = require("./constants");
const { report } = require("./Reporter");

const DEFAULT_TIMEOUT_MS = 15000;

/**
 * Thin fetch wrapper (megazen has no axios dependency; Node >= 18 ships
 * fetch + FormData natively). Token is sent in the JSON body for mutating
 * verbs and in the query string for GET/DELETE-without-body, mirroring how
 * middleware/Auth.js resolves it.
 */
const api = async (
  method,
  path,
  { token, body, query, form, headers: extraHeaders, expectStatus } = {}
) => {
  const url = new URL(path, backendURL);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, v);
    }
  }

  const methodUpper = method.toUpperCase();
  let payload;
  const headers = { ...(extraHeaders || {}) };
  if (form) {
    payload = form; // native FormData -> fetch sets multipart boundary
  } else if (methodUpper === "GET") {
    // fetch does not allow a body on GET; auth middleware reads query.token
    if (token) url.searchParams.set("token", token);
  } else if (body !== undefined || token) {
    // authMiddleware reads req.body.token, so authenticated requests must
    // always carry a JSON body even when there is no other payload
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(token ? { token, ...body } : body);
  }

  const res = await fetch(url, {
    method: methodUpper,
    headers,
    body: payload,
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  });

  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  return { status: res.status, data };
};

// ── Assertion helpers ────────────────────────────────────────────────────────
const assertEq = (actual, expected, label) => {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
};

const check = async (label, fn) => {
  try {
    await fn();
    report.pass(label);
    return true;
  } catch (error) {
    report.fail(label, error);
    return false;
  }
};

// Asserts HTTP status and returns response body for further checks
const expectStatus = (label, promise, expected) =>
  promise.then((res) => {
    assertEq(res.status, expected, `${label} status`);
    return res.data;
  });

/**
 * Payload-matrix engine — runs one VALID request then a battery of mutated
 * ones against the same endpoint. Every mutation is reported individually.
 *
 *   await matrix({
 *     path: "/Login", valid: { phoneNumber, Password },
 *     mutations: [
 *       { name: "missing password", remove: ["Password"] },
 *       { name: "empty phone", set: { phoneNumber: "" } },
 *       { name: "unregistered phone", set: {...}, expectStatus: 400,
 *         skipValid: true },   // don't run the valid case first
 *     ],
 *   });
 */
const matrix = async ({
  name,
  method = "POST",
  path,
  token,
  query,
  valid,
  mutations = [],
  runValid = true,
  validExpect = 200,
}) => {
  await check(`${name} — valid payload`, async () => {
    if (!runValid) return;
    const res = await api(method, path, { token, body: valid, query });
    assertEq(res.status, validExpect, "status");
  });

  for (const m of mutations) {
    await check(`${name} — ${m.name}`, async () => {
      let body = { ...valid };
      for (const key of m.remove || []) delete body[key];
      if (m.set) body = { ...body, ...m.set };
      if (m.replace !== undefined) body = m.replace;
      const res = await api(m.method || method, path, {
        token: m.token === undefined ? token : m.token,
        body,
        query: m.query || query,
      });
      const expectedStatus = m.expectStatus ?? 400;
      if (m.expectStatus === undefined) {
        // Accept documented legacy shapes too
        const ok =
          res.status === 400 ||
          (res.status === 200 &&
            JSON.stringify(res.data ?? "").includes("Error"));
        if (!ok) {
          throw new Error(
            `expected 400 or 200+Error body, got ${res.status} ${JSON.stringify(
              res.data
            ).slice(0, 160)}`
          );
        }
      } else {
        assertEq(res.status, expectedStatus, "status");
      }
      if (m.verify) await m.verify(res.data);
    });
  }
};

module.exports = { api, assertEq, check, expectStatus, matrix };
