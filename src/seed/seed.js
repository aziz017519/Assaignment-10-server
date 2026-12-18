/**
 * Seed script — `npm run seed`
 * Creates:
 *   1. the first admin (from SEED_ADMIN_* env vars, defaults provided)
 *   2. default categories (Wedding, Corporate, Birthday, Outdoor, Family Gathering)
 *   3. sample published packages for demo
 *
 * Idempotent: safe to run multiple times.
 */
const crypto = require("crypto");
const { getDb, collection, COLLECTIONS } = require("../config/db");
const { ensureIndexes } = require("../utils/ensureIndexes");

const CATEGORIES = [
  { name: "Wedding", description: "Elegant wedding catering with full-service staff.", icon: "rings" },
  { name: "Corporate", description: "Professional catering for meetings, conferences and office events.", icon: "briefcase" },
  { name: "Birthday", description: "Fun and delicious packages for birthday celebrations.", icon: "cake" },
  { name: "Outdoor", description: "BBQ, picnics and open-air event catering.", icon: "tree" },
  { name: "Family Gathering", description: "Hearty menus for family get-togethers and reunions.", icon: "home" },
];

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString("base64");
  const hash = crypto.scryptSync(password, s, 64).toString("base64");
  return `${s}$${hash}`;
}

async function seedAdmin(users) {
  const email = process.env.SEED_ADMIN_EMAIL || "admin@caterpro.com";
  const password = process.env.SEED_ADMIN_PASSWORD || "Admin@12345";
  const name = process.env.SEED_ADMIN_NAME || "CaterPro Admin";

  const existing = await users.findOne({ email });
  if (existing) {
    if (existing.role !== "admin" || existing.status !== "active") {
      await users.updateOne({ _id: existing._id }, { $set: { role: "admin", status: "active" } });
      console.log(`• Existing user ${email} promoted to admin.`);
    } else {
      console.log(`• Admin already exists: ${email}`);
    }
    return existing;
  }

  const now = new Date();
  const doc = {
    name,
    email,
    phone: "+10000000000",
    role: "admin",
    status: "active",
    businessInfo: null,
    image: "",
    emailVerified: true,
    passwordHash: hashPassword(password),
    createdAt: now,
    updatedAt: now,
  };
  const result = await users.insertOne(doc);
  console.log(`• Admin created: ${email} (password: ${password})`);
  return { _id: result.insertedId, ...doc };
}

async function seedCategories(categories) {
  const created = [];
  for (const cat of CATEGORIES) {
    const existing = await categories.findOne({ name: cat.name });
    if (existing) {
      created.push(existing);
      continue;
    }
    const doc = { ...cat, image: "", createdAt: new Date(), updatedAt: new Date() };
    const result = await categories.insertOne(doc);
    created.push({ _id: result.insertedId, ...doc });
    console.log(`• Category created: ${cat.name}`);
  }
  return created;
}

