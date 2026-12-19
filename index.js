const http = require("http");
const cors = require("cors");
const express = require("express");
const path = require("path");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const Config = require("./Config/app.config");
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
server.use("/uploads", express.static(path.join(__dirname, "uploads")));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
});
server.use(limiter);

server.use(requestId);
server.use(requestLogger);

const Databases = require("./Database.js");

server.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

server.use(Routes);
server.use(globalErrorHandler);

const httpServer = http.createServer(server);

const port = Config.PORT;
const startServer = async () => {
  try {
    await Databases.createBasicTables();
    const { expireSubscriptions } = require("./Services/subscription.service");
    const runExpiry = () => expireSubscriptions().catch((error) => {
      console.error("Subscription expiry job failed:", error.message);
    });
    await runExpiry();
    const expiryTimer = setInterval(runExpiry, 60 * 60 * 1000);
    if (expiryTimer.unref) expiryTimer.unref();
    httpServer.listen(port, () => {
      console.log(`Server is listening on port ${port}`);
    });
  } catch (error) {
    console.error("Failed to initialize database:", error);
    process.exit(1);
  }
};

startServer();
