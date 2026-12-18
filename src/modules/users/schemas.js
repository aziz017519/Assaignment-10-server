const { z } = require("zod");
const { ObjectId } = require("mongodb");

const objectId = z.string().refine((v) => ObjectId.isValid(v), { message: "Invalid id" });

/**
 * Profile update — role and status are NEVER accepted here (and are stripped
 * if a client tries to send them), so users cannot escalate their own access.
 */
const businessInfoSchema = z.object({
  businessName: z.string().trim().max(120).optional().default(""),
  description: z.string().trim().max(1000).optional().default(""),
  contactNumber: z.string().trim().max(40).optional().default(""),
  address: z.string().trim().max(300).optional().default(""),
  businessImage: z.string().trim().max(500).optional().default(""),
});

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(80).optional(),
    image: z.string().trim().max(500).optional(),
    phone: z.string().trim().max(40).optional(),
    businessInfo: businessInfoSchema.optional(),
  })
  .strip() // drops role/status/email/_id if sent by a malicious client
  .refine((obj) => Object.keys(obj).length > 0, { message: "Provide at least one field to update" });

const addManagerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.string().trim().email("A valid email is required"),
  phone: z.string().trim().max(40).optional().default(""),
  // If the user already exists, password is ignored (they keep their login)
  password: z.string().min(8, "Password must be at least 8 characters").max(100).optional(),
  businessInfo: businessInfoSchema.optional(),
});

const changeRoleSchema = z.object({
  role: z.enum(["customer", "manager", "admin"], { message: "role must be customer, manager or admin" }),
});

const statusSchema = z.object({
  status: z.enum(["active", "inactive"], { message: "status must be active or inactive" }),
});

const listQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  role: z.enum(["customer", "manager", "admin"]).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

const idParamSchema = z.object({ id: objectId });

module.exports = {
  updateProfileSchema,
  addManagerSchema,
  changeRoleSchema,
  statusSchema,
  listQuerySchema,
  idParamSchema,
  businessInfoSchema,
};
