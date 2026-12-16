import promClient from "prom-client";
import { log, INSTANCE } from "./config.js";
import { toId } from "./security.js";
import { MESSAGE_SELECT, shapeMessage } from "./messages.js";

const connectedGauge = new promClient.Gauge({ name: "chat_connected_sockets", help: "Sockets connected to this instance" });
const messagesCounter = new promClient.Counter({ name: "chat_messages_total", help: "Messages sent through this instance", labelNames: ["kind"] });

const MESSAGE_LIMIT = 10;          // messages ...
const MESSAGE_WINDOW_MS = 10_000;  // ... per 10 seconds, per connection


export function attachRealtime({ io, pool, store, auth }) {
  // Every connection must carry a valid session cookie and a chosen display name
  io.use(async (socket, next) => {
    try {
      const user = await auth.userFromCookieHeader(socket.handshake.headers.cookie);
      if (!user) return next(new Error("unauthorized"));
      if (!user.displayName) return next(new Error("needs_name"));
      socket.data.user = { id: Number(user.id), displayName: user.displayName };
      next();
    } catch (err) {
      log("error", "socket auth failed", { err: err.message });
      next(new Error("server_error"));
    }
  });

  async function boxIdsOf(userId) {
    const { rows } = await pool.query("SELECT box_id FROM box_members WHERE user_id = $1", [userId]);
    return rows.map((r) => Number(r.box_id));
  }

  async function announcePresence(userId, online) {
    const boxes = await boxIdsOf(userId);
    if (boxes.length) io.to(boxes.map((b) => `box:${b}`)).emit("presence", { userId, online });
  }

  // Check access to a channel or private chat. Returns details, or null when not allowed.
  async function access(type, id, userId) {
    if (type === "channel") {
      const { rows } = await pool.query(
        `SELECT c.box_id FROM channels c
           JOIN box_members bm ON bm.box_id = c.box_id AND bm.user_id = $2
          WHERE c.id = $1`,
        [id, userId]
      );
      return rows[0] ? { room: `ch:${id}`, boxId: Number(rows[0].box_id) } : null;
    }
    if (type === "dm") {
      const { rows } = await pool.query(
        "SELECT user_low, user_high FROM dm_threads WHERE id = $1 AND (user_low = $2 OR user_high = $2)",
        [id, userId]
      );
      return rows[0] ? { room: `dm:${id}`, users: [Number(rows[0].user_low), Number(rows[0].user_high)] } : null;
    }
    return null;
  }

  async function markRead(type, id, userId, messageId) {
    if (type === "channel") {
      await pool.query(
        `INSERT INTO channel_reads (user_id, channel_id, last_read_id) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, channel_id) DO UPDATE SET last_read_id = GREATEST(channel_reads.last_read_id, EXCLUDED.last_read_id)`,
        [userId, id, messageId]
      );
    } else {
      await pool.query(
        `INSERT INTO dm_reads (user_id, dm_id, last_read_id) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, dm_id) DO UPDATE SET last_read_id = GREATEST(dm_reads.last_read_id, EXCLUDED.last_read_id)`,
        [userId, id, messageId]
      );
    }
  }

  // Wrap async handlers so one failure never crashes the process
  const safe = (socket, fn) => async (...args) => {
    try {
      await fn(...args);
    } catch (err) {
      log("error", "socket handler failed", { err: err.message, socket: socket.id });
      socket.emit("error_message", "The server could not complete that action. Try again.");
    }
  };

  io.on("connection", (socket) => {
    const user = socket.data.user;
    connectedGauge.inc();
    socket.data.sent = [];

    // Every event handler below is registered straight away, before any waiting.
    // Browsers send "open" the moment they connect; a handler added after an await
    // would miss it. The setup that needs the database runs alongside.
    socket.join(`user:${user.id}`);
    (async () => {
      try {
        socket.join((await boxIdsOf(user.id)).map((b) => `box:${b}`));
        const count = await store.hIncrBy("online", String(user.id), 1);
        socket.data.counted = true; // this connection is included in the online count
        if (socket.disconnected) {
          // Left while setting up: undo the count now, because the disconnect handler already ran
          socket.data.counted = false;
          const left = await store.hIncrBy("online", String(user.id), -1);
          if (left <= 0) await store.hDel("online", String(user.id));
          return;
        }
        if (count === 1) await announcePresence(user.id, true);
      } catch (err) {
        log("error", "socket setup failed", { err: err.message });
      }
    })();
    socket.emit("ready", { instance: INSTANCE });

    // Show a channel or private chat: send its history and start live updates
    socket.on("open", safe(socket, async ({ type, id } = {}) => {
      id = toId(id);
      if (!id) return;
      const target = await access(type, id, user.id);
      if (!target) {
        socket.emit("open_failed", { type, id, error: "You no longer have access to this conversation." });
        return;
      }
      if (socket.data.view && socket.data.view.room !== target.room) socket.leave(socket.data.view.room);
      socket.data.view = { type, id, room: target.room };
      socket.join(target.room);

      const column = type === "channel" ? "m.channel_id" : "m.dm_id";
      const { rows } = await pool.query(`${MESSAGE_SELECT} WHERE ${column} = $1 ORDER BY m.id DESC LIMIT 50`, [id]);
      const messages = rows.reverse().map(shapeMessage);
      socket.emit("history", { type, id, messages });
      if (messages.length) await markRead(type, id, user.id, messages[messages.length - 1].id);
    }));

    socket.on("message", safe(socket, async ({ body } = {}) => {
      const view = socket.data.view;
      if (!view) return;

      const now = Date.now();
      socket.data.sent = socket.data.sent.filter((t) => now - t < MESSAGE_WINDOW_MS);
      if (socket.data.sent.length >= MESSAGE_LIMIT) {
        socket.emit("error_message", "You are sending messages too fast. Wait a few seconds.");
        return;
      }

      body = String(body ?? "").trim().slice(0, 1000);
      if (!body) return;

      // Check access again: membership may have changed since the chat was opened
      const target = await access(view.type, view.id, user.id);
      if (!target) {
        socket.leave(view.room);
        socket.data.view = undefined;
        socket.emit("open_failed", { type: view.type, id: view.id, error: "You no longer have access to this conversation." });
        return;
      }
      socket.data.sent.push(now);

      const column = view.type === "channel" ? "channel_id" : "dm_id";
      const { rows } = await pool.query(
        `INSERT INTO messages (${column}, user_id, username, body) VALUES ($1, $2, $3, $4)
         RETURNING id, user_id AS "userId", username, body, created_at AS "createdAt", kind`,
        [view.id, user.id, user.displayName, body]
      );
      const message = shapeMessage(rows[0]);
      messagesCounter.inc({ kind: view.type });

      io.to(view.room).emit("message", { type: view.type, id: view.id, message, instance: INSTANCE });
      if (view.type === "channel") {
        io.to(`box:${target.boxId}`).emit("activity", { boxId: target.boxId, channelId: view.id, messageId: message.id, userId: user.id });
      } else {
        await pool.query("UPDATE dm_threads SET last_message_at = now() WHERE id = $1", [view.id]);
        io.to(target.users.map((u) => `user:${u}`)).emit("dm_activity", { dmId: view.id, messageId: message.id, userId: user.id });
      }
      await markRead(view.type, view.id, user.id, message.id);
    }));

    // The person has seen messages up to this one in the open conversation
    socket.on("read", safe(socket, async ({ messageId } = {}) => {
      const view = socket.data.view;
      messageId = toId(messageId);
      if (!view || !messageId) return;
      await markRead(view.type, view.id, user.id, messageId);
    }));

    socket.on("disconnect", safe(socket, async () => {
      connectedGauge.dec();
      if (!socket.data.counted) return; // never counted, or already handled during shutdown
      socket.data.counted = false;
      const count = await store.hIncrBy("online", String(user.id), -1);
      if (count <= 0) {
        await store.hDel("online", String(user.id));
        await announcePresence(user.id, false);
      }
    }));
  });
}
