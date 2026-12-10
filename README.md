# Rarity bench

A practice log for daily rare-answer prompt games. Paste in a day's prompts, try
answers with no clock, and get an estimated rarity tier for each one. A study panel
writes short notes on obscure answers and shows a reference photo for each.

## What's here

- `index.html` — the whole app: a WebGL night sky (Three.js, GLSL, GSAP), the prompt
  deck, history, and study notes. Your sets are saved in the browser you use.
- `api/ask.js` — a small server function that sends one prompt to Claude and returns
  the text. The API key stays on the server.

## Deploy on Vercel

1. Import this repository at vercel.com/new. No build settings are needed.
2. In the project's Settings → Environment Variables, add:
   - `APP_PASSCODE` — the passcode visitors must enter before anything loads.
   - `ANTHROPIC_API_KEY` — a key from the Claude Console, for estimates and study notes.
3. Redeploy.

## Access

`middleware.js` locks the whole site, pages and `/api` alike. A visitor sees only a
passcode screen until they enter `APP_PASSCODE`; the browser is then remembered for 30
days. If `APP_PASSCODE` is not set, the site stays locked. To sign everyone out, change
the passcode and redeploy.

## Syncing across devices

Sets are saved in the browser and, when a database is connected, mirrored to it so
they follow you across devices. Each person types a name once per device; each name
keeps its own history. To turn syncing on:

1. In Vercel, open the project → Storage → Create Database → Upstash for Redis
   (free plan), and connect it to this project.
2. Redeploy. Vercel adds the connection variables (`KV_REST_API_URL`,
   `KV_REST_API_TOKEN`) automatically.

Without a database the site still works and saves in each browser only. Photos you add
yourself always stay in the browser they were added in. If the same day is edited on
two devices at once, the last save wins.

## Costs and safeguards

Hosting on Vercel's free plan costs nothing. Each estimate or study request is a paid
Claude API call billed to your key. Beyond the passcode:

- The server writes every instruction itself. The page only sends a game prompt, an
  answer and logged results, so the endpoint can't be used as a general Claude proxy.
- Requests must come from the site's own pages, and are rate-limited per visitor and
  per day. Passcode attempts are rate-limited too. These counters are best effort on
  serverless hosting.
- Each reply is capped in length.

A monthly spend limit on the key's workspace in the Claude Console is still the only
hard ceiling.

## Photos

Study cards show the lead image of the best-matching Wikipedia article, limited to
freely licensed images, with a link to the source page for attribution and licence.
You can also add your own photo to any card.

## Tier points

| Tier | Points |
|---|---|
| Plankton | 10 |
| Too clever | 15 |
| Schooler | 30 |
| Rare | 60 |
| Deep cut | 85 |
| One in a krillion | 100 |

Tiers are estimates from a language model, not the real game's scoring.
