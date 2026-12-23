const { z } = require("zod");

const historyItemSchema = z.object({
  role: z.enum(["user", "assistant"], { message: "role must be user or assistant" }),
  content: z.string().trim().min(1, "content cannot be empty").max(2000, "history content must be at most 2000 characters"),
});

const chatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "message cannot be empty")
    .max(2000, "message must be at most 2000 characters"),
  history: z
    .array(historyItemSchema)
    .max(20, "history must contain at most 20 messages")
    .optional()
    .default([]),
});

module.exports = { chatSchema };
