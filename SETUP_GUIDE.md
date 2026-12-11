# Midnight Order RP — Molly Sales, Coke Pay & D Collection Reminders

**Existing website:** https://gnachonbot.github.io/midnight-order/

## V5 update: Delete test reports

In **Full Report Log**, use the red **Delete** button beside a new or older report. Enter a reason (e.g. **Test order**) and type **DELETE** to confirm.

- Removes the selected report and any of its linked payment confirmations from the active history.
- Automatically recomputes the RP bank and stock totals from the remaining records, so test transactions no longer affect the figures.
- Keeps a zero-value **Deleted report** audit entry showing the RP name, reason, deleted reference, original details and any linked payments. This sends one deletion message to the existing Discord webhook. The earlier Discord messages remain in Discord.
- Payment confirmation entries are deleted together with their original report; deleting an audit entry is blocked.
- Also supports deleting earlier legacy reports and D-collection test records. Removing a D collection updates the saved reminder timer.
- **No SQL migration is needed.** The existing D1 tables remain intact. Deploy the updated `worker/midnight-order-worker.mjs` to Cloudflare and refresh the GitHub Pages site. The site requires Worker API version **5** to enable new report actions.

**Important:** There are still no passwords. Anyone with access to the site can delete a report under a typed RP name. For real group transactions, use caution and review the Discord deletion receipts.

## V4 update: Buy Molly, Coke Run and exact bank balance

The website changes are ready on GitHub. **You must deploy the current `worker/midnight-order-worker.mjs` to your existing Cloudflare Worker** for the new Coke Run and bank adjustment to work. The website checks for Worker version 4 to avoid posting the wrong kind of receipt.

- **Buy Molly:** A member buys Molly from the group. Select **Paid** (credits the joint bank immediately) or **Not Paid** (money owed to the group). Shared Molly stock decreases. The reporting history still identifies these as sales. No price changes: $100 per pill.
- **Coke Run:** Enter the amount of Coke returned. One Coke Run earns **$500 in pending crew pay** and adds the entered Coke to finished stock. There are no ingredient cost fields on the Coke Run form.
- **Powdered Milk:** Stays at **$15** in **Stock Inventory** and **Buy Ingredients** (alongside collected Brick at $0), but is **not automatically consumed** by Coke Run. Adjust ingredient stock separately when necessary.
- **Stock Out / Sell:** Hidden from navigation and unavailable from the page selector. Historical records and backend data stay preserved.
- **Set Exact Bank Balance:** Open **Joint Bank**, choose **Set exact bank balance**, enter the final total and a reason. A confirmation shows the old, new and difference. The Worker records only the adjustment, posts the receipt to Discord, and preserves all old transactions. A stale page is rejected; refresh and retry.
- **Existing D collection reminders:** Unchanged. Keep the current D1 tables, Discord webhook and Cron Trigger. **No additional SQL is needed for V4** if the preceding version was already set up.

**Security:** No login is used. Anyone with access to the website can submit an exact balance adjustment under a typed RP name. Check the Discord change log against your in-game bank.


This update reuses the **same Cloudflare Worker**, **same D1 database**, **same Discord webhook secret**, and **same GitHub Pages repository**. No login is introduced.

## Important — GitHub Pages alone is not enough

The website can be published from GitHub, but the new forms only post after you update the Cloudflare Worker and add three D1 tables (including D collection history). The website will say **CLOUDFLARE UPDATE NEEDED** until then. This prevents a new receipt from accidentally going to the old API.

### Step 1. Run the additional D1 SQL (safe for old records)

