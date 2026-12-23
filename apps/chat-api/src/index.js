import express from "express";
import http from "node:http";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { createClient } from "redis";
import promClient from "prom-client";
import { config, log, INSTANCE } from "./config.js";
import { pool, migrate, cleanup } from "./db.js";
import { createAuth } from "./auth.js";
import { createBoxRoutes } from "./boxes.js";
import { attachRealtime } from "./realtime.js";

promClient.collectDefaultMetrics();

// ---------- Clients ----------
const pub = createClient({ url: config.redisUrl });
const sub = pub.duplicate();
const store = pub.duplicate(); // online status and rate limits
for (const c of [pub, sub, store]) c.on("error", (err) => log("error", "redis error", { err: err.message }));
await Promise.all([pub.connect(), sub.connect(), store.connect()]);
await migrate();

// ---------- HTTP ----------
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // one proxy (nginx) in front, so req.ip is the real client address

// Liveness: the process is running and can answer. Deliberately does not check the
// database or Redis, so an outage there does not make Kubernetes restart every copy.
app.get("/livez", (_req, res) => {
  res.json({ status: "ok", instance: INSTANCE });
});

// Readiness: this copy can serve requests (database and Redis reachable)
app.get("/healthz", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    await store.ping();
    res.json({ status: "ok", instance: INSTANCE });
  } catch (err) {
    log("error", "health check failed", { err: err.message });
    res.status(503).json({ status: "error" });
  }
});

app.get("/metrics", async (_req, res) => {
  res.set("Content-Type", promClient.register.contentType);
  res.end(await promClient.register.metrics());
});

const server = http.createServer(app);

// ---------- Socket.IO ----------
const io = new Server(server, {
  // Only accept WebSocket connections opened by our own site
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    callback(null, !origin || origin === config.allowedOrigin);
  },
});
io.adapter(createAdapter(pub, sub)); // events and room changes reach every replica

// Count and time every API request for Prometheus. The route label is the route pattern
// ("/api/boxes/:id"), never the raw path, so the number of label values stays small.
const httpDuration = new promClient.Histogram({
  name: "http_request_duration_seconds",
  help: "API request duration in seconds",
  labelNames: ["method", "route", "status"],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
});
app.use("/api", (req, res, next) => {
  const end = httpDuration.startTimer();
  res.on("finish", () => {
    const route = req.route ? req.baseUrl + req.route.path : "unmatched";
    end({ method: req.method, route, status: String(res.statusCode) });
  });
  next();
});

const auth = createAuth({ pool, store });
app.use("/api", express.json({ limit: "10kb" }), auth.router);
app.use("/api", createBoxRoutes({ pool, store, io, requireUser: auth.requireUser }));
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));

attachRealtime({ io, pool, store, auth });

server.listen(config.port, () => log("info", `chat-api listening on :${config.port}`));

// Housekeeping: remove expired sessions and old invites every hour
const cleanupTimer = setInterval(() => {
  cleanup().catch((err) => log("error", "cleanup failed", { err: err.message }));
}, 60 * 60 * 1000);
cleanupTimer.unref();

// ---------- Graceful shutdown (matters a lot in Kubernetes later) ----------
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log("info", "shutting down", { signal });
  try {
    // Lower the online count for everyone connected to this instance
    for (const socket of io.of("/").sockets.values()) {
      const userId = socket.data.user?.id;
      if (userId && socket.data.counted) {
        socket.data.counted = false;
        const count = await store.hIncrBy("online", String(userId), -1);
        if (count <= 0) await store.hDel("online", String(userId));
      }
    }
    io.close(); // clients reconnect to another replica
    await pool.end();
    await Promise.all([pub.quit(), sub.quit(), store.quit()]);
  } catch (err) {
    log("error", "error during shutdown", { err: err.message });
  }
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
