const { z } = require("zod");

const contactSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.string().trim().email("A valid email is required").max(200),
  subject: z.string().trim().max(200).optional().default(""),
  message: z.string().trim().min(5, "Message must be at least 5 characters").max(3000),
});

const newsletterSchema = z.object({
  email: z.string().trim().email("A valid email is required").max(200),
});

module.exports = { contactSchema, newsletterSchema };
