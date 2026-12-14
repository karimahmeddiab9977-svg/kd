# KD optional AI proxy

KD works fully without this. The proxy is only for sentences KD's built-in offline parser can't understand. It forwards them to Anthropic's Claude and returns structured actions. Your phone then validates those actions and runs them **locally**.

The proxy exists so that **no API key ever lives in the KD web app**. The key stays on this server only.

## What it receives

For each request, KD sends:

- the sentence you said
- today's date, the time and your timezone
- the last 6 conversation lines (numbers in KD's own replies are replaced with `#`)
- the *names* of your exercises, habits, goals, recurring payments and open tasks

KD never sends audio, stored transactions, balances, budgets or body measurements. The proxy stores nothing and logs only unexpected errors.

## Run it

```bash
cd server
npm install
ant auth login          # sign in once; or instead: export ANTHROPIC_API_KEY=sk-ant-...
export KD_PROXY_TOKEN=$(openssl rand -hex 24)     # shared secret; paste it into KD too
export ALLOWED_ORIGIN=https://<you>.github.io     # where KD is served from
npm start                                         # → KD proxy listening on :8787
```

Your phone must reach the proxy over **HTTPS**, because an HTTPS page can't call plain HTTP. Some ways to get there:

- run it on a small VPS behind Caddy or nginx with a certificate
- deploy it to a Node host such as Render or Fly.io, with the env vars above set as secrets
- run it on your PC and expose it with Cloudflare Tunnel or Tailscale Funnel

Then in KD, go to **Settings → Cloud AI (optional)**:

1. Read the consent text and enable cloud AI.
2. Set the endpoint, e.g. `https://kd-proxy.example.com`, and the token.
3. Tap **Test connection**. This sends one test sentence and shows the parsed action. Nothing gets recorded.

The mode setting has two options:

- **Only when unsure** (recommended): KD uses the proxy only when the offline parser doesn't understand you.
- **Always**: every sentence goes through Claude.

## Details

- Model: `claude-opus-5-5` (override with `KD_MODEL`), low effort, JSON-schema structured output.
- **Server-side refusal fallbacks are enabled** (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`). If the model's safety classifier declines a request, the API retries it on a fallback model automatically. Remove those two lines in `index.mjs` if you don't want that.
- Limits: 30 requests/minute, 32 KB bodies, 1000-character sentences. Errors come back as JSON `{error}` and KD shows them.
- Endpoints: `POST /interpret` (needs `Authorization: Bearer $KD_PROXY_TOKEN`) and `GET /health`.
