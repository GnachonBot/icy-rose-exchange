/* MIDNIGHT ORDER RP — SHARED CONFIGURATION
 * Update the Cloudflare Worker URL after deploying your Worker.
 * Ingredient placeholders and default unit prices can be changed here later.
 * Do not put the Discord webhook URL in this public file.
 */
window.MIDNIGHT_CONFIG = {
  workerUrl: "https://icy-rose-receipts.gamingnacho1-0d4.workers.dev", // Example: "https://midnight-order-reports.YOUR-NAME.workers.dev"
  currency: "$",
  recipes: {
    meth: {
      title: "Meth",
      description: "Five-ingredient production log",
      ingredients: [
        { name: "Ingredient 1", unit: "units", cost: 0 },
        { name: "Ingredient 2", unit: "units", cost: 0 },
        { name: "Ingredient 3", unit: "units", cost: 0 },
        { name: "Ingredient 4", unit: "units", cost: 0 },
        { name: "Ingredient 5", unit: "units", cost: 0 }
      ]
    },
    weed: {
      title: "Weed",
      description: "Water and fertilizer production log",
      ingredients: [
        { name: "Water", unit: "units", cost: 0 },
        { name: "Fertilizer", unit: "units", cost: 0 }
      ]
    },
    molly: {
      title: "Molly",
      description: "Three-ingredient production log",
      ingredients: [
        { name: "Ingredient 1", unit: "units", cost: 0 },
        { name: "Ingredient 2", unit: "units", cost: 0 },
        { name: "Ingredient 3", unit: "units", cost: 0 }
      ]
    }
  }
};
