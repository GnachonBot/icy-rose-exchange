/* Midnight Order roleplay configuration. Safe to publish; NEVER add Discord secrets here.
 * Change quantities/prices here for new forms. Cash, stock and reports live in Cloudflare D1.
 * Unknown prices default to $0. Weed and Coke output quantities are entered at reporting time. No real banking API is used.
 */
window.MIDNIGHT_CONFIG = {
  workerUrl: "https://icy-rose-receipts.gamingnacho1-0d4.workers.dev",
  currency: "$",
  mollyBuyPrice: 100, // When a member BUYS Molly, $100 per pill is credited to the group when paid
  recipes: {
    meth: {
      title:"Meth", description:"5 ingredients • 12 bags per batch", yield:12, wage:100,
      ingredients:[
        {sku:"ing:preservative",name:"Preservative",qty:3,cost:40},
        {sku:"ing:bulk_gelatin",name:"Bulk Gelatin",qty:3,cost:36},
        {sku:"ing:caffeine_pills",name:"Caffeine Pills",qty:5,cost:20},
        {sku:"ing:baggie",name:"Baggie",qty:1,cost:30},
        {sku:"ing:vacuum_seal",name:"Vacuum Seal",qty:1,cost:30}
      ]
    },
    weed: {
      title:"Weed", description:"Water + plant nutrition • yield and sell price still to be confirmed", yield:null,wage:0,
      ingredients:[
        {sku:"ing:water",name:"Water",qty:5,cost:10},
        {sku:"ing:plant_nutrition",name:"Plant Nutrition",qty:5,cost:25}
      ]
    },
    coke: {
      // Ingredient definitions here keep Powdered Milk and Brick on the Stock Inventory list.
      // A Coke Run report does not consume these items automatically.
      title:"Coke Run", description:"Record Coke collected • $500 per run • Powdered Milk tracked separately in stock",yield:null,wage:500,
      ingredients:[
        {sku:"ing:powdered_milk",name:"Powdered Milk",qty:1,cost:15},
        {sku:"ing:brick",name:"Brick (picked up)",qty:1,cost:0}
      ]
    },
    molly: {
      title:"Molly", description:"Meth Bag + Pill Bottle + Coke • 10 pills per batch", yield:10,wage:100,
      ingredients:[
        {sku:"product:meth",name:"Meth Bag",qty:1,cost:0}, // Unknown transfer value defaults to $0
        {sku:"ing:pill_bottle",name:"Pill Bottle",qty:1,cost:8},
        {sku:"product:coke",name:"Coke",qty:1,cost:0}
      ]
    }
  }
};
