// Site-wide passcode gate. Runs on Vercel before every request, pages and /api alike.
// Nothing is served until the visitor has entered the passcode set in APP_PASSCODE.
// A signed cookie remembers the browser for 30 days.

const COOKIE = "rb_access";
const THIRTY_DAYS = 60 * 60 * 24 * 30;
const NEXT = () => new Response(null, { headers: { "x-middleware-next": "1" } });

// best effort: counters live in one warm instance
const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const recent = (attempts.get(ip) || []).filter((t) => now - t < 10 * 60_000);
  recent.push(now);
  attempts.set(ip, recent);
  if (attempts.size > 5000) attempts.clear();
  return recent.length > 8;
}

async function sign(passcode) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(passcode), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode("rarity-bench-access-v1"));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function readCookie(request) {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) return rest.join("=");
  }
  return "";
}

function lockPage(message, status, showForm = true) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Rarity bench</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;height:100%}
  body{background:radial-gradient(120% 90% at 50% 100%,#3a2014 0%,#0d1124 55%,#070a14 100%);color:#eaf0f7;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;display:grid;place-items:center;padding:24px}
  main{width:100%;max-width:380px;background:rgba(9,13,26,.7);border:1px solid rgba(190,210,240,.18);border-radius:12px;padding:32px 28px;display:flex;flex-direction:column;gap:20px}
  h1{margin:0;font-size:34px;font-weight:800;letter-spacing:-.03em;line-height:1}
  h1 span{color:#9cc9ff}
  p{margin:0;color:#a3b2c6;line-height:1.6}
  form{display:flex;flex-direction:column;gap:12px}
  label{font:11px ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#a3b2c6}
  input,button{font:inherit;border-radius:6px;padding:13px 14px}
  input{background:rgba(255,255,255,.06);border:1px solid rgba(190,210,240,.18);color:#eaf0f7}
  button{cursor:pointer;border:1px solid #eaf0f7;background:#eaf0f7;color:#0a0f1c;font-weight:600}
  :focus-visible{outline:2px solid #9cc9ff;outline-offset:2px}
  .msg{color:#ffa27a}
</style>
</head>
<body>
<main>
  <h1>Rarity <span>bench</span></h1>
  ${message ? `<p class="msg" role="alert">${message}</p>` : `<p>This site is private. Enter the passcode to continue.</p>`}
  ${showForm ? `<form method="post" action="/unlock">
    <label for="passcode">Passcode</label>
    <input id="passcode" name="passcode" type="password" autocomplete="current-password" required autofocus>
    <button type="submit">Unlock</button>
  </form>` : ""}
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}

export default async function middleware(request) {
  const url = new URL(request.url);
  const passcode = process.env.APP_PASSCODE;
  if (!passcode) {
    return lockPage("This site isn't set up yet. Add APP_PASSCODE in the Vercel project settings, then redeploy.", 503, false);
  }

  const expected = await sign(passcode);
  if (same(readCookie(request), expected)) {
    if (url.pathname === "/unlock") return Response.redirect(new URL("/", url), 303);
    return NEXT();
  }

  if (request.method === "POST" && url.pathname === "/unlock") {
    const ip = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    if (tooManyAttempts(ip)) return lockPage("Too many tries. Wait ten minutes and try again.", 429, false);
    let tried = "";
    try { tried = String((await request.formData()).get("passcode") || ""); } catch { /* treated as wrong */ }
    if (tried && same(await sign(tried), expected)) {
      return new Response(null, {
        status: 303,
        headers: {
          location: "/",
          "cache-control": "no-store",
          "set-cookie": `${COOKIE}=${expected}; Path=/; Max-Age=${THIRTY_DAYS}; HttpOnly; Secure; SameSite=Lax`,
        },
      });
    }
    return lockPage("That passcode didn't match. Try again.", 401);
  }

  if (url.pathname.startsWith("/api/")) {
    return new Response(JSON.stringify({ error: "locked" }), { status: 401, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  }
  return lockPage("", 401);
}
