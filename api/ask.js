// Server side of the estimator: forwards one prompt to Claude and returns the text.
// The API key stays here, in the Vercel environment, and never reaches the browser.
import Anthropic from "@anthropic-ai/sdk";

export const config = { maxDuration: 60 };

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 30;
const hits = new Map(); // best-effort, per warm instance

function limited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > MAX_PER_WINDOW;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  // Both must be set, so a public URL can never spend the key without the passcode.
  const pass = process.env.APP_PASSCODE;
  if (!process.env.ANTHROPIC_API_KEY || !pass) return res.status(503).json({ error: "not_configured" });
  if (req.headers["x-passcode"] !== pass) return res.status(401).json({ error: "passcode" });

  const prompt = req.body && req.body.prompt;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 12000) {
    return res.status(400).json({ error: "bad_prompt" });
  }
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (limited(ip)) return res.status(429).json({ error: "rate_limited" });

  try {
    const client = new Anthropic();
    const message = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: prompt }],
    });
    if (message.stop_reason === "refusal") return res.status(422).json({ error: "refused" });
    const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    return res.status(200).json({ text });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return res.status(429).json({ error: "rate_limited" });
    if (err instanceof Anthropic.AuthenticationError) return res.status(503).json({ error: "not_configured" });
    if (err instanceof Anthropic.APIError) return res.status(502).json({ error: "upstream" });
    return res.status(500).json({ error: "failed" });
  }
}
