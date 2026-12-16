import express from "express";
import { parseCookie, stringifySetCookie } from "cookie";
import { OAuth2Client } from "google-auth-library";
import { config, log } from "./config.js";
import { newToken, sha256, rateLimit } from "./security.js";
import { transaction } from "./db.js";

const COOKIE_NAME = "cb_session";
const SESSION_DAYS = 30;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_PATTERN = /^[\p{L}\p{N}_.\- ]{2,30}$/u;

function cleanEmail(value) {
  const email = String(value ?? "").trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
}

const publicUser = (u) => ({ id: Number(u.id), email: u.email, displayName: u.displayName, nameHint: u.nameHint });

export const fail = (res, status, error) => res.status(status).json({ error });

// Wrap async route handlers so errors become a clear JSON response
export const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    log("error", "request failed", { method: req.method, path: req.path, err: err.message });
    if (!res.headersSent) fail(res, 500, "The server could not complete that request. Try again.");
  }
};

export function createAuth({ pool, store }) {
  const router = express.Router();
  const google = config.googleClientId ? new OAuth2Client(config.googleClientId) : null;
  const cookieOptions = { httpOnly: true, sameSite: "lax", secure: config.cookieSecure, path: "/" };

  async function startSession(res, userId) {
    const token = newToken();
    await pool.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))`,
      [sha256(token), userId, SESSION_DAYS]
    );
    res.setHeader("Set-Cookie", stringifySetCookie({ name: COOKIE_NAME, value: token, maxAge: SESSION_DAYS * 86400, ...cookieOptions }));
  }

  async function userFromCookieHeader(header) {
    const token = parseCookie(header || "")[COOKIE_NAME];
    if (!token || token.length > 100) return null;
    const { rows } = await pool.query(
      `SELECT u.id, u.email, u.display_name AS "displayName", u.name_hint AS "nameHint"
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [sha256(token)]
    );
    return rows[0] || null;
  }

  // Find the account for a Google identity, linking by email or creating it
  function signInVerified(email, { googleSub, nameHint = null }) {
    return transaction(async (client) => {
      let user = (await client.query("SELECT * FROM users WHERE google_sub = $1 FOR UPDATE", [googleSub])).rows[0];
      if (!user) user = (await client.query("SELECT * FROM users WHERE lower(email) = $1 FOR UPDATE", [email])).rows[0];

      if (!user) {
        user = (await client.query(
          `INSERT INTO users (email, email_verified, google_sub, name_hint) VALUES ($1, true, $2, $3) RETURNING *`,
          [email, googleSub, nameHint]
        )).rows[0];
        return user.id;
      }
      if (!user.email_verified) {
        // Account from the old password sign-up that never proved it owns this email.
        // Google has now proved it, so end every session that was started without that proof.
        await client.query("UPDATE users SET email_verified = true WHERE id = $1", [user.id]);
        await client.query("DELETE FROM sessions WHERE user_id = $1", [user.id]);
      }
      if (!user.google_sub) await client.query("UPDATE users SET google_sub = $1 WHERE id = $2", [googleSub, user.id]);
      if (nameHint && !user.name_hint) await client.query("UPDATE users SET name_hint = $1 WHERE id = $2", [nameHint, user.id]);
      return user.id;
    });
  }

  // Block requests from other sites, and bodies that are not JSON
  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      const origin = req.headers.origin;
      if (origin && origin !== config.allowedOrigin) return fail(res, 403, "Request blocked: it came from another website.");
      if ((req.method === "POST" || req.method === "PATCH") && !req.is("application/json")) {
        return fail(res, 415, "Send the request as JSON.");
      }
    }
    next();
  });

  router.get("/config", (_req, res) => {
    res.json({ googleClientId: config.googleClientId || null });
  });

  router.post("/auth/google", handle(async (req, res) => {
    if (!google) return fail(res, 404, "Google sign-in is not set up on this server.");
    if (!(await rateLimit(store, `google:${req.ip}`, 30, 900))) {
      return fail(res, 429, "Too many sign-in attempts. Try again in 15 minutes.");
    }

    let payload;
    try {
      const ticket = await google.verifyIdToken({ idToken: String(req.body?.credential ?? ""), audience: config.googleClientId });
      payload = ticket.getPayload();
    } catch {
      return fail(res, 401, "Google could not confirm your sign-in. Try again.");
    }
    const email = cleanEmail(payload?.email);
    if (!email || payload.email_verified !== true) {
      return fail(res, 401, "Your Google account has no verified email address.");
    }

    const userId = await signInVerified(email, {
      googleSub: payload.sub,
      nameHint: (payload.name || "").slice(0, 100) || null,
    });
    await startSession(res, userId);
    res.json({ ok: true });
  }));

  // Local automated tests only (see config.devLogin). Not available in Docker.
  if (config.devLogin) {
    log("warn", "DEV_LOGIN is on: anyone can sign in without Google. Never use this outside local tests.");
    router.post("/auth/dev", handle(async (req, res) => {
      const email = cleanEmail(req.body?.email);
      if (!email) return fail(res, 400, "Enter a valid email address.");
      const userId = await signInVerified(email, { googleSub: `dev:${email}`, nameHint: email.split("@")[0] });
      await startSession(res, userId);
      res.json({ ok: true });
    }));
  }

  router.post("/auth/logout", handle(async (req, res) => {
    const token = parseCookie(req.headers.cookie || "")[COOKIE_NAME];
    if (token) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);
    res.setHeader("Set-Cookie", stringifySetCookie({ name: COOKIE_NAME, value: "", maxAge: 0, ...cookieOptions }));
    res.json({ ok: true });
  }));

  // Who is signed in. Answers { user: null } rather than an error when nobody is.
  router.get("/me", handle(async (req, res) => {
    const user = await userFromCookieHeader(req.headers.cookie);
    res.json({ user: user ? publicUser(user) : null });
  }));

  router.post("/me/display-name", handle(async (req, res) => {
    const user = await userFromCookieHeader(req.headers.cookie);
    if (!user) return fail(res, 401, "You are not signed in.");

    const name = String(req.body?.displayName ?? "").trim().replace(/\s+/g, " ");
    if (!NAME_PATTERN.test(name)) {
      return fail(res, 400, "Use 2 to 30 characters: letters, numbers, spaces, dots, dashes or underscores.");
    }
    try {
      await pool.query("UPDATE users SET display_name = $1 WHERE id = $2", [name, user.id]);
    } catch (err) {
      if (err.code === "23505") return fail(res, 409, "That name is already taken. Try another.");
      throw err;
    }
    res.json({ user: publicUser({ ...user, displayName: name }) });
  }));

  // For other routers: require a signed-in user with a display name
  async function requireUser(req, res, next) {
    try {
      const user = await userFromCookieHeader(req.headers.cookie);
      if (!user) return fail(res, 401, "You are not signed in.");
      if (!user.displayName) return fail(res, 403, "Choose a display name first.");
      req.user = { id: Number(user.id), displayName: user.displayName };
      next();
    } catch (err) {
      log("error", "auth check failed", { err: err.message });
      fail(res, 500, "The server could not complete that request. Try again.");
    }
  }

  return { router, userFromCookieHeader, requireUser };
}