1. Open Cloudflare Dashboard → **Workers & Pages** → **D1 SQL Database** → the same database connected to `icy-rose-receipts` as binding `DB`.
2. Click **Console**.
3. Open [`worker/schema.sql`](https://github.com/GnachonBot/midnight-order/blob/main/worker/schema.sql) from GitHub.
4. Copy and run the full SQL script. It uses `CREATE TABLE IF NOT EXISTS` and does **not delete** your old `reports` or any earlier tables. It adds `mo_events`, `mo_stock_moves`, and `mo_d_collections`.
5. Run it once. Running again is safe.

### Step 2. Deploy your updated Worker

1. Open Cloudflare Dashboard → **Workers & Pages** → your existing **`icy-rose-receipts`** Worker → **Edit code**.
2. Back up the current Worker code, then replace **all** of it with the latest [`worker/midnight-order-worker.mjs`](https://github.com/GnachonBot/midnight-order/blob/main/worker/midnight-order-worker.mjs).
3. Click **Deploy**. The Worker URL is unchanged.
4. Keep these existing settings: secret `DISCORD_WEBHOOK_URL`, D1 binding named `DB`, and variable `ALLOWED_ORIGIN` = `https://gnachonbot.github.io` (no `/midnight-order/` path). The Discord webhook URL must **not** go in the public website files.
5. Refresh https://gnachonbot.github.io/midnight-order/ with **Ctrl + Shift + R**. The status should say **LIVE LEDGER CONNECTED**.

### Step 3. Enable the automatic five-hour Discord reminder

1. In Cloudflare Dashboard, open **Workers & Pages → `icy-rose-receipts` → Settings → Triggers → Cron Triggers**.
2. **Add a Cron Trigger** with expression `* * * * *` (every minute, UTC). Save the trigger.
3. Leave the Worker code's `scheduled()` handler in place. Cloudflare checks the D-collection deadline; when the **latest** collection is five hours old, it posts the reminder **once** in the same Discord channel.
4. Cron triggers can take up to **15 minutes** to propagate. The reminder may arrive around the deadline rather than at the exact second. The website **does not have to stay open**.
5. The **Collect D** page immediately posts a separate message when someone clicks **D Collected**, including the RP name, collection time and next due time. Collecting D again resets the five-hour clock.

If the website still says **CLOUDFLARE UPDATE NEEDED**, check that the new `mo_d_collections` table was created in the same D1 database bound as `DB`, and deploy the latest Worker.

### Step 4. Enter opening figures once

1. On **Joint Bank**, enter the current in-game shared bank amount as a single deposit with reason `Opening balance`. The website starts its **new bank ledger** at $0; it deliberately does not guess an amount from historic records.
2. On **Stock Inventory**, use **Stock correction / opening stock** to enter ingredients and products already held that predate these purchase receipts.
3. After that, let receipt and batch reports update balances automatically.

### How to use it

- **Buy ingredients**: Each item and actual price, quantity, buyer name. Choose *Needs reimbursement* if the person personally paid; choose *Bank already paid* only when group funds were actually used. Items enter stock immediately. Discord receives a receipt. The ledger debits only after marked paid.
- **Meth**: 3 Preservative at $40, 3 Bulk Gelatin at $36, 5 Caffeine Pills at $20, 1 Baggie at $30, 1 Vacuum Seal at $30 = **$388 materials** for 12 bags. Reporting the batch consumes stock, adds 12 bags and creates **$100 wages owed**.
- **Weed**: 5 Water at $10 and 5 Plant Nutrition at $25 = **$175 materials**. Enter the output amount manually until confirmed.
- **Coke**: Powdered Milk is **$15**. The collected Brick defaults to **$0**. Coke batch output is entered manually. Each **Coke run report earns a flat $500** in crew pay (owed until paid); multiple batches entered in one Coke run still earn $500 for that report.
- **Molly**: 1 Meth Bag + 1 Pill Bottle at $8 + 1 Coke = 10 pills. Reporting a batch consumes components, adds 10 pills and creates **$100 Molly production pay owed**. The internal Meth Bag and Coke ingredient valuations default to **$0** until actual transfer values are known.
- **Sell Molly $100**: A **member buys from the group**, paying **$100 per pill**. The sale **removes** Molly pills from group stock. A *Paid* sale **adds money to the joint bank** immediately; *Pending* or *Unpaid* are tracked as money owed **to the group** and can be confirmed later. Previously recorded buy-in events remain historically unchanged.
- **Stock out / Sell**: Deduct recorded product stock. A *pending* sale is listed as owed to the family; *paid* updates the recorded joint bank.
- **Pay / Confirm**: Enter a reference from a purchase, wages, Molly member sale or another sale. Confirm paid or not paid. The difference is recorded **only once**, so double-confirming does not double charge the bank. Each confirmation posts to Discord.
- **Joint bank**: Shows settled balance, income, spending, owed payouts and expected income. Reports are recorded in Cloudflare D1 and refreshed about every 30 seconds while the page is open.
- **Collect D**: Press **D Collected** only after collecting in RP. Discord gets an immediate message and, after five hours, one scheduled follow-up. Collection history also appears in the report log. The website currently tracks one shared D-collection clock, not independent clocks for named servers.
- **Full report log**: Shows all new events and earlier Midnight Order reports. Earlier reports remain in reported product stock but **do not retrospectively change the new bank balance**.

### Editing prices and recipes

Update `site/config.js` in GitHub for the *website defaults*. For changes to fixed output and group payout rules, also update the Worker constants (`MO2_FIXED_YIELD`, `MO2_WAGES`, `MO2_MOLLY_BUY_CENTS`) so server-side validation and bank amounts stay aligned. Unknown prices default to **$0**; Powdered Milk is **$15** and the Coke Brick defaults to **$0**. Weed and Coke output quantities remain editable. The rate of **$100 per Molly pill** is a SALE price to a member, not a buy-in cost.

### Safety and accuracy

This is a **GTA RP bookkeeping system**. It does not connect to an in-game bank or perform money transfers; it keeps self-reported records only. Without passwords, anyone with the URL can enter a name, adjust recorded money, and confirm a payment. Check all receipts in Discord and limit access to your group. Browser Origin restrictions alone do not authenticate a player. An unsuccessful Discord send can still leave the record saved in D1; check the website's history before attempting a retry.
