/* Reproduce / verify POST /api/packages with the exact payload the manager form sends.
   Usage: node scripts/repro-package-400.js [expectedStatus] */
require("dotenv").config();

const API = "http://localhost:5000/api";
const AUTH = "http://localhost:3000/api/auth";

async function login() {
  const res = await fetch(`${AUTH}/sign-in/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
    body: JSON.stringify({ email: "admin@caterpro.com", password: "Admin@12345" }),
    redirect: "manual",
  });
  if (!res.ok) throw new Error(`login failed: ${res.status} ${await res.text()}`);
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");

  // The API expects the JWT signed by the jwt plugin, fetched with the session cookie.
  const tokenRes = await fetch(`${AUTH}/token`, {
    headers: { Accept: "application/json", Origin: "http://localhost:3000", Cookie: cookieHeader },
  });
  const json = await tokenRes.json().catch(() => ({}));
  if (!json.token) throw new Error(`token fetch failed: ${tokenRes.status} ${JSON.stringify(json)}`);
  return json.token;
}

async function main() {
  const token = await login();
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };

  // A real category id
  const cats = await (await fetch(`${API}/categories`, { headers })).json();
  const catList = cats.data?.data ?? cats.data ?? [];
  const categoryId = catList[0]?.id ?? catList[0]?._id;
  if (!categoryId) throw new Error("no categories in DB");
  console.log("categoryId:", categoryId, `(${catList[0]?.name})`);

  // EXACT payload now built by caterpro-client components/manager/package-form.tsx
  const payload = {
    name: "Live Test Birthday Buffet",
    description: "A complete birthday buffet package for testing the create flow end to end.",
    categoryId,
    pricePerPerson: 45,
    minGuests: 15,
    maxGuests: null,
    images: ["https://example.com/birthday-buffet.jpg"],
    menuItems: [
      { name: "Chicken Roast", description: "Herb roasted", foodCategory: "Main Course" },
      { name: "Garden Salad", description: undefined, foodCategory: "Salad" },
    ],
    additionalInfo: "Service staff included up to 4 hours",
    featured: false,
    status: "published",
  };

  const res = await fetch(`${API}/packages`, { method: "POST", headers, body: JSON.stringify(payload) });
  const body = await res.json().catch(() => null);
  console.log(`\nPOST /api/packages -> HTTP ${res.status}`);
  console.log(JSON.stringify(body, null, 2));

  const expect = Number(process.argv[2] || 400);
  console.log(res.status === expect ? `\nOK: got expected ${expect}` : `\nUNEXPECTED: wanted ${expect}, got ${res.status}`);

  if (res.status === 201) {
    const id = body?.data?.id;
    const mine = await (await fetch(`${API}/packages/mine?limit=100`, { headers })).json();
    const mineList = mine.data?.data ?? [];
    console.log(`\nmanager list contains new package:`, mineList.some((p) => p.id === id));
    const pub = await (await fetch(`${API}/packages?limit=50`, { headers })).json();
    const pubList = pub.data?.data ?? [];
    console.log(`public list contains new package:`, pubList.some((p) => p.id === id));
    console.log(`public entry:`, JSON.stringify(pubList.find((p) => p.id === id)?.menuItems ?? null, null, 2));
    console.log(`\nCREATED_ID=${id}`);
  }
}

main().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
