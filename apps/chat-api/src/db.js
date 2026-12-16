import pg from "pg";
import { log } from "./config.js";
import { config } from "./config.js";

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

// Every statement is safe to run again, so this also upgrades an existing database.
const SCHEMA = `
-- People ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id              BIGSERIAL PRIMARY KEY,
  email           VARCHAR(254) NOT NULL,
  email_verified  BOOLEAN      NOT NULL DEFAULT false,
  google_sub      TEXT UNIQUE,
  display_name    VARCHAR(30),
  name_hint       VARCHAR(100),
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_display_name_key ON users (lower(display_name));

-- Sign-in is Google only: remove data from the old password and email-link sign-in
ALTER TABLE users DROP COLUMN IF EXISTS password_hash;
DROP TABLE IF EXISTS magic_links;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  CHAR(64)    PRIMARY KEY,
  user_id     BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

-- Boxes (groups) and their channels ------------------------------------------
CREATE TABLE IF NOT EXISTS boxes (
  id           BIGSERIAL PRIMARY KEY,
  name         VARCHAR(40)  NOT NULL,
  description  VARCHAR(200) NOT NULL DEFAULT '',
  owner_id     BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS box_members (
  box_id     BIGINT      NOT NULL REFERENCES boxes(id) ON DELETE CASCADE,
  user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       VARCHAR(10) NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  muted      BOOLEAN     NOT NULL DEFAULT false,
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (box_id, user_id)
);
CREATE INDEX IF NOT EXISTS box_members_user_idx ON box_members (user_id);

CREATE TABLE IF NOT EXISTS channels (
  id          BIGSERIAL PRIMARY KEY,
  box_id      BIGINT      NOT NULL REFERENCES boxes(id) ON DELETE CASCADE,
  name        VARCHAR(30) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (box_id, name)
);

CREATE TABLE IF NOT EXISTS invites (
  code        VARCHAR(32) PRIMARY KEY,
  box_id      BIGINT      NOT NULL REFERENCES boxes(id) ON DELETE CASCADE,
  created_by  BIGINT      REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ,
  max_uses    INTEGER,
  uses        INTEGER     NOT NULL DEFAULT 0,
  revoked_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS invites_box_idx ON invites (box_id);

-- Private chats between two people --------------------------------------------
CREATE TABLE IF NOT EXISTS dm_threads (
  id               BIGSERIAL PRIMARY KEY,
  user_low         BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high        BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at  TIMESTAMPTZ,
  CHECK (user_low < user_high),
  UNIQUE (user_low, user_high)
);
CREATE INDEX IF NOT EXISTS dm_threads_high_idx ON dm_threads (user_high);

-- Messages: each belongs to a channel or a private chat ----------------------
CREATE TABLE IF NOT EXISTS messages (
  id          BIGSERIAL PRIMARY KEY,
  username    VARCHAR(30)   NOT NULL,
  body        VARCHAR(1000) NOT NULL,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT now()
);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS channel_id BIGINT REFERENCES channels(id) ON DELETE CASCADE;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS dm_id BIGINT REFERENCES dm_threads(id) ON DELETE CASCADE;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS room VARCHAR(30);
ALTER TABLE messages ALTER COLUMN room DROP NOT NULL;   -- old fixed rooms, no longer shown
CREATE INDEX IF NOT EXISTS messages_channel_idx ON messages (channel_id, id DESC) WHERE channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_dm_idx ON messages (dm_id, id DESC) WHERE dm_id IS NOT NULL;

-- Box invites sent through a private chat ----------------------------------
CREATE TABLE IF NOT EXISTS box_invites (
  id            BIGSERIAL PRIMARY KEY,
  box_id        BIGINT      NOT NULL REFERENCES boxes(id) ON DELETE CASCADE,
  from_user     BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user       BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dm_id         BIGINT      NOT NULL REFERENCES dm_threads(id) ON DELETE CASCADE,
  status        VARCHAR(10) NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at  TIMESTAMPTZ
);
-- One open invite per person per box
CREATE UNIQUE INDEX IF NOT EXISTS box_invites_one_pending ON box_invites (box_id, to_user) WHERE status = 'pending';

-- A message is plain text, or an invite card that points at a box invite
ALTER TABLE messages ADD COLUMN IF NOT EXISTS kind VARCHAR(10) NOT NULL DEFAULT 'text';
ALTER TABLE messages ADD COLUMN IF NOT EXISTS invite_id BIGINT REFERENCES box_invites(id) ON DELETE SET NULL;

-- Read positions, for unread counts ------------------------------------------
CREATE TABLE IF NOT EXISTS channel_reads (
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id    BIGINT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  last_read_id  BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, channel_id)
);
CREATE TABLE IF NOT EXISTS dm_reads (
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dm_id         BIGINT NOT NULL REFERENCES dm_threads(id) ON DELETE CASCADE,
  last_read_id  BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, dm_id)
);
`;

const MIGRATION_LOCK = 727001; // any fixed number; stops two replicas migrating at once

export async function migrate() {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK]);
    await client.query(SCHEMA);
    log("info", "database schema is up to date");
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK]).catch(() => {});
    client.release();
  }
}

// Remove expired sessions and finished invites
export async function cleanup() {
  await pool.query("DELETE FROM sessions WHERE expires_at < now()");
  await pool.query(
    "DELETE FROM invites WHERE revoked_at < now() - interval '30 days' OR expires_at < now() - interval '30 days'"
  );
}

// Run a function inside a transaction
export async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
