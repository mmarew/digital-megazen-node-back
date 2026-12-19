// Simple load test for the MegaZen API. It uses only Node built-in fetch.
//
// Examples:
//   npm run loadtest
//   LOADTEST_CONCURRENCY=100 LOADTEST_DURATION=20 npm run loadtest
//   LOADTEST_PATH=/Subscription/me LOADTEST_TOKENS="token1,token2" npm run loadtest
//
// Env vars:
//   LOADTEST_URL          Base URL (default http://127.0.0.1:2020)
//   LOADTEST_PATH         Path to call (default /health)
//   LOADTEST_METHOD       HTTP method (default GET)
//   LOADTEST_CONCURRENCY  Parallel requests (default 50)
//   LOADTEST_DURATION     Seconds to run (default 15)
//   LOADTEST_TIMEOUT_MS   Timeout per request (default 10000)
//   LOADTEST_TOKENS       Comma-separated JWTs. Each worker uses a different token.
//   LOADTEST_BODY         JSON body string for POST/PUT requests (optional)

const config = {
  baseUrl: (process.env.LOADTEST_URL || "http://127.0.0.1:2020").replace(/\/$/, ""),
  path: process.env.LOADTEST_PATH || "/health",
  method: (process.env.LOADTEST_METHOD || "GET").toUpperCase(),
  concurrency: Math.max(1, Number(process.env.LOADTEST_CONCURRENCY) || 50),
  durationSec: Math.max(1, Number(process.env.LOADTEST_DURATION) || 15),
  timeoutMs: Math.max(100, Number(process.env.LOADTEST_TIMEOUT_MS) || 10000),
  tokens: String(process.env.LOADTEST_TOKENS || "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean),
  body: process.env.LOADTEST_BODY || null,
};

const latencies = [];
const statusCounts = {};
let networkErrors = 0;
const errorSamples = [];

const targetUrl = `${config.baseUrl}${config.path.startsWith("/") ? "" : "/"}${config.path}`;

const percentile = (sorted, p) => {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
};

const oneRequest = async (workerIndex) => {
  const headers = {};
  if (config.tokens.length > 0) {
    headers.Authorization = `Bearer ${config.tokens[workerIndex % config.tokens.length]}`;
  }
  if (config.body) headers["Content-Type"] = "application/json";

  const started = process.hrtime.bigint();
  try {
    const response = await fetch(targetUrl, {
      method: config.method,
      headers,
      body: config.body && config.method !== "GET" ? config.body : undefined,
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    await response.arrayBuffer();
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    latencies.push(elapsedMs);
    statusCounts[response.status] = (statusCounts[response.status] || 0) + 1;
  } catch (error) {
    networkErrors += 1;
    if (errorSamples.length < 5) errorSamples.push(error.message);
  }
};

const worker = async (workerIndex, endAt) => {
  while (Date.now() < endAt) {
    await oneRequest(workerIndex);
  }
};

(async () => {
  console.log("MegaZen load test");
  console.log(`Target: ${config.method} ${targetUrl}`);
  console.log(`Concurrency: ${config.concurrency}, Duration: ${config.durationSec}s`);
  if (config.tokens.length) console.log(`Token count: ${config.tokens.length}`);

  const startedAt = Date.now();
  const endAt = startedAt + config.durationSec * 1000;
  await Promise.all(
    Array.from({ length: config.concurrency }, (_, index) => worker(index, endAt))
  );
  const totalSeconds = (Date.now() - startedAt) / 1000;

  latencies.sort((a, b) => a - b);
  const totalRequests = latencies.length + networkErrors;
  const avg =
    latencies.length > 0
      ? latencies.reduce((sum, value) => sum + value, 0) / latencies.length
      : 0;
  const badStatuses = Object.entries(statusCounts)
    .filter(([status]) => Number(status) >= 400)
    .reduce((sum, [, count]) => sum + count, 0);

  console.log("\nResults");
  console.log(`Requests: ${totalRequests} (${(totalRequests / totalSeconds).toFixed(1)} req/s)`);
  console.log(`Status counts: ${JSON.stringify(statusCounts)}`);
  console.log(`Network errors: ${networkErrors}`);
  console.log(
    `Latency ms: min=${percentile(latencies, 0).toFixed(1)} avg=${avg.toFixed(1)} ` +
      `p50=${percentile(latencies, 50).toFixed(1)} p95=${percentile(latencies, 95).toFixed(1)} ` +
      `p99=${percentile(latencies, 99).toFixed(1)} max=${percentile(latencies, 100).toFixed(1)}`
  );
  if (errorSamples.length) console.log(`Error samples: ${errorSamples.join(" | ")}`);
  if (statusCounts[429]) {
    console.log(
      "Hint: 429 means rate limit. Pass LOADTEST_TOKENS with real JWTs. " +
        "For protected routes, raise USER_RATE_LIMIT_MAX for the test only."
    );
  }

  if (networkErrors > 0 || badStatuses > 0) {
    console.error(`FAIL: ${networkErrors} network errors, ${badStatuses} responses with status >= 400.`);
    process.exitCode = 1;
  } else {
    console.log("PASS: all requests returned status < 400.");
  }
})();
