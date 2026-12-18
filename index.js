const http = require("http");
const cors = require("cors");
const express = require("express");
const path = require("path");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const WebSocket = require("ws");
const Config = require("./Config/app.config");
const Routes = require("./Routes/index.js");
const requestId = require("./middleware/RequestId");
const requestLogger = require("./middleware/RequestLogger");
const globalErrorHandler = require("./middleware/GlobalErrorHandler");
const {
  getPasswordResetPin,
  verifyPhoneNumberOfPinSender,
} = require("./Services/login.service.js");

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
    // Allow non-browser clients with no Origin header.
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

const wss = new WebSocket.Server({
  server: httpServer,
  maxPayload: 16 * 1024,
  verifyClient: ({ origin }, done) => {
    // In dev with no allowlist configured, permit local tooling.
    if (!Config.ALLOWED_WS_CLIENTS.length && !Config.IS_PRODUCTION) {
      return done(true);
    }
    if (origin && Config.ALLOWED_WS_CLIENTS.includes(origin)) return done(true);
    return done(false, 403, "Forbidden");
  },
});

let sendersWS = null;
const wsSend = (ws, payload) => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(typeof payload === "string" ? payload : JSON.stringify(payload));
  }
};

wss.on("connection", function connection(ws) {
  ws.on("message", async function incoming(message) {
    try {
      const raw = message.toString();
      if (raw.length > 16 * 1024) {
        return wsSend(ws, { Message: "Error", Error: "Message too large" });
      }
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        return wsSend(ws, { Message: "Error", Error: "Invalid message" });
      }
      const { flag } = data || {};

      if (flag === "sendMyPinViaSMS") {
        const result = await getPasswordResetPin();
        if (sendersWS && sendersWS.readyState === WebSocket.OPEN) {
          sendersWS.send(JSON.stringify(result));
          wsSend(ws, "success");
        } else {
          wsSend(ws, {
            Message: "Error",
            Error:
              "SMS sender is not connected. Please connect the sender device and try again.",
          });
        }
        return;
      }

      if (flag === "getUsersPinToSendSMS") {
        const { plainSecretkey, plainPhoneNumber } = data;
        const result = await verifyPhoneNumberOfPinSender({
          plainSecretkey,
          plainPhoneNumber,
        });
        if (result?.Message === "Success") {
          sendersWS = ws;
          wsSend(ws, "connection created");
          return;
        }
        wsSend(ws, "connection can't be created");
        return;
      }

      wsSend(ws, { Message: "Error", Error: "Unsupported action" });
    } catch (error) {
      console.error("[ws] message handling failed", error?.message || error);
      wsSend(ws, { Message: "Error", Error: "Internal server error" });
    }
  });

  ws.on("close", function close() {
    if (ws === sendersWS) {
      sendersWS = null;
    }
  });
});

const port = Config.PORT;
const startServer = async () => {
  try {
    await Databases.createBasicTables();
    httpServer.listen(port, () => {
      console.log(`Server is listening on port ${port}`);
    });
  } catch (error) {
    console.error("Failed to initialize database:", error);
    process.exit(1);
  }
};

startServer();

