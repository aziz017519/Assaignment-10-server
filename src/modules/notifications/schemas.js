const { z } = require("zod");
const { ObjectId } = require("mongodb");

const listSchema = z.object({
  unreadOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

const idParamSchema = z.object({
  id: z.string().refine((v) => ObjectId.isValid(v), { message: "Invalid id" }),
});

module.exports = { listSchema, idParamSchema };
