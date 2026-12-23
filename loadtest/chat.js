// Load test for Chatter Box: many people with the app open at once.
//
// Each virtual user keeps a live chat connection (Socket.IO over WebSocket) open and loads
// its boxes every 2 seconds, like the app does. With CHANNEL_ID set, each one also sends a
// short message every 5 seconds into that channel.
//
// Run (see the README, "Load test"):
//   k6 run -e SESSION=<your cb_session cookie> loadtest/chat.js
//
// Settings, all optional except SESSION:
//   BASE_URL     where the app runs                      default http://localhost
//   SESSION      value of the cb_session cookie of a signed-in browser
//   CHANNEL_ID   channel to send messages into           default: no messages
//                (each message reaches everyone in the channel: use PEAK=150 with messages)
//   PEAK         virtual users at the busiest point      default 300
//   RAMP         how long people take to arrive or leave default 1m
//   HOLD         how long to stay at the peak            default 4m

import http from "k6/http";
import { WebSocket } from "k6/websockets";
import { setTimeout, setInterval, clearInterval } from "k6/timers";
import { check, fail } from "k6";
import { Counter, Trend } from "k6/metrics";

const BASE_URL = (__ENV.BASE_URL || "http://localhost").replace(/\/$/, "");
const SESSION = __ENV.SESSION;
const CHANNEL_ID = __ENV.CHANNEL_ID ? Number(__ENV.CHANNEL_ID) : null;
const PEAK = Number(__ENV.PEAK || 300);
const RAMP = __ENV.RAMP || "1m";
const HOLD = __ENV.HOLD || "4m";

const CONNECTION_SECONDS = 60; // each user stays connected this long, then reconnects
const PAGE_LOAD_EVERY_MS = 2000;
const MESSAGE_EVERY_MS = 5000; // the server allows 10 messages per 10 seconds per connection

const chatReady = new Counter("chat_ready");
const chatFailed = new Counter("chat_failed");
const messagesSent = new Counter("chat_messages_sent");
const timeToReady = new Trend("chat_time_to_ready", true);

export const options = {
  scenarios: {
    chat: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: RAMP, target: PEAK }, // people arrive
        { duration: HOLD, target: PEAK }, // busy period: watch the autoscaler add API copies
        { duration: RAMP, target: 0 },    // people leave
      ],
      // Let each user finish its connection minute instead of cutting it off
      gracefulRampDown: "70s",
      gracefulStop: "70s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],         // fewer than 1% of page loads fail
    http_req_duration: ["p(95)<500"],       // 95% of page loads answer within half a second
    chat_time_to_ready: ["p(95)<2000"],     // 95% of chat connections are ready within 2 seconds
    chat_failed: ["count<10"],
  },
};

const headers = {
  Cookie: `cb_session=${SESSION}`,
  Origin: BASE_URL, // the API only accepts requests that come from its own site
};

export function setup() {
  if (!SESSION) fail("Set SESSION to the value of your cb_session cookie (see the README).");
  const res = http.get(`${BASE_URL}/api/me`, { headers });
  const user = res.status === 200 ? res.json("user") : null;
  if (res.status !== 200) {
    const what = res.status === 0 ? "could not be reached" : `answered ${res.status}`;
    fail(`${BASE_URL}/api/me ${what}. Check that the app is running at ${BASE_URL}.`);
  }
  if (!user) fail("The app did not accept that session. Sign in again and copy a fresh cb_session cookie.");
  if (!user.displayName) fail("This account has no display name yet. Pick one in the app first.");
  console.log(`Signed in as ${user.displayName}. Peak ${PEAK} users, messages ${CHANNEL_ID ? `to channel ${CHANNEL_ID}` : "off"}.`);
}

// Socket.IO packets over a plain WebSocket (Engine.IO protocol 4):
//   "0{...}" open    "2" ping -> answer "3"    "40" join the default namespace
//   "40{...}" joined "42[event, data]" an event  "44{...}" refused
export default function () {
  const url = `${BASE_URL.replace(/^http/, "ws")}/socket.io/?EIO=4&transport=websocket`;
  const started = Date.now();
  const ws = new WebSocket(url, null, { headers });
  const timers = [];
  let ready = false;

  const emit = (event, data) => ws.send(`42${JSON.stringify([event, data])}`);

  function startActivity() {
    // Load the boxes list, like the app does when it opens or refocuses
    timers.push(setInterval(() => {
      http.asyncRequest("GET", `${BASE_URL}/api/boxes`, null, { headers, tags: { name: "GET /api/boxes" } })
        .then((res) => check(res, { "boxes load": (r) => r.status === 200 }));
    }, PAGE_LOAD_EVERY_MS));

    if (CHANNEL_ID) {
      emit("open", { type: "channel", id: CHANNEL_ID });
      timers.push(setInterval(() => {
        emit("message", { body: `Load test message from user ${__VU} at ${new Date().toISOString()}` });
        messagesSent.add(1);
      }, MESSAGE_EVERY_MS));
    }
  }

  ws.onmessage = (event) => {
    const packet = String(event.data);
    if (packet === "2") return ws.send("3");
    if (packet.startsWith("0")) return ws.send("40");
    if (packet.startsWith("44")) {
      chatFailed.add(1);
      console.warn(`Chat connection refused: ${packet.slice(2)}`);
      return ws.close();
    }
    if (packet.startsWith("42")) {
      const [name, data] = JSON.parse(packet.slice(2));
      if (name === "ready" && !ready) {
        ready = true;
        chatReady.add(1);
        timeToReady.add(Date.now() - started);
        startActivity();
      } else if (name === "open_failed") {
        console.warn(`Could not open channel ${CHANNEL_ID}: ${data.error}`);
      } else if (name === "error_message") {
        console.warn(`Server said: ${data}`);
      }
    }
  };

  ws.onerror = (e) => {
    chatFailed.add(1);
    console.warn(`Chat connection error: ${e.error}`);
  };

  ws.onclose = () => {
    timers.forEach(clearInterval);
  };

  // Stay connected for a while, then leave; k6 starts the next iteration (a reconnect)
  setTimeout(() => ws.close(), CONNECTION_SECONDS * 1000);
}
