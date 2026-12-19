const http = require("http");
const cors = require("cors");
const express = require("express");
const path = require("path");
const helmet = require("helmet");
const jwt = require("jsonwebtoken");
const rateLimit = require("express-rate-limit");
const Config = require("./Config/app.config");
const { withDbLock } = require("./Config/db.config");
const Routes = require("./Routes/index.js");
const requestId = require("./middleware/RequestId");
const requestLogger = require("./middleware/RequestLogger");
const globalErrorHandler = require("./middleware/GlobalErrorHandler");

if (Config.IS_PRODUCTION) {
  const issues = Config.assertProductionSafety();
  if (issues.length) {
    console.error("[startup] Unsafe production configuration:");
    for (const issue of issues) console.error(`- ${issue}`);
    process.exit(1);
  }
}

const server = express();
server.set("trust proxy", 1);

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (Config.ALLOWED_CLIENTS.includes(origin)) return callback(null, true);
    return callback(new Error("Not allowed by CORS"));
  },
  optionsSuccessStatus: 200,
};
server.use(cors(corsOptions));
server.use(express.json({ limit: "1mb" }));
server.use(express.urlencoded({ extended: true, limit: "1mb" }));

server.use(helmet());
server.use("/uploads", express.static(Config.UPLOAD_DIR));

// True only for a correctly signed JWT. Unsigned or fake tokens do not skip
// the IP limit.
const hasValidToken = (req) => {
  let raw =
    req.headers.authorization ||
    req.headers["x-access-token"] ||
    (req.body && req.body.token) ||
    (req.query && req.query.token);
  if (typeof raw === "string") raw = raw.replace(/^Bearer\s+/i, "").trim();
  if (!raw) return false;
  try {
    jwt.verify(raw, Config.TOKEN_KEY);
    return true;
  } catch (error) {
    return false;
  }
};

// Safety limit for requests without a valid token. Logged-in requests use the
// per-user limit in middleware/Auth.js, so users behind one shared IP do not
// block each other. Test mode turns this off for E2E speed.
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || 5000,
  skip: (req) =>
    Config.TEST.OTP_ENABLED ||
    Config.TEST.PASSWORD_ENABLED ||
    hasValidToken(req),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Try again later." },
});
server.use(limiter);

server.use(requestId);
server.use(requestLogger);

const Databases = require("./Database.js");

let dbInitError = null;
let dbReady = false;

server.get("/health", (req, res) => {
  if (dbReady) return res.json({ status: "ok", db: "connected" });
  return res.status(503).json({
    status: "degraded",
    db: "disconnected",
    error: dbInitError ? dbInitError.message : "Database not initialized",
  });
});

server.use(Routes);
server.use(globalErrorHandler);

const httpServer = http.createServer(server);

const port = Config.PORT;

const initDatabase = async () => {
  try {
    // Every worker calls this. The DB lock makes one worker build the schema
    // while the others wait, so parallel startups do not clash.
    const schemaInit = await withDbLock(
      "megazen_schema_init",
      () => Databases.createBasicTables(),
      60,
    );
    if (!schemaInit.locked) {
      throw new Error("Could not acquire schema init lock.");
    }
    const { expireSubscriptions } = require("./Services/subscription.service");
    const runExpiry = () =>
      expireSubscriptions().catch((error) => {
        console.error("Subscription expiry job failed:", error.message);
      });
    await runExpiry();
    const expiryTimer = setInterval(runExpiry, 60 * 60 * 1000);
    if (expiryTimer.unref) expiryTimer.unref();
    dbReady = true;
    dbInitError = null;
    console.log("Database initialized successfully.");
  } catch (error) {
    dbReady = false;
    dbInitError = error;
    console.error("Failed to initialize database:", error.message);
    console.error(error);
    // Do not crash the app; keep serving /health and retry in background.
    setTimeout(() => {
      console.log("Retrying database initialization...");
      initDatabase().catch((retryError) => {
        console.error("Database retry failed:", retryError.message);
      });
    }, 30000).unref?.();
  }
};

const startServer = async () => {
  httpServer.listen(port, () => {
    console.log(`Server is listening on port ${port}`);
  });
  await initDatabase();
};

startServer();
