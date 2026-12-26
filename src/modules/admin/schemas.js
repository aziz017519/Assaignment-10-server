const { z } = require("zod");
const { ObjectId } = require("mongodb");

const objectId = z.string().refine((v) => ObjectId.isValid(v), { message: "Invalid id" });

/* ------------------------------- Reused --------------------------------- */
// Manager/customer/role schemas shared with the users module
const {
  listQuerySchema,
  addManagerSchema,
  changeRoleSchema,
  statusSchema,
  idParamSchema,
} = require("../users/schemas");
// Package update body — admin edits share the manager schema
const { updatePackageSchema } = require("../packages/schemas");
// Category write schemas — admin CRUD shares the categories module schemas
const { createCategorySchema, updateCategorySchema } = require("../categories/schemas");

/* ------------------------------- Packages -------------------------------- */

const packageListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(), // categoryId or categoryName
  managerId: objectId.optional(),
  status: z.enum(["published", "hidden"]).optional(),
  visibility: z.enum(["published", "hidden"]).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
});

const visibilitySchema = z.object({
  visibility: z.enum(["published", "hidden"], { message: "visibility must be published or hidden" }),
});

const featuredSchema = z.object({
  isFeatured: z.boolean({ message: "isFeatured must be a boolean" }),
});

/* -------------------------------- Bookings ------------------------------- */

const bookingListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z
    .enum(["Pending", "Confirmed", "Rejected", "Cancelled", "Preparation", "In Progress", "Completed"])
    .optional(),
  paymentStatus: z.enum(["Unpaid", "Paid", "Refunded"]).optional(),
  managerId: objectId.optional(),
  customerId: objectId.optional(),
  eventDate: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), { message: "eventDate must be a valid date" })
    .optional(),
  eventDateFrom: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), { message: "eventDateFrom must be a valid date" })
    .optional(),
  eventDateTo: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), { message: "eventDateTo must be a valid date" })
    .optional(),
  flagged: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
});

const flagSchema = z.object({
  flagged: z
    .boolean()
    .refine((v) => v === true, { message: "flagged must be true — use the resolve endpoint to unflag" }),
  reason: z.string().trim().min(3, "A reason is required").max(500),
});

const resolveSchema = z.object({
  note: z.string().trim().max(500).optional().default(""),
});

const cancelFraudulentSchema = z.object({
  reason: z.string().trim().min(3, "A reason is required").max(500),
});

/* ------------------------------ Transactions ----------------------------- */

const transactionListQuerySchema = z.object({
  // "Paid" is the API-facing alias for the stored "Succeeded" status
  status: z.enum(["Paid", "Pending", "Failed", "Refunded", "Succeeded"]).optional(),
  search: z.string().trim().max(120).optional(),
  customerId: objectId.optional(),
  managerId: objectId.optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
});

const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
});

module.exports = {
  objectId,
  listQuerySchema,
  addManagerSchema,
  changeRoleSchema,
  statusSchema,
  idParamSchema,
  packageListQuerySchema,
  updatePackageSchema,
  createCategorySchema,
  updateCategorySchema,
  visibilitySchema,
  featuredSchema,
  bookingListQuerySchema,
  flagSchema,
  resolveSchema,
  cancelFraudulentSchema,
  transactionListQuerySchema,
  pageQuerySchema,
};
