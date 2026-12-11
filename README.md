# Midnight Order — RP Operations Ledger

Mobile-friendly GTA roleplay reporting dashboard using GitHub Pages + Cloudflare Worker + D1 SQLite + Discord webhook. No login. Everyone enters their RP name.

## Sections

Meth, Weed, Coke and Molly production; ingredient purchasing receipts; Molly buy-ins at $100/pill; stock withdrawals; inventory adjustments; payment confirmations; live joint bank ledger; report history.

## Setup

Read [SETUP_GUIDE.md](SETUP_GUIDE.md). The **public** `site/config.js` contains only the Worker URL, recipes and prices, never the Discord webhook secret. The Cloudflare secret remains `DISCORD_WEBHOOK_URL`. D1 binding remains `DB`, `ALLOWED_ORIGIN=https://gnachonbot.github.io`.

Existing database records are retained. The V2 SQL adds `mo_events` and `mo_stock_moves`. The new bank starts from a manually recorded opening balance and counts new *settled* transactions only.

## Local tests

- `node --test tests/ledger.test.mjs` (Node 22+)
- `python tests/browser_smoke.py` (Playwright + Chromium)

All amounts and transfers are **fictional in-game records**; no real or in-game banking API is connected.
