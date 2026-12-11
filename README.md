# Midnight Order RP Operations Desk

This repository replaces the Icy Rose Exchange website. The original site is preserved on the backup Git branch created during migration.

**Live website:** https://gnachonbot.github.io/icy-rose-exchange/

Production calculators for RP Meth (five ingredients), Weed (Water and Fertilizer), Molly (three ingredients); Weed/Molly withdrawals for selling or use; Discord payment confirmations; D1 report history; no account/login. The Midnight Order logo is used throughout.

The frontend is in `site/` and the Cloudflare Worker code is `worker/midnight-order-worker.mjs`. A Worker deployment and running `worker/schema.sql` in the existing Cloudflare D1 database are required before new Discord reporting works. The previous webhook secret and `DB` binding can be reused. **Never publish the Discord webhook URL in GitHub.**

See `SETUP_GUIDE.md` for the two required Cloudflare updates.
