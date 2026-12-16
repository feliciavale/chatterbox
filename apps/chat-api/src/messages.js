// How messages are read from the database and sent to browsers, shared by chat and invites

export const MESSAGE_SELECT = `
  SELECT m.id, m.user_id AS "userId", m.username, m.body, m.created_at AS "createdAt", m.kind,
         bi.id AS "inviteId", bi.box_id AS "inviteBoxId", b.name AS "inviteBoxName",
         bi.status AS "inviteStatus", bi.to_user AS "inviteToUser"
    FROM messages m
    LEFT JOIN box_invites bi ON bi.id = m.invite_id
    LEFT JOIN boxes b ON b.id = bi.box_id`;

export function shapeMessage(row) {
  const message = {
    id: Number(row.id),
    userId: row.userId === null || row.userId === undefined ? null : Number(row.userId),
    username: row.username,
    body: row.body,
    createdAt: row.createdAt,
    kind: row.kind || "text",
  };
  if (message.kind === "invite") {
    // null when the box was deleted
    message.invite = row.inviteId
      ? {
          id: Number(row.inviteId),
          boxId: Number(row.inviteBoxId),
          boxName: row.inviteBoxName,
          status: row.inviteStatus,
          toUserId: Number(row.inviteToUser),
        }
      : null;
  }
  return message;
}

export async function messageById(db, id) {
  const { rows } = await db.query(`${MESSAGE_SELECT} WHERE m.id = $1`, [id]);
  return rows[0] ? shapeMessage(rows[0]) : null;
}
