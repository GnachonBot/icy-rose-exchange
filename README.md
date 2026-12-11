# Midnight Order — GTA RP Operations Ledger

A mobile-friendly GTA roleplay operations website powered by GitHub Pages, Cloudflare Worker, D1 SQLite and Discord webhook. No login; each person types their RP name.

## Main sections

- **Meth / Weed / Coke / Molly production:** ingredient valuation, finished stock and crew payments owed. Coke runs are paid $500 per run report; Meth $100 per batch; Molly $100 per 10-pill batch.
- **Ingredient receipts:** member purchases, reimbursement requests, and $0 defaults for unknown costs. Powdered Milk is $15; Brick is currently $0.
- **Molly member sales:** $100 per pill paid **to the group**; selling reduces stock and credits the bank only when payment is confirmed.
- **D collections:** one-tap collected report to Discord, next due time five hours later, and an automatic once-only Discord reminder via a Cloudflare Cron Trigger.
- **Stock / Joint bank / Pay & Confirm / History:** shared D1 records with payment status and receipts.


## Latest V4 changes

The website calls the member purchase page **Buy Molly**, with **Paid / Not Paid** recorded as group income due or received. **Coke Run** logs Coke received and a flat $500 run payment; Powdered Milk remains tracked independently in stock. **Stock Out / Sell** is hidden, not deleted. **Joint Bank → Set exact bank balance** makes a logged adjustment, preserving all previous transactions. No new D1 tables or secrets are needed beyond V3. Deploy the latest `worker/midnight-order-worker.mjs` to Cloudflare so the website can connect (Worker version 4).

## Setup

Read [SETUP_GUIDE.md](SETUP_GUIDE.md) for **all three Cloudflare requirements**: run additive D1 SQL (including `mo_d_collections`), deploy the latest Worker, and add the every-minute Cron Trigger `* * * * *` for the five-hour Discord reminder.

The public `site/config.js` has only Worker URL and editable game costs; it must **never** hold the Discord webhook. Cloudflare keeps `DISCORD_WEBHOOK_URL` secret and the D1 `DB` binding. `ALLOWED_ORIGIN` remains `https://gnachonbot.github.io`.

Old Midnight Order history remains intact. Existing legacy Molly buy-in transactions are not retroactively changed. Only new member sales use the new income direction.

## Tests

Run `node --test tests/ledger.test.mjs` with Node.js 22 or later.

**RP-only accounting.** No in-game bank integration or identity verification; payment status is self-reported.
