const { z } = require("zod");

const messageSchema = z.object({
  role: z.enum(["user", "assistant"], { message: "role must be user or assistant" }),
  content: z.string().trim().min(1, "content cannot be empty").max(4000),
});

const chatSchema = z.object({
  messages: z.array(messageSchema).min(1, "At least one message is required").max(30),
});

module.exports = { chatSchema };
