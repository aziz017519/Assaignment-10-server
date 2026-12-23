/* Probe: does gemini-helium accept thinkingConfig.thinkingBudget: 0? */
require("dotenv").config();
const { GoogleGenAI } = require("@google/genai");

async function main() {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  try {
    const r = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-helium",
      contents: "Say OK.",
      config: { thinkingConfig: { thinkingBudget: 0 }, maxOutputTokens: 50 },
    });
    console.log("thinkingBudget=0 ACCEPTED, text:", JSON.stringify(r.text));
  } catch (e) {
    console.log("thinkingBudget=0 REJECTED:", e.status, e.message);
  }

  try {
    const r2 = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-helium",
      contents: "Say OK.",
      config: { maxOutputTokens: 50 },
    });
    console.log("default thinking, text:", JSON.stringify(r2.text));
  } catch (e) {
    console.log("default FAILED:", e.status, e.message);
  }
}

main();
