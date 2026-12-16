// Small wrapper around fetch for the /api routes. Errors carry the server's message.
export async function api(path, { method = "GET", body } = {}) {
  const sendsBody = method === "POST" || method === "PATCH";
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      headers: sendsBody ? { "Content-Type": "application/json" } : undefined,
      body: sendsBody ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "The server could not complete that request. Try again.");
    err.status = res.status;
    throw err;
  }
  return data;
}
