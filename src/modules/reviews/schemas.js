const { z } = require("zod");
const { ObjectId } = require("mongodb");

const objectId = z.string().refine((v) => ObjectId.isValid(v), { message: "Invalid id" });

const createReviewSchema = z.object({
  bookingId: objectId,
  rating: z.coerce.number().int().min(1, "Rating must be between 1 and 5").max(5, "Rating must be between 1 and 5"),
  comment: z.string().trim().min(3, "Comment must be at least 3 characters").max(1000),
});

const packageParamSchema = z.object({ id: objectId });
const idParamSchema = z.object({ id: objectId });

const listQuerySchema = z.object({
  packageId: objectId.optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
});

module.exports = { createReviewSchema, packageParamSchema, idParamSchema, listQuerySchema };