async function seedPackages(packages, categories, admin) {
  const samples = [
    {
      categoryName: "Wedding",
      name: "Royal Wedding Feast",
      description:
        "A premium five-course wedding menu with live cooking stations, elegant table service and a dedicated event captain. Perfect for 100+ guest celebrations.",
      pricePerPerson: 85,
      minGuests: 50,
      featured: true,
      menuItems: [
        { name: "Stuffed Grape Leaves", foodCategory: "Appetizer", description: "Rice, herbs and lemon dressing" },
        { name: "Garden Caesar Salad", foodCategory: "Salad", description: "Crisp romaine, parmesan, croutons" },
        { name: "Herb Roasted Chicken", foodCategory: "Main Course", description: "Free-range chicken with seasonal vegetables" },
        { name: "Grilled Sea Bass", foodCategory: "Main Course", description: "Lemon butter sauce, roasted potatoes" },
        { name: "Wedding Cake Slice", foodCategory: "Dessert", description: "Vanilla sponge with cream cheese frosting" },
        { name: "Fresh Lemonade", foodCategory: "Beverage", description: "House-made, mint infused" },
      ],
    },
    {
      categoryName: "Corporate",
      name: "Corporate Lunch Box",
      description:
        "Individually packaged gourmet lunch boxes delivered to your office. Includes a main, side, dessert and beverage — ideal for meetings and conferences.",
      pricePerPerson: 25,
      minGuests: 10,
      featured: true,
      menuItems: [
        { name: "Mini Sandwich Platter", foodCategory: "Appetizer", description: "Assorted fillings, gluten-free options" },
        { name: "Caesar Salad Cup", foodCategory: "Salad", description: "Individual portion with dressing" },
        { name: "Grilled Chicken Panini", foodCategory: "Main Course", description: "Sourdough, pesto, mozzarella" },
        { name: "Chocolate Brownie", foodCategory: "Dessert", description: "Fudgy, nut-free" },
        { name: "Bottled Still Water", foodCategory: "Beverage", description: "500ml" },
      ],
    },
    {
      categoryName: "Birthday",
      name: "Kids Birthday Bash",
      description:
        "A colourful party package with kid-favourite dishes, themed table setup and a dessert bar that will light up any birthday celebration.",
      pricePerPerson: 35,
      minGuests: 15,
      featured: true,
      menuItems: [
        { name: "Cheese Pizza Bites", foodCategory: "Appetizer", description: "Mini deep-dish pizzas" },
        { name: "Fruit Rainbow Skewers", foodCategory: "Salad", description: "Seasonal fresh fruit" },
        { name: "Chicken Tenders & Fries", foodCategory: "Main Course", description: "Crispy, with dipping sauces" },
        { name: "Ice Cream Sundae Bar", foodCategory: "Dessert", description: "Toppings incl. sprinkles & sauce" },
        { name: "Fruit Punch", foodCategory: "Beverage", description: "Non-carbonated, kid friendly" },
      ],
    },
    {
      categoryName: "Outdoor",
      name: "Backyard BBQ Deluxe",
      description:
        "Smokehouse-style BBQ for outdoor events: grilled meats, hearty sides and a chef on-site tending the grill all day.",
      pricePerPerson: 45,
      minGuests: 20,
      featured: false,
      menuItems: [
        { name: "BBQ Chicken Skewers", foodCategory: "Appetizer", description: "Smoked then grilled" },
        { name: "Classic Coleslaw", foodCategory: "Salad", description: "Creamy, house dressing" },
        { name: "Slow Smoked Brisket", foodCategory: "Main Course", description: "12-hour smoke, sliced to order" },
        { name: "Grilled Corn on the Cob", foodCategory: "Side Dish", description: "Chili-lime butter" },
        { name: "S'mores Brownie", foodCategory: "Dessert", description: "Graham cracker crust" },
        { name: "Iced Tea", foodCategory: "Beverage", description: "Sweet or unsweetened" },
      ],
    },
    {
      categoryName: "Family Gathering",
      name: "Family Reunion Table",
      description:
        "Generous family-style platters meant for sharing — comfort food that brings everyone to the table.",
      pricePerPerson: 30,
      minGuests: 8,
      featured: false,
      menuItems: [
        { name: "Bruschetta Board", foodCategory: "Appetizer", description: "Tomato basil & olive tapenade" },
        { name: "House Green Salad", foodCategory: "Salad", description: "Mixed leaves, vinaigrette" },
        { name: "Braised Beef Stew", foodCategory: "Main Course", description: "Slow cooked with root vegetables" },
        { name: "Baked Mac & Cheese", foodCategory: "Side Dish", description: "Three-cheese, crispy top" },
        { name: "Apple Crumble", foodCategory: "Dessert", description: "With vanilla custard" },
        { name: "Coffee & Tea Station", foodCategory: "Beverage", description: "Unlimited refills" },
      ],
    },
  ];

  let count = 0;
  for (const sample of samples) {
    const existing = await packages.findOne({ name: sample.name });
    if (existing) continue;

    const category = categories.find((c) => c.name === sample.categoryName);
    if (!category) continue;

    const doc = {
      name: sample.name,
      description: sample.description,
      categoryId: String(category._id),
      categoryName: category.name,
      image: "",
      images: [],
      pricePerPerson: sample.pricePerPerson,
      minGuests: sample.minGuests,
      menuItems: sample.menuItems.map((m, i) => ({ id: `item_seed_${i}`, image: "", ...m })),
      additionalInfo: "Includes setup, service staff and cleanup. Travel fee may apply beyond 30 miles.",
      status: "published",
      visibility: "published",
      featured: sample.featured,
      deleted: false,
      archived: false,
      managerId: String(admin._id),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await packages.insertOne(doc);
    count++;
    console.log(`• Package created: ${sample.name}`);
  }
  return count;
}

async function main() {
  console.log("Seeding CaterPro database...");
  await getDb();
  await ensureIndexes();

  const users = await collection(COLLECTIONS.USER);
  const categories = await collection(COLLECTIONS.CATEGORY);
  const packages = await collection(COLLECTIONS.PACKAGE);

  const admin = await seedAdmin(users);
  const cats = await seedCategories(categories);
  const pkgCount = await seedPackages(packages, cats, admin);

  console.log(`Done. Categories: ${cats.length}, packages created: ${pkgCount}.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
