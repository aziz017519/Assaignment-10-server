/* Requirement-10 live test for POST /api/assistant/chat.
   Run: node scripts/test-assistant-live.js [baseUrl] */
const BASE = process.argv[2] || "http://localhost:4111";

async function post(body) {
  const res = await fetch(`${BASE}/api/assistant/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

function show(label, r) {
  console.log(`\n=== ${label} — HTTP ${r.status} ===`);
  console.log(JSON.stringify(r.json, null, 2));
}

async function main() {
  // 1. The required test message
  let r = await post({ message: "Birthday party for 80 guests, budget 40,000 BDT" });
  show("TEST MESSAGE", r);

  // 2. Follow-up path: missing budget
  r = await post({ message: "I need catering for a wedding, around 120 guests" });
  show("FOLLOW-UP (no budget)", r);

  // 3. FAQ path
  r = await post({ message: "When do I have to pay for my booking?" });
  show("FAQ (payment)", r);

  // 4. Validation
  r = await post({ message: "" });
  show("VALIDATION (empty message)", r);

  // 5. Banglish + history
  r = await post({
    message: "bhai 50 jon guest, budget 25000 taka, ki ki options ache?",
    history: [{ role: "assistant", content: "Hi! How can I help you today?" }],
  });
  show("BANGLISH + HISTORY", r);
}

main().catch((e) => {
  console.error("LIVE TEST FAILED:", e.message);
  process.exit(1);
});
