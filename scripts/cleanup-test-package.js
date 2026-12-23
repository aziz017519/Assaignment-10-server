/* Delete the placeholder test package created during API verification. */
require("dotenv").config();

const API = "http://localhost:5000/api";
const AUTH = "http://localhost:3000/api/auth";
const TARGET_ID = "6b2be4d62ff95cd682fcb914"; // Live Test Birthday Buffet (example.com image)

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
  const res = await fetch(`${API}/packages/${TARGET_ID}`, { method: "DELETE", headers });
  const body = await res.json().catch(() => null);
  console.log(`DELETE test package -> ${res.status}`, JSON.stringify(body));
}
main().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
