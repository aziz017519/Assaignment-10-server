const { z } = require("zod");
const { ObjectId } = require("mongodb");

const objectId = z.string().refine((v) => ObjectId.isValid(v), { message: "Invalid id" });

const FOOD_CATEGORIES = [
  "Appetizer",
  "Main Course",
  "Dessert",
  "Beverage",
  "Salad",
  "Soup",
  "Snack",
  "Side Dish",
];

const menuItemSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  name: z.string().trim().min(1, "Menu item name is required").max(120),
  image: z.string().trim().max(500).optional().default(""),
  description: z.string().trim().max(500).optional().default(""),
  foodCategory: z.enum(FOOD_CATEGORIES, { message: `foodCategory must be one of: ${FOOD_CATEGORIES.join(", ")}` }),
});

const createPackageSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
  description: z.string().trim().min(10, "Description must be at least 10 characters").max(2000),
  categoryId: objectId,
  categoryName: z.string().trim().min(1).max(80).optional(),
  image: z.string().trim().max(500).optional().default(""),
  images: z.array(z.string().trim().max(500)).max(10).optional().default([]),
  pricePerPerson: z.coerce.number().positive("Price per person must be greater than 0").max(1000000),
  minGuests: z.coerce.number().int().positive("Minimum guests must be at least 1").max(100000),
  menuItems: z.array(menuItemSchema).min(1, "Add at least one menu item").max(100),
  additionalInfo: z.string().trim().max(2000).optional().default(""),
  status: z.enum(["published", "hidden"]).optional().default("published"),
});

// `featured` is admin/manager-controlled (home page "Featured" section)
const updatePackageSchema = createPackageSchema
  .partial()
  .extend({ featured: z.boolean().optional() })
  .refine(
    (obj) => Object.keys(obj).length > 0,
    { message: "Provide at least one field to update" }
  );

const idParamSchema = z.object({ id: objectId });

const listQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(), // categoryId or categoryName
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(["price_asc", "price_desc", "newest", "oldest"]).optional().default("newest"),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
});

module.exports = {
  FOOD_CATEGORIES,
  menuItemSchema,
  createPackageSchema,
  updatePackageSchema,
  idParamSchema,
  listQuerySchema,
  objectId,
};
