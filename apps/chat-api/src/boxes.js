import express from "express";
import { config } from "./config.js";
import { transaction } from "./db.js";
import { newInviteCode, rateLimit, toId, cleanText } from "./security.js";
import { fail, handle } from "./auth.js";
import { messageById } from "./messages.js";

const CHANNEL_PATTERN = /^[a-z0-9][a-z0-9-]{0,29}$/;
const MAX_CHANNELS = 50;
const MAX_OWNED_BOXES = 20;
const INVITE_EXPIRY = { never: null, "1d": 1, "7d": 7 };
const INVITE_USES = [null, 1, 10, 50];

const isAdmin = (m) => m && (m.role === "owner" || m.role === "admin");
const roleRank = { owner: 0, admin: 1, member: 2 };

export function createBoxRoutes({ pool, store, io, requireUser }) {
  const r = express.Router();
  r.use(requireUser);

  // ---------- helpers ----------
  async function membership(boxId, userId, db = pool) {
    const { rows } = await db.query("SELECT role, muted FROM box_members WHERE box_id = $1 AND user_id = $2", [boxId, userId]);
    return rows[0] || null;
  }

  async function channelRooms(boxId) {
    const { rows } = await pool.query("SELECT id FROM channels WHERE box_id = $1", [boxId]);
    return rows.map((c) => `ch:${c.id}`);
  }

  // Tell everyone in a box to refresh it
  const boxUpdated = (boxId) => io.to(`box:${boxId}`).emit("box_updated", { boxId });

  // Remove a person's open connections from a box and its channels, on every replica
  async function disconnectFromBox(userId, boxId) {
    io.in(`user:${userId}`).socketsLeave([`box:${boxId}`, ...(await channelRooms(boxId))]);
  }

  function inviteJson(inv) {
    return {
      code: inv.code,
      url: `${config.appUrl}/invite/${inv.code}`,
      expiresAt: inv.expires_at,
      maxUses: inv.max_uses,
      uses: inv.uses,
    };
  }

  const ACTIVE_INVITE = `revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now()) AND (max_uses IS NULL OR uses < max_uses)`;

  // ---------- boxes ----------
  r.get("/boxes", handle(async (req, res) => {
    const uid = req.user.id;
    const boxes = (await pool.query(
      `SELECT b.id, b.name, b.description, bm.role, bm.muted
         FROM box_members bm JOIN boxes b ON b.id = bm.box_id
        WHERE bm.user_id = $1
        ORDER BY bm.joined_at, b.id`,
      [uid]
    )).rows;
    const channels = (await pool.query(
      `SELECT c.id, c.box_id, c.name,
              (SELECT count(*)::int FROM (
                 SELECT 1 FROM messages m
                  WHERE m.channel_id = c.id AND m.id > COALESCE(cr.last_read_id, 0)
                    AND m.user_id IS DISTINCT FROM $1
                  LIMIT 100) unread_rows) AS unread
         FROM channels c
         JOIN box_members bm ON bm.box_id = c.box_id AND bm.user_id = $1
         LEFT JOIN channel_reads cr ON cr.user_id = $1 AND cr.channel_id = c.id
        ORDER BY c.box_id, c.created_at, c.id`,
      [uid]
    )).rows;

    res.json({
      boxes: boxes.map((b) => ({
        id: Number(b.id),
        name: b.name,
        description: b.description,
        role: b.role,
        muted: b.muted,
        channels: channels
          .filter((c) => Number(c.box_id) === Number(b.id))
          .map((c) => ({ id: Number(c.id), name: c.name, unread: c.unread })),
      })),
    });
  }));

  r.post("/boxes", handle(async (req, res) => {
    const uid = req.user.id;
    const name = cleanText(req.body?.name, 40);
    const description = cleanText(req.body?.description, 200);
    if (!name || name.length < 2) return fail(res, 400, "Give the box a name of 2 to 40 characters.");
    if (description === null) return fail(res, 400, "Keep the description to 200 characters.");
    if (!(await rateLimit(store, `create-box:${uid}`, 20, 86400))) {
      return fail(res, 429, "You have created many boxes today. Try again tomorrow.");
    }
    const { rows: owned } = await pool.query("SELECT count(*)::int AS n FROM boxes WHERE owner_id = $1", [uid]);
    if (owned[0].n >= MAX_OWNED_BOXES) return fail(res, 400, `You can own up to ${MAX_OWNED_BOXES} boxes. Delete one to make another.`);

    const result = await transaction(async (db) => {
      const box = (await db.query(
        "INSERT INTO boxes (name, description, owner_id) VALUES ($1, $2, $3) RETURNING id",
        [name, description, uid]
      )).rows[0];
      await db.query("INSERT INTO box_members (box_id, user_id, role) VALUES ($1, $2, 'owner')", [box.id, uid]);
      const channel = (await db.query("INSERT INTO channels (box_id, name) VALUES ($1, 'general') RETURNING id", [box.id])).rows[0];
      return { boxId: Number(box.id), channelId: Number(channel.id) };
    });

    io.in(`user:${uid}`).socketsJoin(`box:${result.boxId}`);
    io.to(`user:${uid}`).emit("boxes_changed");
    res.json(result);
  }));

  r.patch("/boxes/:id", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const me = boxId && (await membership(boxId, req.user.id));
    if (!me) return fail(res, 404, "Box not found.");
    if (!isAdmin(me)) return fail(res, 403, "Only the owner and admins can change box details.");

    const name = cleanText(req.body?.name, 40);
    const description = cleanText(req.body?.description, 200);
    if (!name || name.length < 2) return fail(res, 400, "Give the box a name of 2 to 40 characters.");
    if (description === null) return fail(res, 400, "Keep the description to 200 characters.");
    await pool.query("UPDATE boxes SET name = $1, description = $2 WHERE id = $3", [name, description, boxId]);
    boxUpdated(boxId);
    res.json({ ok: true });
  }));

  r.delete("/boxes/:id", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const me = boxId && (await membership(boxId, req.user.id));
    if (!me) return fail(res, 404, "Box not found.");
    if (me.role !== "owner") return fail(res, 403, "Only the owner can delete the box.");

    const rooms = await channelRooms(boxId);
    const { rows } = await pool.query("SELECT name FROM boxes WHERE id = $1", [boxId]);
    await pool.query("DELETE FROM boxes WHERE id = $1", [boxId]);
    io.to(`box:${boxId}`).emit("box_removed", { boxId, name: rows[0]?.name, reason: "deleted" });
    io.in(`box:${boxId}`).socketsLeave([`box:${boxId}`, ...rooms]);
    res.json({ ok: true });
  }));

  r.post("/boxes/:id/leave", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const uid = req.user.id;
    const me = boxId && (await membership(boxId, uid));
    if (!me) return fail(res, 404, "Box not found.");
    if (me.role === "owner") {
      return fail(res, 400, "The owner can't leave. Make someone else the owner first, or delete the box.");
    }
    await pool.query("DELETE FROM box_members WHERE box_id = $1 AND user_id = $2", [boxId, uid]);
    await pool.query("DELETE FROM channel_reads WHERE user_id = $1 AND channel_id IN (SELECT id FROM channels WHERE box_id = $2)", [uid, boxId]);
    await disconnectFromBox(uid, boxId);
    io.to(`user:${uid}`).emit("boxes_changed");
    boxUpdated(boxId);
    res.json({ ok: true });
  }));

  // Personal setting: mute hides unread counts for this box
  r.patch("/boxes/:id/me", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const uid = req.user.id;
    const me = boxId && (await membership(boxId, uid));
    if (!me) return fail(res, 404, "Box not found.");
    if (typeof req.body?.muted !== "boolean") return fail(res, 400, "Send muted as true or false.");
    await pool.query("UPDATE box_members SET muted = $1 WHERE box_id = $2 AND user_id = $3", [req.body.muted, boxId, uid]);
    io.to(`user:${uid}`).emit("boxes_changed");
    res.json({ ok: true, muted: req.body.muted });
  }));

  // ---------- channels ----------
  r.post("/boxes/:id/channels", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const me = boxId && (await membership(boxId, req.user.id));
    if (!me) return fail(res, 404, "Box not found.");
    if (!isAdmin(me)) return fail(res, 403, "Only the owner and admins can add channels.");

    const name = String(req.body?.name ?? "").trim().toLowerCase().replace(/\s+/g, "-");
    if (!CHANNEL_PATTERN.test(name)) {
      return fail(res, 400, "Channel names use 1 to 30 lowercase letters, numbers or dashes, starting with a letter or number.");
    }
    const { rows: count } = await pool.query("SELECT count(*)::int AS n FROM channels WHERE box_id = $1", [boxId]);
    if (count[0].n >= MAX_CHANNELS) return fail(res, 400, `A box can have up to ${MAX_CHANNELS} channels.`);
    try {
      const { rows } = await pool.query("INSERT INTO channels (box_id, name) VALUES ($1, $2) RETURNING id", [boxId, name]);
      boxUpdated(boxId);
      res.json({ channelId: Number(rows[0].id) });
    } catch (err) {
      if (err.code === "23505") return fail(res, 409, "A channel with that name already exists in this box.");
      throw err;
    }
  }));

  async function channelWithBox(channelId) {
    const { rows } = await pool.query("SELECT id, box_id FROM channels WHERE id = $1", [channelId]);
    return rows[0] || null;
  }

  r.patch("/channels/:id", handle(async (req, res) => {
    const channelId = toId(req.params.id);
    const channel = channelId && (await channelWithBox(channelId));
    const me = channel && (await membership(channel.box_id, req.user.id));
    if (!me) return fail(res, 404, "Channel not found.");
    if (!isAdmin(me)) return fail(res, 403, "Only the owner and admins can rename channels.");

    const name = String(req.body?.name ?? "").trim().toLowerCase().replace(/\s+/g, "-");
    if (!CHANNEL_PATTERN.test(name)) {
      return fail(res, 400, "Channel names use 1 to 30 lowercase letters, numbers or dashes, starting with a letter or number.");
    }
    try {
      await pool.query("UPDATE channels SET name = $1 WHERE id = $2", [name, channelId]);
    } catch (err) {
      if (err.code === "23505") return fail(res, 409, "A channel with that name already exists in this box.");
      throw err;
    }
    boxUpdated(channel.box_id);
    res.json({ ok: true });
  }));

  r.delete("/channels/:id", handle(async (req, res) => {
    const channelId = toId(req.params.id);
    const channel = channelId && (await channelWithBox(channelId));
    const me = channel && (await membership(channel.box_id, req.user.id));
    if (!me) return fail(res, 404, "Channel not found.");
    if (!isAdmin(me)) return fail(res, 403, "Only the owner and admins can delete channels.");

    const { rows: count } = await pool.query("SELECT count(*)::int AS n FROM channels WHERE box_id = $1", [channel.box_id]);
    if (count[0].n <= 1) return fail(res, 400, "A box needs at least one channel.");
    await pool.query("DELETE FROM channels WHERE id = $1", [channelId]);
    io.to(`ch:${channelId}`).emit("channel_removed", { channelId, boxId: Number(channel.box_id) });
    io.in(`ch:${channelId}`).socketsLeave(`ch:${channelId}`);
    boxUpdated(channel.box_id);
    res.json({ ok: true });
  }));

  // ---------- members ----------
  r.get("/boxes/:id/members", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const me = boxId && (await membership(boxId, req.user.id));
    if (!me) return fail(res, 404, "Box not found.");

    const { rows } = await pool.query(
      `SELECT u.id, u.display_name AS "displayName", bm.role
         FROM box_members bm JOIN users u ON u.id = bm.user_id
        WHERE bm.box_id = $1`,
      [boxId]
    );
    const online = rows.length ? await store.hmGet("online", rows.map((m) => String(m.id))) : [];
    const members = rows
      .map((m, i) => ({ id: Number(m.id), displayName: m.displayName, role: m.role, online: Number(online[i] || 0) > 0 }))
      .sort((a, b) => roleRank[a.role] - roleRank[b.role] || a.displayName.localeCompare(b.displayName));
    res.json({ members, myRole: me.role });
  }));

  r.patch("/boxes/:id/members/:userId", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const targetId = toId(req.params.userId);
    const uid = req.user.id;
    const me = boxId && (await membership(boxId, uid));
    if (!me) return fail(res, 404, "Box not found.");
    if (me.role !== "owner") return fail(res, 403, "Only the owner can change roles.");
    if (!targetId || targetId === uid) return fail(res, 400, "Choose another member.");
    const target = await membership(boxId, targetId);
    if (!target) return fail(res, 404, "That person is not in this box.");

    const role = req.body?.role;
    if (role === "admin" || role === "member") {
      await pool.query("UPDATE box_members SET role = $1 WHERE box_id = $2 AND user_id = $3", [role, boxId, targetId]);
    } else if (role === "owner") {
      // Hand over ownership: the current owner becomes an admin
      await transaction(async (db) => {
        await db.query("UPDATE box_members SET role = 'admin' WHERE box_id = $1 AND user_id = $2", [boxId, uid]);
        await db.query("UPDATE box_members SET role = 'owner' WHERE box_id = $1 AND user_id = $2", [boxId, targetId]);
        await db.query("UPDATE boxes SET owner_id = $1 WHERE id = $2", [targetId, boxId]);
      });
    } else {
      return fail(res, 400, "Role must be owner, admin or member.");
    }
    boxUpdated(boxId);
    res.json({ ok: true });
  }));

  r.delete("/boxes/:id/members/:userId", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const targetId = toId(req.params.userId);
    const uid = req.user.id;
    const me = boxId && (await membership(boxId, uid));
    if (!me) return fail(res, 404, "Box not found.");
    if (!isAdmin(me)) return fail(res, 403, "Only the owner and admins can remove members.");
    if (!targetId || targetId === uid) return fail(res, 400, "To remove yourself, leave the box instead.");
    const target = await membership(boxId, targetId);
    if (!target) return fail(res, 404, "That person is not in this box.");
    if (target.role === "owner") return fail(res, 403, "The owner can't be removed.");
    if (target.role === "admin" && me.role !== "owner") return fail(res, 403, "Only the owner can remove an admin.");

    const { rows } = await pool.query("SELECT name FROM boxes WHERE id = $1", [boxId]);
    await pool.query("DELETE FROM box_members WHERE box_id = $1 AND user_id = $2", [boxId, targetId]);
    await pool.query("DELETE FROM channel_reads WHERE user_id = $1 AND channel_id IN (SELECT id FROM channels WHERE box_id = $2)", [targetId, boxId]);
    await disconnectFromBox(targetId, boxId);
    io.to(`user:${targetId}`).emit("box_removed", { boxId, name: rows[0]?.name, reason: "removed" });
    boxUpdated(boxId);
    res.json({ ok: true });
  }));

  // ---------- invites ----------
  r.get("/boxes/:id/invite", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const uid = req.user.id;
    const me = boxId && (await membership(boxId, uid));
    if (!me) return fail(res, 404, "Box not found.");

    let { rows } = await pool.query(
      `SELECT * FROM invites WHERE box_id = $1 AND ${ACTIVE_INVITE} ORDER BY created_at DESC LIMIT 1`,
      [boxId]
    );
    // Admins get a link made for them if none is active. Members only see an existing one,
    // so they can't undo limits an admin has set.
    if (!rows[0] && isAdmin(me)) {
      ({ rows } = await pool.query(
        "INSERT INTO invites (code, box_id, created_by) VALUES ($1, $2, $3) RETURNING *",
        [newInviteCode(), boxId, uid]
      ));
    }
    res.json({ invite: rows[0] ? inviteJson(rows[0]) : null, canManage: isAdmin(me) });
  }));

  // Make a new link. Every older link for this box stops working.
  r.post("/boxes/:id/invite", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const uid = req.user.id;
    const me = boxId && (await membership(boxId, uid));
    if (!me) return fail(res, 404, "Box not found.");
    if (!isAdmin(me)) return fail(res, 403, "Only the owner and admins can make invite links.");

    const expiry = req.body?.expiresIn ?? "never";
    const maxUses = req.body?.maxUses ?? null;
    if (!(expiry in INVITE_EXPIRY)) return fail(res, 400, "Choose an expiry of never, 1 day or 7 days.");
    if (!INVITE_USES.includes(maxUses)) return fail(res, 400, "Choose a use limit of unlimited, 1, 10 or 50.");

    const invite = await transaction(async (db) => {
      await db.query("UPDATE invites SET revoked_at = now() WHERE box_id = $1 AND revoked_at IS NULL", [boxId]);
      const days = INVITE_EXPIRY[expiry];
      return (await db.query(
        `INSERT INTO invites (code, box_id, created_by, expires_at, max_uses)
         VALUES ($1, $2, $3, CASE WHEN $4::int IS NULL THEN NULL ELSE now() + make_interval(days => $4::int) END, $5)
         RETURNING *`,
        [newInviteCode(), boxId, uid, days, maxUses]
      )).rows[0];
    });
    res.json({ invite: inviteJson(invite), canManage: true });
  }));

  async function findInvite(code, db = pool, lock = false) {
    if (!/^[A-Za-z0-9_-]{6,32}$/.test(String(code))) return null;
    const { rows } = await db.query(
      `SELECT i.*, b.name, b.description FROM invites i JOIN boxes b ON b.id = i.box_id
        WHERE i.code = $1
          AND i.revoked_at IS NULL
          AND (i.expires_at IS NULL OR i.expires_at > now())
          AND (i.max_uses IS NULL OR i.uses < i.max_uses)
        ${lock ? "FOR UPDATE OF i" : ""}`,
      [code]
    );
    return rows[0] || null;
  }

  r.get("/invites/:code", handle(async (req, res) => {
    if (!(await rateLimit(store, `invite-view:${req.user.id}`, 60, 3600))) {
      return fail(res, 429, "Too many invite links opened. Try again in an hour.");
    }
    const inv = await findInvite(req.params.code);
    if (!inv) return fail(res, 404, "This invite link is not valid. It may have expired, been used up, or been replaced by a new link.");
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM box_members WHERE box_id = $1", [inv.box_id]);
    const already = await membership(inv.box_id, req.user.id);
    res.json({
      box: { id: Number(inv.box_id), name: inv.name, description: inv.description, memberCount: rows[0].n },
      alreadyMember: Boolean(already),
    });
  }));

  r.post("/invites/:code/accept", handle(async (req, res) => {
    const uid = req.user.id;
    if (!(await rateLimit(store, `invite-accept:${uid}`, 30, 3600))) {
      return fail(res, 429, "Too many boxes joined. Try again in an hour.");
    }
    const result = await transaction(async (db) => {
      const inv = await findInvite(req.params.code, db, true);
      if (!inv) return null;
      const boxId = Number(inv.box_id);
      if (await membership(boxId, uid, db)) return { boxId, joined: false };

      await db.query("INSERT INTO box_members (box_id, user_id, role) VALUES ($1, $2, 'member')", [boxId, uid]);
      await db.query("UPDATE invites SET uses = uses + 1 WHERE code = $1", [inv.code]);
      // Start new members at the latest message, so old history does not show as unread
      await db.query(
        `INSERT INTO channel_reads (user_id, channel_id, last_read_id)
         SELECT $1, c.id, COALESCE((SELECT max(id) FROM messages m WHERE m.channel_id = c.id), 0)
           FROM channels c WHERE c.box_id = $2
         ON CONFLICT (user_id, channel_id) DO UPDATE SET last_read_id = EXCLUDED.last_read_id`,
        [uid, boxId]
      );
      return { boxId, joined: true };
    });
    if (!result) return fail(res, 404, "This invite link is not valid. It may have expired, been used up, or been replaced by a new link.");

    if (result.joined) {
      io.in(`user:${uid}`).socketsJoin(`box:${result.boxId}`);
      io.to(`user:${uid}`).emit("boxes_changed");
      boxUpdated(result.boxId);
    }
    res.json(result);
  }));

  // ---------- private chats ----------
  r.get("/users", handle(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    if (!q || q.length > 30) return res.json({ users: [] });
    if (!(await rateLimit(store, `user-search:${req.user.id}`, 120, 60))) {
      return fail(res, 429, "Too many searches. Wait a minute and try again.");
    }
    const pattern = q.replace(/[\\%_]/g, (c) => `\\${c}`) + "%";
    const { rows } = await pool.query(
      `SELECT id, display_name AS "displayName" FROM users
        WHERE display_name ILIKE $1 AND id <> $2
        ORDER BY lower(display_name) LIMIT 10`,
      [pattern, req.user.id]
    );
    res.json({ users: rows.map((u) => ({ id: Number(u.id), displayName: u.displayName })) });
  }));

  r.get("/dms", handle(async (req, res) => {
    const uid = req.user.id;
    const { rows } = await pool.query(
      `SELECT d.id, u.id AS "userId", u.display_name AS "displayName", d.last_message_at AS "lastMessageAt",
              (SELECT count(*)::int FROM (
                 SELECT 1 FROM messages m
                  WHERE m.dm_id = d.id AND m.id > COALESCE(dr.last_read_id, 0)
                    AND m.user_id IS DISTINCT FROM $1
                  LIMIT 100) unread_rows) AS unread
         FROM dm_threads d
         JOIN users u ON u.id = CASE WHEN d.user_low = $1 THEN d.user_high ELSE d.user_low END
         LEFT JOIN dm_reads dr ON dr.user_id = $1 AND dr.dm_id = d.id
        WHERE d.user_low = $1 OR d.user_high = $1
        ORDER BY d.last_message_at DESC NULLS LAST, d.created_at DESC`,
      [uid]
    );
    res.json({
      dms: rows.map((d) => ({
        id: Number(d.id),
        user: { id: Number(d.userId), displayName: d.displayName },
        lastMessageAt: d.lastMessageAt,
        unread: d.unread,
      })),
    });
  }));

  r.post("/dms", handle(async (req, res) => {
    const uid = req.user.id;
    const otherId = toId(req.body?.userId);
    if (!otherId || otherId === uid) return fail(res, 400, "Choose someone else to message.");
    const { rows: other } = await pool.query(
      `SELECT id, display_name AS "displayName" FROM users WHERE id = $1 AND display_name IS NOT NULL`,
      [otherId]
    );
    if (!other[0]) return fail(res, 404, "That person was not found.");

    const dmId = await findOrCreateDm(pool, uid, otherId);
    res.json({ dm: { id: dmId, user: { id: otherId, displayName: other[0].displayName } } });
  }));

  // ---------- invites sent through a private chat ----------
  async function findOrCreateDm(db, a, b) {
    const [low, high] = a < b ? [a, b] : [b, a];
    const { rows } = await db.query(
      `INSERT INTO dm_threads (user_low, user_high) VALUES ($1, $2)
       ON CONFLICT (user_low, user_high) DO UPDATE SET user_low = EXCLUDED.user_low
       RETURNING id`,
      [low, high]
    );
    return Number(rows[0].id);
  }

  // Deliver a new or changed message in a private chat to both people, live
  function pushDmMessage(dmId, userIds, message, senderId) {
    io.to(`dm:${dmId}`).emit("message", { type: "dm", id: dmId, message });
    io.to(userIds.map((u) => `user:${u}`)).emit("dm_activity", { dmId, messageId: message.id, userId: senderId });
  }

  r.post("/boxes/:id/direct-invites", handle(async (req, res) => {
    const boxId = toId(req.params.id);
    const uid = req.user.id;
    const targetId = toId(req.body?.userId);
    const me = boxId && (await membership(boxId, uid));
    if (!me) return fail(res, 404, "Box not found.");
    if (!isAdmin(me)) return fail(res, 403, "Only the owner and admins can invite people to this box.");
    if (!targetId || targetId === uid) return fail(res, 400, "Choose someone else to invite.");
    if (!(await rateLimit(store, `direct-invite:${uid}`, 50, 3600))) {
      return fail(res, 429, "You have sent many invites. Try again in an hour.");
    }

    const { rows: target } = await pool.query(
      `SELECT id, display_name AS "displayName" FROM users WHERE id = $1 AND display_name IS NOT NULL`,
      [targetId]
    );
    if (!target[0]) return fail(res, 404, "That person was not found.");
    if (await membership(boxId, targetId)) return fail(res, 409, `${target[0].displayName} is already in this box.`);

    let created;
    try {
      created = await transaction(async (db) => {
        const box = (await db.query("SELECT name FROM boxes WHERE id = $1", [boxId])).rows[0];
        const dmId = await findOrCreateDm(db, uid, targetId);
        const invite = (await db.query(
          `INSERT INTO box_invites (box_id, from_user, to_user, dm_id) VALUES ($1, $2, $3, $4) RETURNING id`,
          [boxId, uid, targetId, dmId]
        )).rows[0];
        const msg = (await db.query(
          `INSERT INTO messages (dm_id, user_id, username, body, kind, invite_id)
           VALUES ($1, $2, $3, $4, 'invite', $5) RETURNING id`,
          [dmId, uid, req.user.displayName, `Invited ${target[0].displayName} to join ${box.name}`, invite.id]
        )).rows[0];
        await db.query("UPDATE dm_threads SET last_message_at = now() WHERE id = $1", [dmId]);
        // The sender has seen their own invite
        await db.query(
          `INSERT INTO dm_reads (user_id, dm_id, last_read_id) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, dm_id) DO UPDATE SET last_read_id = GREATEST(dm_reads.last_read_id, EXCLUDED.last_read_id)`,
          [uid, dmId, msg.id]
        );
        return { dmId, messageId: Number(msg.id) };
      });
    } catch (err) {
      if (err.code === "23505") {
        return fail(res, 409, `${target[0].displayName} already has an invite to this box waiting for a reply.`);
      }
      throw err;
    }

    const message = await messageById(pool, created.messageId);
    pushDmMessage(created.dmId, [uid, targetId], message, uid);
    res.json({ dmId: created.dmId });
  }));

  async function respondToInvite(req, res, accept) {
    const inviteId = toId(req.params.id);
    const uid = req.user.id;
    if (!inviteId) return fail(res, 404, "Invite not found.");

    const outcome = await transaction(async (db) => {
      const inv = (await db.query("SELECT * FROM box_invites WHERE id = $1 FOR UPDATE", [inviteId])).rows[0];
      if (!inv || Number(inv.to_user) !== uid) return { error: [404, "Invite not found."] };
      if (inv.status !== "pending") {
        return { error: [409, `This invite was already ${inv.status}.`] };
      }
      const boxId = Number(inv.box_id);

      if (!accept) {
        await db.query("UPDATE box_invites SET status = 'declined', responded_at = now() WHERE id = $1", [inviteId]);
        return { inv, status: "declined", boxId };
      }

      // The person who sent it must still be allowed to invite
      const sender = await membership(boxId, Number(inv.from_user), db);
      if (!isAdmin(sender)) {
        await db.query("UPDATE box_invites SET status = 'cancelled', responded_at = now() WHERE id = $1", [inviteId]);
        return { inv, status: "cancelled", boxId, error: [409, "This invite is no longer valid: the person who sent it can no longer invite people to this box."] };
      }

      if (!(await membership(boxId, uid, db))) {
        await db.query("INSERT INTO box_members (box_id, user_id, role) VALUES ($1, $2, 'member')", [boxId, uid]);
        await db.query(
          `INSERT INTO channel_reads (user_id, channel_id, last_read_id)
           SELECT $1, c.id, COALESCE((SELECT max(id) FROM messages m WHERE m.channel_id = c.id), 0)
             FROM channels c WHERE c.box_id = $2
           ON CONFLICT (user_id, channel_id) DO UPDATE SET last_read_id = EXCLUDED.last_read_id`,
          [uid, boxId]
        );
      }
      await db.query("UPDATE box_invites SET status = 'accepted', responded_at = now() WHERE id = $1", [inviteId]);
      return { inv, status: "accepted", boxId, joined: true };
    });

    if (outcome.inv) {
      // Update the invite card for both people, wherever they are looking
      const users = [Number(outcome.inv.from_user), Number(outcome.inv.to_user)];
      const update = { inviteId, dmId: Number(outcome.inv.dm_id), status: outcome.status };
      io.to(users.map((u) => `user:${u}`)).emit("invite_updated", update);
    }
    if (outcome.joined) {
      io.in(`user:${uid}`).socketsJoin(`box:${outcome.boxId}`);
      io.to(`user:${uid}`).emit("boxes_changed");
      boxUpdated(outcome.boxId);
    }
    if (outcome.error) return fail(res, ...outcome.error);
    res.json({ status: outcome.status, boxId: outcome.boxId });
  }

  r.post("/direct-invites/:id/accept", handle((req, res) => respondToInvite(req, res, true)));
  r.post("/direct-invites/:id/decline", handle((req, res) => respondToInvite(req, res, false)));

  return r;
}
