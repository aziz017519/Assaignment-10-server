const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const env = require("./config/env");
const { notFound, errorHandler } = require("./middlewares/errorHandler");

function createApp() {
  const app = express();

  // Stripe webhook needs the raw body for signature verification — mount before express.json()
  app.use(
    "/api/payments/webhook",
    express.raw({ type: "application/json" }),
    (req, res, next) => {
      req.rawBody = req.body;
      next();
    }
  );

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow same-origin/no-origin requests (curl, server-to-server, webhooks)
        // and every origin listed in CLIENT_URL (comma-separated, see env.js).
        if (!origin || env.ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
        return callback(new Error(`CORS not allowed for origin: ${origin}`));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      optionsSuccessStatus: 204,
    })
  );
  app.use(express.json({ limit: "1mb" }));
  if (env.NODE_ENV !== "test") {
    app.use(morgan(env.NODE_ENV === "production" ? "combined" : "dev"));
  }

  // Health check
  app.get("/", (req, res) => {
    res.status(200).json({
      success: true,
      message: "CaterPro API is running",
      data: { status: "ok", uptime: process.uptime(), timestamp: new Date().toISOString() },
    });
  });

  // Routes
  app.use("/api", require("./routes"));

  // Global 404 + central error handler
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
