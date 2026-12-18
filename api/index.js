const createApp = require("../src/app");

// Vercel serverless entrypoint: export the Express app
const app = createApp();

module.exports = app;
