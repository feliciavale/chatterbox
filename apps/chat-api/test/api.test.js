// End-to-end test of the API. It starts two copies of the server on different ports,
// sharing one PostgreSQL and one Redis, the same way the two replicas run in Docker.
// Needs PostgreSQL and Redis running; set DATABASE_URL and REDIS_URL if they are not
// on the defaults. Run with: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { io } from "socket.io-client";

const PORTS = [3101, 3102];
const ORIGIN = "http://localhost:8080";
const RUN = Date.now().toString(36); // keeps names unique if the database is reused
const servers = [];
const sockets = [];

async function waitForHealth(port) {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://localhost:${port}/healthz`);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await sleep(200);
  }
  throw new Error(`Server on port ${port} did not become healthy`);
}

before(async () => {
  for (const port of PORTS) {
    const child = spawn(process.execPath, ["src/index.js"], {
      env: { ...process.env, PORT: String(port), APP_URL: ORIGIN, DEV_LOGIN: "true", NODE_ENV: "test" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.output = "";
    child.stdout.on("data", (d) => (child.output += d));
    child.stderr.on("data", (d) => (child.output += d));
    servers.push(child);
    // The second copy starts after the first has finished creating the tables
    await waitForHealth(port).catch((err) => {
      console.error(child.output);
      throw err;
    });
  }
});

after(async () => {
  for (const s of sockets) s.close();
  for (const child of servers) {
    child.kill("SIGTERM");
    await new Promise((resolve) => (child.exitCode !== null ? resolve() : child.once("exit", resolve)));
  }
});

// A signed-in test user that talks to one server copy
async function signIn(name, port) {
  let cookie = "";
  const call = async (method, path, body) => {
    const res = await fetch(`http://localhost:${port}/api${path}`, {
      method,
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0];
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };
  const email = `${name.toLowerCase()}-${RUN}@example.com`;
  assert.equal((await call("POST", "/auth/dev", { email })).status, 200);
  const displayName = `${name} ${RUN}`;
  assert.equal((await call("POST", "/me/display-name", { displayName })).status, 200);
  const me = (await call("GET", "/me")).data.user;
  return { call, port, displayName, id: me.id, cookie: () => cookie };
}

// Live connection for a user, with a helper that waits for one event
function connect(user) {
  const socket = io(`http://localhost:${user.port}`, {
    transports: ["websocket"],
    extraHeaders: { cookie: user.cookie(), origin: ORIGIN },
    reconnection: false,
  });
  sockets.push(socket);
  const next = (event, match = () => true, ms = 5000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for "${event}"`)), ms);
      const handler = (payload) => {
        if (!match(payload)) return;
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(payload);
      };
      socket.on(event, handler);
    });
  return { socket, next };
}

test("health check and metrics respond", async () => {
  const health = await fetch(`http://localhost:${PORTS[0]}/healthz`);
  assert.equal(health.status, 200);
  const live = await fetch(`http://localhost:${PORTS[0]}/livez`);
  assert.equal(live.status, 200);
  const metrics = await (await fetch(`http://localhost:${PORTS[0]}/metrics`)).text();
  assert.match(metrics, /process_cpu/);
});

test("signed-out requests are refused", async () => {
  const res = await fetch(`http://localhost:${PORTS[0]}/api/boxes`, { headers: { origin: ORIGIN } });
  assert.equal(res.status, 401);
});

test("API requests are measured by route pattern", async () => {
  await fetch(`http://localhost:${PORTS[0]}/api/no-such-page/12345`);
  const metrics = await (await fetch(`http://localhost:${PORTS[0]}/metrics`)).text();
  const lines = metrics.split("\n").filter((l) => l.startsWith("http_request_duration_seconds_count"));
  // Signed-out requests are refused before a route is chosen, so they share one label value
  assert.ok(lines.some((l) => l.includes('route="unmatched"') && l.includes('status="401"')), lines.join("\n"));
  // A route that needs no sign-in is counted under its own pattern
  await fetch(`http://localhost:${PORTS[0]}/api/config`);
  const after = await (await fetch(`http://localhost:${PORTS[0]}/metrics`)).text();
  assert.match(after, /http_request_duration_seconds_count\{[^}]*route="\/api\/config"[^}]*status="200"/);
  // Raw paths never become labels
  assert.ok(!after.includes("12345"));
});

test("requests from another website are blocked", async () => {
  const res = await fetch(`http://localhost:${PORTS[0]}/api/auth/dev`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://evil.example" },
    body: JSON.stringify({ email: `evil-${RUN}@example.com` }),
  });
  assert.equal(res.status, 403);
});

test("boxes, invites, roles, private chats and live messages across two server copies", async () => {
  const ana = await signIn("Ana", PORTS[0]);
  const ben = await signIn("Ben", PORTS[1]);
  const cal = await signIn("Cal", PORTS[1]);

  // Ana creates a box with a #general channel
  const created = await ana.call("POST", "/boxes", { name: "CI Box", description: "Made by the test" });
  assert.equal(created.status, 200);
  const { boxId, channelId } = created.data;

  // Someone outside the box cannot see it
  assert.equal((await ben.call("GET", `/boxes/${boxId}/members`)).status, 404);

  // Ben joins with an invite link
  const link = await ana.call("POST", `/boxes/${boxId}/invite`, { expiresIn: "1d", maxUses: 10 });
  assert.equal(link.status, 200);
  assert.equal((await ben.call("POST", `/invites/${link.data.invite.code}/accept`)).status, 200);

  // A plain member cannot make invite links
  assert.equal((await ben.call("POST", `/boxes/${boxId}/invite`, {})).status, 403);

  const members = (await ana.call("GET", `/boxes/${boxId}/members`)).data.members;
  assert.deepEqual(members.map((m) => m.role).sort(), ["member", "owner"]);

  // Live chat: Ana is on server 1, Ben on server 2. A message must cross between them.
  const a = connect(ana);
  const b = connect(ben);
  await Promise.all([a.next("ready"), b.next("ready")]);
  const historyA = a.next("history");
  const historyB = b.next("history");
  a.socket.emit("open", { type: "channel", id: channelId });
  b.socket.emit("open", { type: "channel", id: channelId });
  await Promise.all([historyA, historyB]);

  const text = `hello from server 1 (${RUN})`;
  const received = b.next("message", (p) => p.message?.body === text);
  a.socket.emit("message", { body: text });
  const got = await received;
  assert.equal(got.message.body, text);
  assert.equal(got.message.userId, ana.id);
  assert.equal(got.message.username, ana.displayName);

  // Ana invites Cal directly; Cal gets an invite card in a private chat and joins
  const direct = await ana.call("POST", `/boxes/${boxId}/direct-invites`, { userId: cal.id });
  assert.equal(direct.status, 200);
  const c = connect(cal);
  await c.next("ready");
  const calHistory = c.next("history");
  c.socket.emit("open", { type: "dm", id: direct.data.dmId });
  const card = (await calHistory).messages.find((m) => m.kind === "invite");
  assert.ok(card, "Cal should see an invite card");
  assert.equal(card.invite.boxId, boxId);
  assert.equal(card.invite.status, "pending");
  assert.equal((await cal.call("POST", `/direct-invites/${card.invite.id}/accept`)).status, 200);
  const after = (await ana.call("GET", `/boxes/${boxId}/members`)).data.members;
  assert.ok(after.some((m) => m.id === cal.id), "Cal should now be a member");

  // Private chat between Ben and Cal, found by display name
  const found = (await ben.call("GET", `/users?q=${encodeURIComponent(cal.displayName)}`)).data.users;
  assert.ok(found.some((u) => u.id === cal.id));
  const dm = await ben.call("POST", "/dms", { userId: cal.id });
  assert.equal(dm.status, 200);
  // Ana is not part of that chat and cannot open it
  const denied = a.next("open_failed");
  a.socket.emit("open", { type: "dm", id: dm.data.dm.id });
  await denied;

  // Ana's requests on the first copy are counted under the route pattern, not the box id
  const metrics = await (await fetch(`http://localhost:${PORTS[0]}/metrics`)).text();
  assert.match(metrics, /http_request_duration_seconds_count\{[^}]*route="\/api\/boxes\/:id\/members"/);
  assert.doesNotMatch(metrics, new RegExp(`route="/api/boxes/${boxId}/`));
});
