# Midnight Order RP — Ingredient, Stock & Joint Bank update

**Existing website:** https://gnachonbot.github.io/midnight-order/

This update reuses the **same Cloudflare Worker**, **same D1 database**, **same Discord webhook secret**, and **same GitHub Pages repository**. No login is introduced.

## Important — GitHub Pages alone is not enough

The website can be published from GitHub, but the new forms only post after you update the Cloudflare Worker and add two D1 tables. The website will say **CLOUDFLARE UPDATE NEEDED** until then. This prevents a new receipt from accidentally going to the old API.

### Step 1. Run the additional D1 SQL (safe for old records)

1. Open Cloudflare Dashboard → **Workers & Pages** → **D1 SQL Database** → the same database connected to `icy-rose-receipts` as binding `DB`.
2. Click **Console**.
3. Open [`worker/schema.sql`](https://github.com/GnachonBot/midnight-order/blob/main/worker/schema.sql) from GitHub.
4. Copy and run the full SQL script. It uses `CREATE TABLE IF NOT EXISTS` and does **not delete** your old `reports` or any earlier tables. It adds `mo_events` and `mo_stock_moves`.
5. Run it once. Running again is safe.

### Step 2. Deploy your updated Worker

1. Open Cloudflare Dashboard → **Workers & Pages** → your existing **`icy-rose-receipts`** Worker → **Edit code**.
2. Back up the current Worker code, then replace **all** of it with the latest [`worker/midnight-order-worker.mjs`](https://github.com/GnachonBot/midnight-order/blob/main/worker/midnight-order-worker.mjs).
3. Click **Deploy**. The Worker URL is unchanged.
4. Keep these existing settings: secret `DISCORD_WEBHOOK_URL`, D1 binding named `DB`, and variable `ALLOWED_ORIGIN` = `https://gnachonbot.github.io` (no `/midnight-order/` path). The Discord webhook URL must **not** go in the public website files.
5. Refresh https://gnachonbot.github.io/midnight-order/ with **Ctrl + Shift + R**. The status should say **LIVE LEDGER CONNECTED**.

### Step 3. Enter opening figures once

1. On **Joint Bank**, enter the current in-game shared bank amount as a single deposit with reason `Opening balance`. The website starts its **new bank ledger** at $0; it deliberately does not guess an amount from historic records.
2. On **Stock Inventory**, use **Stock correction / opening stock** to enter ingredients and products already held that predate these purchase receipts.
3. After that, let receipt and batch reports update balances automatically.

### How to use it

- **Buy ingredients**: Each item and actual price, quantity, buyer name. Choose *Needs reimbursement* if the person personally paid; choose *Bank already paid* only when group funds were actually used. Items enter stock immediately. Discord receives a receipt. The ledger debits only after marked paid.
- **Meth**: 3 Preservative at $40, 3 Bulk Gelatin at $36, 5 Caffeine Pills at $20, 1 Baggie at $30, 1 Vacuum Seal at $30 = **$388 materials** for 12 bags. Reporting the batch consumes stock, adds 12 bags and creates **$100 wages owed**.
- **Weed**: 5 Water at $10 and 5 Plant Nutrition at $25 = **$175 materials**. Enter the output amount manually until confirmed.
- **Coke**: Powdered Milk + Brick. Their actual prices and output amount remain **TBD**; enter actual values or explicitly enter `0` if free/collected.
- **Molly**: 1 Meth Bag + 1 Pill Bottle at $8 + 1 Coke = 10 pills. Reporting a batch consumes the components, adds 10 pills and creates **$100 work owed** for the combined Molly/Coke work. The cost of Coke is TBD.
- **Buy Molly $100**: Record each pill bought for **$100**. If the pills were already counted in a production report, leave the default **Already counted** selected, to avoid adding stock twice. If truly new stock arrives, choose **New stock brought in**.
- **Stock out / Sell**: Deduct recorded product stock. A *pending* sale is listed as owed to the family; *paid* updates the recorded joint bank.
- **Pay / Confirm**: Enter a reference from a purchase, wages, Molly buy-in or sale. Confirm paid or not paid. The difference is recorded **only once**, so double-confirming does not double charge the bank. Each confirmation posts to Discord.
- **Joint bank**: Shows settled balance, income, spending, owed payouts and expected income. Reports are recorded in Cloudflare D1 and refreshed about every 30 seconds while the page is open.
- **Full report log**: Shows all new events and earlier Midnight Order reports. Earlier reports remain in reported product stock but **do not retrospectively change the new bank balance**.

### Editing prices and recipes

Update `site/config.js` in GitHub for the *website defaults*. For changes to fixed output and group payout rules, also update the Worker constants (`MO2_FIXED_YIELD`, `MO2_WAGES`, `MO2_MOLLY_BUY_CENTS`) so server-side validation and bank amounts stay aligned. The UI currently leaves Weed output, Coke output, Powdered Milk cost, Brick cost and Coke component price **unconfirmed**.

### Safety and accuracy

This is a **GTA RP bookkeeping system**. It does not connect to an in-game bank or perform money transfers; it keeps self-reported records only. Without passwords, anyone with the URL can enter a name, adjust recorded money, and confirm a payment. Check all receipts in Discord and limit access to your group. Browser Origin restrictions alone do not authenticate a player. An unsuccessful Discord send can still leave the record saved in D1; check the website's history before attempting a retry.
