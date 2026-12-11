# Finish switching Icy Rose to Midnight Order

**Your website stays at:** https://gnachonbot.github.io/icy-rose-exchange/

The GitHub Pages frontend has been replaced. Its configuration already points at your **existing** Cloudflare Worker: `https://icy-rose-receipts.gamingnacho1-0d4.workers.dev`. The existing Cloudflare `DISCORD_WEBHOOK_URL` secret, `ALLOWED_ORIGIN` variable and D1 `DB` binding can all be reused.

## Cloudflare step 1 — add the Midnight Order database table

1. Open Cloudflare → D1 → select your **existing Icy Rose database**, the one bound as `DB` to your Worker.
2. Open its **Console**. Paste the complete contents of [`worker/schema.sql`](worker/schema.sql), then run it once. This adds a new `reports` table and indexes. Existing Icy Rose tables and records are not deleted.

## Cloudflare step 2 — replace the Worker code

1. Open Cloudflare → Workers & Pages → your existing `icy-rose-receipts` Worker → **Edit code**.
2. Save a copy of the old Worker code if you want one, then replace the entire script with [`worker/midnight-order-worker.mjs`](worker/midnight-order-worker.mjs).
3. Click **Deploy**. Do not change your existing `DISCORD_WEBHOOK_URL` secret, `ALLOWED_ORIGIN` (should be `https://gnachonbot.github.io`), or `DB` binding.
4. Open `https://icy-rose-receipts.gamingnacho1-0d4.workers.dev/api/health`. It should show `"database":true` and `"discord":true`.
5. Refresh https://gnachonbot.github.io/icy-rose-exchange/ and enter your RP name to test a new report. Check the Discord channel.

**Important:** The old Icy Rose API routes (`/receipt`, old login and inventory) will stop working once the Worker is replaced. Midnight Order uses `/api/production`, `/api/withdrawal`, `/api/payment`, `/api/state`. No accounts or passwords are needed.

## Features

- Meth production report: five editable RP ingredient slots and costs.
- Weed production: Water and Fertilizer.
- Molly production: three editable RP ingredient slots and costs.
- Weed and Molly stock taken out: for selling or personal use, with quantity and payment status.
- Payment confirmations: Paid/Not paid referencing a sale's report ID, posted to Discord.
- Shared D1 report history and calculated reported stock. All staff type their RP name and submit without a password.

## Change ingredient names/costs later

Edit `site/config.js` in GitHub. All shared starter ingredients and costs are there. This won't touch the webhook secret.

## Privacy / abuse note

This is deliberately public and has no login. Anyone with the URL can type a name, submit reports and mark payments. Reported payment statuses are not verified payments, and the records are only for RP. For spam protection, consider Cloudflare rate limiting or Access restrictions later.

If Discord is disconnected, check that the **Cloudflare Worker was actually deployed** and that the schema was added; uploading GitHub files alone does not deploy Cloudflare.
