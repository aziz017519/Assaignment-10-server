const { z } = require("zod");
const { ObjectId } = require("mongodb");

const objectId = z.string().refine((v) => ObjectId.isValid(v), { message: "Invalid id" });

const createSessionSchema = z.object({
  bookingId: objectId,
});

const verifySessionSchema = z.object({
  sessionId: z.string().trim().min(1, "sessionId is required").max(200),
});

const historyQuerySchema = z.object({
  status: z.enum(["Pending", "Succeeded", "Failed", "Refunded"]).optional(),
  bookingId: objectId.optional(),
  customerId: objectId.optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
});

const idParamSchema = z.object({ id: objectId });

module.exports = { createSessionSchema, verifySessionSchema, historyQuerySchema, idParamSchema };
