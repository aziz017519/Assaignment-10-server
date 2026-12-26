const { z } = require("zod");
const { ObjectId } = require("mongodb");

const objectId = z.string().refine((v) => ObjectId.isValid(v), { message: "Invalid id" });

const createBookingSchema = z
  .object({
    packageId: objectId,
    eventType: z.string().trim().min(2, "Event type is required").max(80),
    eventDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), { message: "eventDate must be a valid date" }),
    location: z.string().trim().min(3, "Location is required").max(300),
    guestCount: z.coerce.number().int().min(1, "Guest count must be at least 1").max(100000),
    specialInstructions: z.string().trim().max(2000).optional().default(""),
    // NOTE: price/totalAmount sent by the client is intentionally ignored.
  })
  .superRefine((data, ctx) => {
    const date = new Date(data.eventDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (date <= today) {
      ctx.addIssue({ code: "custom", path: ["eventDate"], message: "Event date must be a future date" });
    }
  });

const statusSchema = z.object({
  status: z.enum(
    ["Confirmed", "Rejected", "Cancelled", "Preparation", "In Progress", "Completed"],
    { message: "Invalid status value" }
  ),
});

const reportSchema = z.object({
  reason: z.string().trim().min(3, "Reason is required").max(500),
});

const listQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(["Pending", "Confirmed", "Rejected", "Cancelled", "Preparation", "In Progress", "Completed"]).optional(),
  paymentStatus: z.enum(["Unpaid", "Paid", "Refunded"]).optional(),
  managerId: objectId.optional(),
  eventDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), { message: "eventDate must be a valid date" }).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
});

const idParamSchema = z.object({ id: objectId });

module.exports = { createBookingSchema, statusSchema, reportSchema, listQuerySchema, idParamSchema, objectId };
