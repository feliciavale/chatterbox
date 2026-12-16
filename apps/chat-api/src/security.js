import crypto from "node:crypto";

// Random tokens for sessions. Only their SHA-256 hash is stored.
export const newToken = () => crypto.randomBytes(32).toString("base64url");
export const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

// Invite codes: 64 random bits, short enough for a link, too many to guess
export const newInviteCode = () => crypto.randomBytes(8).toString("base64url");

// Fixed-window rate limit shared by all replicas through Redis. Returns true when allowed.
export async function rateLimit(store, key, limit, windowSeconds) {
  const redisKey = `rl:${key}`;
  const count = await store.incr(redisKey);
  if (count === 1) await store.expire(redisKey, windowSeconds);
  return count <= limit;
}

// Positive whole-number ids from URLs and events
export function toId(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// Free text: strip control characters, collapse whitespace, enforce a length
export function cleanText(value, max) {
  const text = String(value ?? "")
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length <= max ? text : null;
}
