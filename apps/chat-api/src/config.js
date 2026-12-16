import os from "node:os";

export const INSTANCE = os.hostname(); // container id, so you can see which replica you hit

const appUrl = (process.env.APP_URL || "http://localhost:8080").replace(/\/+$/, "");

export const config = {
  port: Number(process.env.PORT || 3000),
  databaseUrl: process.env.DATABASE_URL || "postgres://chat:chat@localhost:5432/chat",
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",

  // Public address of the site. Used for invite links and to block requests from other sites.
  appUrl,
  allowedOrigin: new URL(appUrl).origin,

  // Google sign-in: the OAuth Client ID from Google Cloud
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",

  // Set to true when the site is served over HTTPS
  cookieSecure: process.env.COOKIE_SECURE === "true",

  // Local testing only: lets automated tests sign in without Google.
  // Never active in the Docker image, because it sets NODE_ENV=production.
  devLogin: process.env.DEV_LOGIN === "true" && process.env.NODE_ENV !== "production",
};

// JSON logs to stdout (easy to ship to Loki later)
export const log = (level, msg, extra = {}) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), level, instance: INSTANCE, msg, ...extra }));
