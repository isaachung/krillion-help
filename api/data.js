// Shared storage so a person's sets follow them across devices.
//
// Each profile is one Redis hash: field = date (YYYY-MM-DD), value = that day's JSON.
// Talks to Upstash Redis over its REST API, using the variables Vercel adds when the
// Upstash integration is connected to the project. The site-wide passcode gate in
// middleware.js sits in front of this endpoint.

export const config = { maxDuration: 15 };

const MAX_DAY_BYTES = 200_000;

function store() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

async function redis(db, command) {
  const r = await fetch(db.url, {
    method: "POST",
    headers: { authorization: `Bearer ${db.token}`, "content-type": "application/json" },
    body: JSON.stringify(command),
  });
  if (!r.ok) throw new Error("store " + r.status);
  return (await r.json()).result;
}

function profileKey(value) {
  if (typeof value !== "string") return null;
  const name = value.trim().toLowerCase().replace(/\s+/g, " ");
  return /^[a-z0-9][a-z0-9 _-]{0,23}$/.test(name) ? "rb:profile:" + name : null;
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return req.method === "GET"; // same-origin GETs may omit it
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

export default async function handler(req, res) {
  res.setHeader("cache-control", "no-store");
  const db = store();
  if (!db) return res.status(503).json({ error: "not_configured" });
  if (!sameOrigin(req)) return res.status(403).json({ error: "forbidden" });

  try {
    if (req.method === "GET") {
      const key = profileKey(req.query && req.query.profile);
      if (!key) return res.status(400).json({ error: "bad_profile" });
      const flat = (await redis(db, ["HGETALL", key])) || [];
      const days = {};
      for (let i = 0; i + 1 < flat.length; i += 2) {
        try { days[flat[i]] = JSON.parse(flat[i + 1]); } catch { /* skip a damaged entry */ }
      }
      return res.status(200).json({ days });
    }

    if (req.method === "PUT") {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const key = profileKey(body.profile);
      if (!key) return res.status(400).json({ error: "bad_profile" });
      const date = body.date;
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: "bad_date" });
      const day = body.day;
      if (!day || typeof day !== "object" || !Array.isArray(day.prompts) || day.prompts.length > 30) {
        return res.status(400).json({ error: "bad_day" });
      }
      const json = JSON.stringify(Object.assign({}, day, { date }));
      if (json.length > MAX_DAY_BYTES) return res.status(413).json({ error: "too_large" });
      await redis(db, ["HSET", key, date, json]);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: "GET or PUT only" });
  } catch {
    return res.status(502).json({ error: "store_unavailable" });
  }
}
