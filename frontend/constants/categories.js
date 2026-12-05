export const FOOD_CATEGORIES = [
  { label: "Cheese", value: "cheese" },
  { label: "Meat", value: "meat" },
  { label: "Fish & Seafood", value: "fish" },
  { label: "Dairy & Eggs", value: "dairy" },
  { label: "Bakery", value: "bakery" },
  { label: "Fruits & Veg", value: "produce" },
  { label: "Plant-Based", value: "plant_based" },
  { label: "Pasta & Rice", value: "pasta_rice" },
  { label: "Baking & Dry", value: "pantry" },
  { label: "Jams & Canned", value: "canned" },
  { label: "Oils & Sauces", value: "oils_sauces" },
  { label: "World Food", value: "world_food" },
  { label: "Ready Meals", value: "ready_meals" },
  { label: "Frozen", value: "frozen" },
  { label: "Snacks", value: "snacks" },
  { label: "Sweets & Biscuits", value: "sweets" },
  { label: "Drinks", value: "drinks" },
  { label: "Coffee, Tea & Juice", value: "coffee_tea" },
  { label: "Sports & Health", value: "sports" },
];

export const RANKING_CATEGORY_OPTIONS = [
  { label: "All Items", value: "all" },
  ...FOOD_CATEGORIES,
];

export const SCAN_CATEGORY_OPTIONS = [
  { label: "✨ Auto-detect Category", value: "auto" },
  ...FOOD_CATEGORIES,
  { label: "General Grocery", value: "general" },
];
