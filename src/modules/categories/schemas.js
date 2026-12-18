const { z } = require("zod");
const { ObjectId } = require("mongodb");

const objectId = z
  .string()
  .refine((v) => ObjectId.isValid(v), { message: "Invalid id" });

const name = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters")
  .max(80, "Name must be at most 80 characters");

const createCategorySchema = z.object({
  name,
  description: z.string().trim().max(500).optional().default(""),
  image: z.string().trim().max(500).optional().default(""),
  icon: z.string().trim().max(500).optional().default(""),
});

const updateCategorySchema = createCategorySchema.partial().refine(
  (obj) => Object.keys(obj).length > 0,
  { message: "Provide at least one field to update" }
);

const idParamSchema = z.object({ id: objectId });

module.exports = { createCategorySchema, updateCategorySchema, idParamSchema, objectId };
