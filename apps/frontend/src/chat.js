import { reactive } from "vue";
import { io } from "socket.io-client";
import { api } from "./api.js";
import { session } from "./session.js";

// Everything the main screen shows, kept in one place
export const chat = reactive({
  boxes: [],            // [{ id, name, description, role, muted, channels: [{ id, name, unread }] }]
  dms: [],              // [{ id, user: { id, displayName }, lastMessageAt, unread }]
  members: {},          // boxId -> { list: [...], myRole }
  boxesLoaded: false,
  connected: false,
  everConnected: false,
  instance: "",
  view: null,           // { type: "channel" | "dm", id }
  messages: [],
  historyLoaded: false,
  notice: "",
});

let socket = null;
let hooks = {};
let noticeTimer = null;

const MAX_BADGE = 99;
const sameView = (type, id) => chat.view && chat.view.type === type && chat.view.id === id;

export function showNotice(text) {
  chat.notice = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (chat.notice = ""), 6000);
}

export async function loadBoxes() {
  const res = await api("/boxes");
  chat.boxes = res.boxes;
  chat.boxesLoaded = true;
}

export async function loadDms() {
  const res = await api("/dms");
  chat.dms = res.dms;
}

export async function loadMembers(boxId) {
  const res = await api(`/boxes/${boxId}/members`);
  chat.members[boxId] = { list: res.members, myRole: res.myRole };
}

function findChannel(channelId) {
  for (const box of chat.boxes) {
    const channel = box.channels.find((c) => c.id === channelId);
    if (channel) return { box, channel };
  }
  return null;
}

// Show a channel or private chat
export function openView(type, id) {
  if (sameView(type, id)) return;
  chat.view = { type, id };
  chat.messages = [];
  chat.historyLoaded = false;
  if (type === "channel") {
    const found = findChannel(id);
    if (found) found.channel.unread = 0;
  } else {
    const dm = chat.dms.find((d) => d.id === id);
    if (dm) dm.unread = 0;
  }
  if (socket?.connected) socket.emit("open", { type, id });
}

export function closeView() {
  chat.view = null;
  chat.messages = [];
}

export function sendMessage(body) {
  if (!socket?.connected || !chat.view) return false;
  socket.emit("message", { body });
  return true;
}

// Reconnect so the server picks up a new display name
export function reconnect() {
  if (!socket) return;
  socket.disconnect();
  socket.connect();
}

export function connect(newHooks) {
  hooks = newHooks;
  if (socket) return;

  // WebSocket only: no long-polling, so the load balancer needs no sticky sessions.
  // The session cookie is sent automatically and checked by the server.
  socket = io({ transports: ["websocket"] });

  socket.on("connect", () => {
    chat.connected = true;
    chat.everConnected = true;
    if (chat.view) socket.emit("open", chat.view);
    // Catch up on anything that changed while disconnected
    loadBoxes().catch(() => {});
    loadDms().catch(() => {});
  });
  socket.on("disconnect", () => (chat.connected = false));
  socket.on("connect_error", (err) => {
    chat.connected = false;
    if (err.message === "unauthorized" || err.message === "needs_name") {
      hooks.onSessionLost?.(err.message);
    } else if (!socket.active) {
      setTimeout(() => socket?.connect(), 3000);
    }
  });

  socket.on("ready", ({ instance }) => (chat.instance = instance));

  socket.on("history", ({ type, id, messages }) => {
    if (!sameView(type, id)) return;
    chat.messages = messages;
    chat.historyLoaded = true;
    hooks.onMessages?.();
  });

  socket.on("message", ({ type, id, message }) => {
    if (!sameView(type, id)) return;
    chat.messages.push(message);
    if (message.userId !== session.user?.id) socket.emit("read", { messageId: message.id });
    hooks.onMessages?.();
  });

  socket.on("activity", ({ channelId, userId }) => {
    if (userId === session.user?.id || sameView("channel", channelId)) return;
    const found = findChannel(channelId);
    if (found) found.channel.unread = Math.min(found.channel.unread + 1, MAX_BADGE);
  });

  socket.on("dm_activity", ({ dmId, userId }) => {
    const dm = chat.dms.find((d) => d.id === dmId);
    if (!dm) {
      loadDms().catch(() => {});
      return;
    }
    dm.lastMessageAt = new Date().toISOString();
    if (userId !== session.user?.id && !sameView("dm", dmId)) dm.unread = Math.min(dm.unread + 1, MAX_BADGE);
    chat.dms.sort((a, b) => new Date(b.lastMessageAt || 0) - new Date(a.lastMessageAt || 0));
  });

  socket.on("presence", ({ userId, online }) => {
    for (const entry of Object.values(chat.members)) {
      const member = entry.list.find((m) => m.id === userId);
      if (member) member.online = online;
    }
  });

  socket.on("box_updated", ({ boxId }) => {
    loadBoxes().catch(() => {});
    if (chat.members[boxId]) loadMembers(boxId).catch(() => {});
  });
  socket.on("boxes_changed", () => loadBoxes().catch(() => {}));

  socket.on("box_removed", async ({ boxId, name, reason }) => {
    delete chat.members[boxId];
    await loadBoxes().catch(() => {});
    hooks.onBoxRemoved?.(boxId, name, reason);
  });

  socket.on("channel_removed", async ({ channelId, boxId }) => {
    await loadBoxes().catch(() => {});
    hooks.onChannelRemoved?.(channelId, boxId);
  });

  // An invite card changed (accepted, declined or no longer valid)
  socket.on("invite_updated", ({ inviteId, status }) => {
    for (const m of chat.messages) {
      if (m.invite && m.invite.id === inviteId) m.invite.status = status;
    }
  });

  socket.on("open_failed", ({ type, id, error }) => {
    if (sameView(type, id)) hooks.onOpenFailed?.(error);
  });

  socket.on("error_message", showNotice);
}

export function disconnect() {
  socket?.disconnect();
  socket = null;
  Object.assign(chat, {
    boxes: [], dms: [], members: {}, boxesLoaded: false, connected: false, everConnected: false,
    instance: "", view: null, messages: [], historyLoaded: false, notice: "",
  });
}
