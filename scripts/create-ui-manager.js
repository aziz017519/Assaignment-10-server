/* Create (or look up) a manager account for UI testing. */
require("dotenv").config();

const API = "http://localhost:5000/api";
const AUTH = "http://localhost:3000/api/auth";
const EMAIL = "uiflow.manager@example.com";
const PASSWORD = "UiFlow#2026";

async function adminToken() {
  const res = await fetch(`${AUTH}/sign-in/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
    body: JSON.stringify({ email: "admin@caterpro.com", password: "Admin@12345" }),
    redirect: "manual",
  });
  const cookies = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const tokenRes = await fetch(`${AUTH}/token`, {
    headers: { Accept: "application/json", Origin: "http://localhost:3000", Cookie: cookies },
  });
  const { token } = await tokenRes.json();
  if (!token) throw new Error("admin token failed");
  return token;
}

async function main() {
  const token = await adminToken();
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };

  const existing = await (
    await fetch(`${API}/admin/managers?search=${encodeURIComponent(EMAIL)}`, { headers })
  ).json();
  const found = (existing.data?.data ?? []).find((m) => m.email === EMAIL);
  if (found) {
    console.log(`already exists: ${EMAIL} (${found.id})`);
    return;
  }

  const res = await fetch(`${API}/admin/managers`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "UI Flow Manager",
      email: EMAIL,
      password: PASSWORD,
      businessInfo: { businessName: "UI Flow Catering" },
    }),
  });
  const body = await res.json();
  console.log(`create manager -> ${res.status}`, JSON.stringify(body));
  if (res.status >= 400) process.exit(1);
  console.log(`\nlogin: ${EMAIL} / ${PASSWORD}`);
}

main().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
