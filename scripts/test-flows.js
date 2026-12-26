/**
 * End-to-end smoke test for the main CaterPro flows.
 *
 * - boots an in-memory MongoDB
 * - boots a tiny mock Better Auth JWKS server (RSA key we sign tokens with)
 * - starts the API on port 4100
 * - exercises: health, categories, packages (public + manager CRUD),
 *   bookings (create/total/status flow/ownership), payments guards,
 *   users/admin, analytics, reviews, notifications, contact
 *
 * Run: npm run test:flows
 */
process.env.NODE_ENV = "test";

const http = require("http");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { SignJWT, exportJWK, generateKeyPair } = require("jose");

const results = [];
function check(name, cond, extra = "") {
  results.push({ name, ok: !!cond, extra });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
}

async function main() {
  /* ------------------------- 1. In-memory Mongo ------------------------- */
  const mongod = await MongoMemoryServer.create({ binary: { version: "6.0.20" } });
  process.env.MONGODB_URI = mongod.getUri();
  process.env.DB_NAME = "caterpro_test";

  /* --------------------------- 2. Mock JWKS ---------------------------- */
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const jwk = await exportJWK(publicKey);
  const kid = "test-key-1";
  const jwksDoc = { keys: [{ ...jwk, kid, alg: "RS256", use: "sig" }] };

  const ISSUER = "http://localhost:4010";
  const AUDIENCE = "caterpro-test";

  const jwksServer = http.createServer((req, res) => {
    if (req.url === "/api/auth/jwks") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(jwksDoc));
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => jwksServer.listen(4010, r));

  process.env.CLIENT_URL = ISSUER;
  process.env.BETTER_AUTH_JWT_ISSUER = ISSUER;
  process.env.BETTER_AUTH_JWT_AUDIENCE = AUDIENCE;

  async function sign(payload) {
    return new SignJWT(payload)
      .setProtectedHeader({ alg: "RS256", kid })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("2h")
      .sign(privateKey);
  }

  /* ---------------------------- 3. Start API --------------------------- */
  const createApp = require("../src/app");
  const { ensureIndexes } = require("../src/utils/ensureIndexes");
  const { getDb, collection, COLLECTIONS } = require("../src/config/db");
  await getDb();
  await ensureIndexes();

  const app = createApp();
  const api = await new Promise((resolve) => {
    const s = app.listen(4100, () => resolve(s));
  });

  const BASE = "http://localhost:4100";
  async function call(method, path, { token, body } = {}) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try {
      json = await res.json();
    } catch (e) {
      /* noop */
    }
    return { status: res.status, json };
  }

  /* ------------------------- 4. Seed users in DB ------------------------ */
  const users = await collection(COLLECTIONS.USER);
  const mkUser = async (name, email, role, extra = {}) => {
    const existing = await users.findOne({ email });
    if (existing) return existing;
    const doc = {
      name,
      email,
      role,
      status: "active",
      phone: "",
      businessInfo:
        role === "manager"
          ? { businessName: `${name} Catering`, description: "Test catering company", contactNumber: "+1", address: "1 Test St", businessImage: "" }
          : null,
      image: "",
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...extra,
    };
    const r = await users.insertOne(doc);
    return { _id: r.insertedId, ...doc };
  };

  const admin = await mkUser("Admin User", "admin@test.com", "admin");
  const manager = await mkUser("Manager Mike", "manager@test.com", "manager");
  const manager2 = await mkUser("Manager Mary", "manager2@test.com", "manager");
  const customer = await mkUser("Customer Carl", "customer@test.com", "customer");
  const customer2 = await mkUser("Customer Cathy", "customer2@test.com", "customer");
  const inactiveManager = await mkUser("Inactive Ivan", "inactive@test.com", "manager", { status: "inactive" });

  const tAdmin = await sign({ id: String(admin._id), email: admin.email, role: "admin", status: "active" });
  const tManager = await sign({ id: String(manager._id), email: manager.email, role: "manager", status: "active" });
  const tManager2 = await sign({ id: String(manager2._id), email: manager2.email, role: "manager", status: "active" });
  const tCustomer = await sign({ id: String(customer._id), email: customer.email, role: "customer", status: "active" });
  const tCustomer2 = await sign({ id: String(customer2._id), email: customer2.email, role: "customer", status: "active" });
  const tInactive = await sign({ id: String(inactiveManager._id), email: inactiveManager.email, role: "manager", status: "inactive" });
  const tGarbage = "eyJhbGciOiJSUzI1NiIsImtpZCI6InRlc3Qta2V5In0.eyJpZCI6ImFiYyJ9.invalid";

  /* ----------------------------- 5. Health ------------------------------ */
  let r = await call("GET", "/");
  check("GET / health", r.status === 200 && r.json.success === true);

  r = await call("GET", "/api/health");
  check("GET /api/health db ping", r.status === 200 && r.json.data.db === "up", JSON.stringify(r.json));

  r = await call("GET", "/api/nope");
  check("404 handler returns JSON", r.status === 404 && r.json.success === false);

  /* ------------------------------ 6. Auth ------------------------------- */
  r = await call("GET", "/api/users/profile");
  check("401 without token", r.status === 401);

  r = await call("GET", "/api/users/profile", { token: tGarbage });
  check("401 with invalid token", r.status === 401);

  r = await call("GET", "/api/users/profile", { token: tInactive });
  check("403 for deactivated user", r.status === 403, r.json && r.json.message);

  r = await call("GET", "/api/users/managers", { token: tCustomer });
  check("403 role guard (customer -> managers list)", r.status === 403);

  /* --------------------------- 7. Categories ---------------------------- */
  r = await call("POST", "/api/categories", { token: tCustomer, body: { name: "Wedding" } });
  check("customer cannot create category", r.status === 403);

  r = await call("POST", "/api/categories", { token: tAdmin, body: { name: "Wedding", description: "Weddings" } });
  check("admin creates category", r.status === 201, JSON.stringify(r.json));
  const weddingCat = r.json.data;

  r = await call("POST", "/api/categories", { token: tAdmin, body: { name: "Wedding" } });
  check("duplicate category -> 409", r.status === 409);

  r = await call("POST", "/api/categories", { token: tAdmin, body: { name: "X" } });
  check("zod validation error -> 400 with field errors", r.status === 400 && Array.isArray(r.json.errors));

  r = await call("POST", "/api/categories", { token: tAdmin, body: { name: "Corporate" } });
  const corporateCat = r.json.data;

  r = await call("GET", "/api/categories");
  check("public categories list", r.status === 200 && r.json.data.length >= 2);

  /* ----------------------------- 8. Packages ---------------------------- */
  const menuItems = [
    { name: "Bruschetta", foodCategory: "Appetizer", description: "Tomato basil" },
    { name: "Grilled Chicken", foodCategory: "Main Course", description: "Herb roasted" },
    { name: "Chocolate Cake", foodCategory: "Dessert", description: "Rich cocoa" },
  ];

  r = await call("POST", "/api/packages", {
    token: tManager,
    body: {
      name: "Deluxe Wedding Package",
      description: "A full service wedding package with five courses and staff.",
      categoryId: weddingCat.id,
      pricePerPerson: 50,
      minGuests: 20,
      menuItems,
      additionalInfo: "Includes setup.",
      status: "published",
    },
  });
  check("manager creates package", r.status === 201, JSON.stringify(r.json));
  const pkg = r.json.data;

  r = await call("POST", "/api/packages", {
    token: tManager2,
    body: {
      name: "Other Package",
      description: "Belongs to manager2 with a valid long description.",
      categoryId: corporateCat.id,
      pricePerPerson: 30,
      minGuests: 10,
      menuItems: [{ name: "Sandwich", foodCategory: "Main Course" }],
      status: "published",
    },
  });
  const pkg2 = r.json.data;

  r = await call("GET", "/api/packages?search=deluxe");
  check("public search (case-insensitive)", r.status === 200 && r.json.data.data.length === 1 && r.json.data.data[0].id === pkg.id, JSON.stringify(r.json).slice(0, 300));

  r = await call("GET", "/api/packages?minPrice=40&maxPrice=60&sort=price_asc");
  check("price filter + sort", r.status === 200 && r.json.data.data.length === 1 && r.json.data.data[0].pricePerPerson === 50);

  r = await call("GET", "/api/packages?page=1&limit=1");
  check("pagination shape { data, total, page, totalPages }", r.json.data.data.length === 1 && r.json.data.total === 2 && r.json.data.totalPages === 2, JSON.stringify({ total: r.json.data.total, totalPages: r.json.data.totalPages }));

  r = await call("GET", "/api/packages/featured");
  check("featured packages", r.status === 200 && Array.isArray(r.json.data));

  r = await call("GET", `/api/packages/${pkg.id}`);
  check("public detail includes manager business info", r.status === 200 && r.json.data.manager.businessInfo.businessName.includes("Manager"), JSON.stringify(r.json.data.manager));

  // Ownership: manager2 cannot edit manager1's package
  r = await call("PATCH", `/api/packages/${pkg.id}`, { token: tManager2, body: { pricePerPerson: 1 } });
  check("manager cannot edit another manager's package", r.status === 403);

  r = await call("PATCH", `/api/packages/${pkg.id}`, { token: tManager, body: { pricePerPerson: 55 } });
  check("owner manager edits package", r.status === 200 && r.json.data.pricePerPerson === 55);

  // reset price for later math
  await call("PATCH", `/api/packages/${pkg.id}`, { token: tManager, body: { pricePerPerson: 50 } });

  /* ----------------------------- 9. Bookings ---------------------------- */
  const futureDate = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString();

  r = await call("POST", "/api/bookings", {
    token: tCustomer,
    body: {
      packageId: pkg.id,
      eventType: "Wedding",
      eventDate: futureDate,
      location: "123 Beach Ave",
      guestCount: 30,
      specialInstructions: "Nut allergy",
      totalAmount: 1, // client-sent price must be IGNORED
      pricePerPerson: 1,
    },
  });
  check("customer creates booking", r.status === 201, JSON.stringify(r.json));
  const booking = r.json.data;
  check("totalAmount computed server-side (50 x 30 = 1500)", booking.totalAmount === 1500, `got ${booking.totalAmount}`);
  check("package snapshot stored", booking.packageSnapshot.name === "Deluxe Wedding Package" && booking.packageSnapshot.menuItems.length === 3);

  r = await call("POST", "/api/bookings", {
    token: tCustomer,
    body: { packageId: pkg.id, eventType: "Wedding", eventDate: new Date(Date.now() - 86400000).toISOString(), location: "x y z", guestCount: 30 },
  });
  check("past eventDate rejected", r.status === 400);

  r = await call("POST", "/api/bookings", {
    token: tCustomer,
    body: { packageId: pkg.id, eventType: "Wedding", eventDate: futureDate, location: "x y z", guestCount: 5 },
  });
  check("guestCount below minGuests rejected", r.status === 400, r.json && r.json.message);

  // Ownership: customer2 cannot see booking
  r = await call("GET", `/api/bookings/${booking.id}`, { token: tCustomer2 });
  check("other customer cannot view booking", r.status === 403);

  r = await call("GET", `/api/bookings/${booking.id}`, { token: tManager2 });
  check("unrelated manager cannot view booking", r.status === 403);

  r = await call("GET", `/api/bookings/${booking.id}`, { token: tManager });
  check("owning manager can view booking", r.status === 200);

  r = await call("GET", "/api/bookings", { token: tCustomer });
  check("customer lists only own bookings", r.status === 200 && r.json.data.data.length === 1, JSON.stringify(r.json).slice(0, 300));

  r = await call("GET", "/api/bookings", { token: tManager });
  check("manager lists bookings of own packages", r.status === 200 && r.json.data.data.length === 1, JSON.stringify(r.json).slice(0, 300));

  // Customer cannot advance status
  r = await call("PATCH", `/api/bookings/${booking.id}/status`, { token: tCustomer, body: { status: "Confirmed" } });
  check("customer cannot confirm own booking", r.status === 403);

  // Manager accepts
  r = await call("PATCH", `/api/bookings/${booking.id}/status`, { token: tManager, body: { status: "Confirmed" } });
  check("manager accepts booking", r.status === 200 && r.json.data.status === "Confirmed");

  // No skipping: Confirmed -> Completed not allowed
  r = await call("PATCH", `/api/bookings/${booking.id}/status`, { token: tManager, body: { status: "Completed" } });
  check("cannot skip status stages", r.status === 400, r.json && r.json.message);

  // No going backwards
  r = await call("PATCH", `/api/bookings/${booking.id}/status`, { token: tManager, body: { status: "Rejected" } });
  check("cannot go backwards", r.status === 400);

  // Wrong manager cannot progress
  r = await call("PATCH", `/api/bookings/${booking.id}/status`, { token: tManager2, body: { status: "Preparation" } });
  check("other manager cannot progress booking", r.status === 403);

  // Strict sequence
  for (const s of ["Preparation", "In Progress", "Completed"]) {
    r = await call("PATCH", `/api/bookings/${booking.id}/status`, { token: tManager, body: { status: s } });
    check(`status -> ${s}`, r.status === 200 && r.json.data.status === s, r.json && r.json.message);
  }
  check("paymentStatusLabel shows Awaiting Payment", r.json.data.paymentStatusLabel === "Awaiting Payment");

  // Completed -> no backwards
  r = await call("PATCH", `/api/bookings/${booking.id}/status`, { token: tManager, body: { status: "Confirmed" } });
  check("cannot move backwards from Completed", r.status === 400);

  // Second booking to test cancel flow + payments duplicate
  r = await call("POST", "/api/bookings", {
    token: tCustomer,
    body: { packageId: pkg.id, eventType: "Party", eventDate: futureDate, location: "456 Hill Rd", guestCount: 25 },
  });
  const booking2 = r.json.data;

  r = await call("PATCH", `/api/bookings/${booking2.id}/status`, { token: tCustomer, body: { status: "Cancelled" } });
  check("customer cancels own pending booking", r.status === 200 && r.json.data.status === "Cancelled");

  // Pending booking cannot be paid
  r = await call("POST", "/api/payments/create-session", { token: tCustomer, body: { bookingId: booking2.id } });
  check("cannot pay a non-Completed booking", r.status === 400, r.json && r.json.message);

  // Events list
  r = await call("GET", "/api/bookings/events", { token: tManager });
  check("manager events list (Completed counts)", r.status === 200 && r.json.data.data.length === 1);

  r = await call("GET", "/api/bookings/events", { token: tCustomer });
  check("customer cannot access events list", r.status === 403);

  // Admin search + filters
  r = await call("GET", "/api/bookings?search=Carl", { token: tAdmin });
  check("admin search by customer name", r.status === 200 && r.json.data.data.length >= 1);

  r = await call("GET", "/api/bookings?status=Completed&paymentStatus=Unpaid", { token: tAdmin });
  check("admin filters by status + paymentStatus", r.status === 200 && r.json.data.data.every((b) => b.status === "Completed" && b.paymentStatus === "Unpaid"));

  r = await call("GET", "/api/bookings", { token: tManager2 });
  check("manager2 sees zero bookings", r.status === 200 && r.json.data.data.length === 0);

  // Admin report
  r = await call("POST", `/api/bookings/${booking.id}/report`, { token: tAdmin, body: { reason: "Customer complained" } });
  check("admin reports booking", r.status === 200 && r.json.data.reported.reason === "Customer complained");

  r = await call("POST", `/api/bookings/${booking.id}/report`, { token: tManager, body: { reason: "x" } });
  check("manager cannot report", r.status === 403);

  /* --------------------------- 10. Payments ----------------------------- */
  // No stripe key configured -> 503 (graceful)
  r = await call("POST", "/api/payments/create-session", { token: tCustomer, body: { bookingId: booking.id } });
  check("create-session without Stripe key -> 503 friendly", r.status === 503, r.json && r.json.message);

  r = await call("POST", "/api/payments/create-session", { token: tCustomer2, body: { bookingId: booking.id } });
  check("non-owner cannot create payment session", r.status === 403);

  r = await call("POST", "/api/payments/create-session", { token: tManager, body: { bookingId: booking.id } });
  check("manager cannot create payment session", r.status === 403);

  // There is NO endpoint that sets Paid manually
  r = await call("POST", "/api/payments/verify-session", { token: tCustomer, body: { sessionId: "cs_fake" } });
  check("verify-session fails gracefully without Stripe", r.status >= 400 && r.status < 500 || r.status === 503, `status ${r.status}`);

  r = await call("PATCH", `/api/bookings/${booking.id}`, { token: tCustomer, body: { paymentStatus: "Paid" } });
  check("no endpoint allows setting paymentStatus directly", r.status === 404 || r.status === 400 || r.status === 403);

  // Payment history scoping (empty but scoped)
  r = await call("GET", "/api/payments", { token: tCustomer });
  check("customer payment history", r.status === 200 && Array.isArray(r.json.data.data));

  r = await call("GET", "/api/payments", { token: tManager });
  check("manager payment history scoped", r.status === 200 && r.json.data.data.every((p) => p.managerId === String(manager._id)));

  /* --------------------------- 11. Users/Admin -------------------------- */
  r = await call("POST", "/api/users/managers", { token: tCustomer, body: { name: "X", email: "x@y.com" } });
  check("customer cannot add manager", r.status === 403);

  r = await call("POST", "/api/users/managers", { token: tAdmin, body: { name: "New Manager", email: "newmgr@test.com" } });
  check("admin authorizes new manager", r.status === 201 && r.json.data.role === "manager");

  r = await call("POST", "/api/users/managers", { token: tAdmin, body: { name: "New Manager", email: "newmgr@test.com" } });
  check("duplicate manager -> 409", r.status === 409);

  r = await call("GET", "/api/users/managers", { token: tAdmin });
  check("admin lists managers", r.status === 200 && r.json.data.data.length >= 3);

  r = await call("GET", `/api/users/managers/${manager._id}`, { token: tAdmin });
  check("manager detail includes packages and bookings", r.status === 200 && Array.isArray(r.json.data.packages) && typeof r.json.data.totalBookings === "number");

  r = await call("GET", "/api/users/customers?search=Carl", { token: tAdmin });
  check("admin customer search", r.status === 200 && r.json.data.data.length === 1);

  r = await call("PATCH", `/api/users/${customer2._id}/role`, { token: tAdmin, body: { role: "manager" } });
  check("admin changes customer role", r.status === 200 && r.json.data.role === "manager");
  // change back
  await call("PATCH", `/api/users/${customer2._id}/role`, { token: tAdmin, body: { role: "customer" } });

  r = await call("PATCH", `/api/users/${customer2._id}/status`, { token: tAdmin, body: { status: "inactive" } });
  check("admin deactivates user", r.status === 200 && r.json.data.status === "inactive");

  const tInactiveCustomer = await sign({ id: String(customer2._id), email: customer2.email, role: "customer", status: "inactive" });
  r = await call("GET", "/api/users/profile", { token: tInactiveCustomer });
  check("DB role/status re-check blocks deactivated user immediately", r.status === 403);
  await call("PATCH", `/api/users/${customer2._id}/status`, { token: tAdmin, body: { status: "active" } });

  // Profile: role/status cannot be self-changed
  r = await call("PATCH", "/api/users/profile", { token: tCustomer, body: { name: "Customer Carl Jr", role: "admin", status: "inactive", phone: "+1555" } });
  check("profile update strips role/status", r.status === 200 && r.json.data.role === "customer" && r.json.data.status === "active" && r.json.data.name === "Customer Carl Jr");

  r = await call("PATCH", "/api/users/profile", { token: tManager, body: { businessInfo: { businessName: "Mike's Catering Co", description: "Fine dining", contactNumber: "+1", address: "2 Test Rd", businessImage: "" } } });
  check("manager updates businessInfo", r.status === 200 && r.json.data.businessInfo.businessName === "Mike's Catering Co");

  /* --------------------------- 12. Analytics ---------------------------- */
  r = await call("GET", "/api/analytics", { token: tAdmin });
  check("admin analytics", r.status === 200 && r.json.data.totals.customers >= 2 && typeof r.json.data.totals.totalRevenue === "number", JSON.stringify(r.json.data.totals));

  r = await call("GET", "/api/analytics", { token: tManager });
  check("manager analytics scoped", r.status === 200 && r.json.data.totals.packages >= 1 && r.json.data.totals.completed >= 1, JSON.stringify(r.json.data.totals));

  r = await call("GET", "/api/analytics", { token: tCustomer });
  check("customer analytics", r.status === 200 && r.json.data.totals.bookings === 2, JSON.stringify(r.json.data.totals));

  /* --------------------------- 13. Reviews ------------------------------ */
  r = await call("POST", "/api/reviews", {
    token: tCustomer,
    body: { bookingId: booking2.id, rating: 5, comment: "Cancelled but friendly!" },
  });
  check("cannot review non-Completed booking", r.status === 400, r.json && r.json.message);

  r = await call("POST", "/api/reviews", {
    token: tCustomer,
    body: { bookingId: booking.id, rating: 5, comment: "Amazing food and service!" },
  });
  check("customer reviews completed booking", r.status === 201, JSON.stringify(r.json));

  r = await call("POST", "/api/reviews", {
    token: tCustomer,
    body: { bookingId: booking.id, rating: 4, comment: "Second review attempt" },
  });
  check("one review per booking -> 409", r.status === 409);

  r = await call("POST", "/api/reviews", {
    token: tCustomer2,
    body: { bookingId: booking.id, rating: 1, comment: "Not mine" },
  });
  check("cannot review someone else's booking", r.status === 403);

  r = await call("GET", "/api/reviews");
  check("public testimonials", r.status === 200 && r.json.data.data.length === 1);

  r = await call("GET", `/api/reviews/package/${pkg.id}`);
  check("per-package reviews with average", r.status === 200 && r.json.data.averageRating === 5, JSON.stringify(r.json.data));

  /* ------------------------ 14. Notifications --------------------------- */
  r = await call("GET", "/api/notifications", { token: tCustomer });
  const notifCount = r.json.data.data.length;
  check("customer has notifications (status changes + payment)", r.status === 200 && notifCount >= 4, `count=${notifCount}`);

  r = await call("PATCH", `/api/notifications/${r.json.data.data[0].id}/read`, { token: tCustomer });
  check("mark notification read", r.status === 200 && r.json.data.read === true);

  r = await call("PATCH", "/api/notifications/read-all", { token: tCustomer });
  check("mark all read", r.status === 200);

  r = await call("GET", "/api/notifications", { token: tManager });
  check("manager notifications scoped", r.status === 200 && r.json.data.data.every((n) => n.userId === String(manager._id)));

  /* --------------------------- 15. Contact ------------------------------ */
  r = await call("POST", "/api/contact", { body: { name: "Visitor", email: "v@t.com", message: "Hello, I need catering for 100 guests." } });
  check("public contact form", r.status === 201);

  r = await call("POST", "/api/contact", { body: { name: "V", email: "bad", message: "hi" } });
  check("contact validation errors", r.status === 400 && r.json.errors.length >= 1);

  r = await call("POST", "/api/contact/newsletter", { body: { email: "sub@t.com" } });
  check("newsletter subscribe", r.status === 201);

  r = await call("POST", "/api/contact/newsletter", { body: { email: "sub@t.com" } });
  check("newsletter duplicate -> 409", r.status === 409);

  /* ------------------------------ 16. AI -------------------------------- */
  r = await call("POST", "/api/ai/chat", { body: { messages: [{ role: "user", content: "hi" }] } });
  // 503 = no key, 200 = healthy provider, 429/502 = key configured but the
  // provider is rate-limiting/unavailable (e.g. Gemini free-tier daily quota).
  check("AI without Gemini key -> 503 friendly (or 200 if configured)", r.status === 503 || r.status === 200 || r.status === 429 || r.status === 502, `status ${r.status}: ${r.json && r.json.message}`);

  r = await call("POST", "/api/ai/chat", { body: { messages: [] } });
  check("AI validation rejects empty messages", r.status === 400);

  /* ------------------------- 16b. Assistant ---------------------------- */
  r = await call("POST", "/api/assistant/chat", { body: { message: "" } });
  check("assistant rejects empty message", r.status === 400 && r.json.errors.length >= 1, `status ${r.status}`);

  r = await call("POST", "/api/assistant/chat", {
    body: { message: "hi", history: Array.from({ length: 25 }, () => ({ role: "user", content: "x" })) },
  });
  check("assistant rejects history over 20 items", r.status === 400, `status ${r.status}`);

  r = await call("POST", "/api/assistant/chat", { body: { message: "x".repeat(2001) } });
  check("assistant rejects message over 2000 chars", r.status === 400, `status ${r.status}`);

  r = await call("POST", "/api/assistant/chat", {
    body: { message: "Birthday party for 80 guests, budget 40,000 BDT" },
  });
  check(
    "assistant chat (200, or a clean provider error when Gemini fails/unconfigured)",
    [200, 429, 502, 503, 504].includes(r.status),
    `status ${r.status}: ${r.json && r.json.message}`
  );
  if (r.status === 200) {
    check(
      "assistant response shape {reply, packages}",
      typeof r.json.data.reply === "string" && Array.isArray(r.json.data.packages),
      `keys: ${Object.keys(r.json.data || {}).join(",")}`
    );
  }

  /* --------------------------- 17. Admin API ---------------------------- */
  // Access-control matrix: every admin route must be 200 for admin,
  // 403 for manager/customer and 401 without a token.
  const adminReadRoutes = [
    "/api/admin/stats",
    "/api/admin/analytics",
    "/api/admin/managers",
    "/api/admin/customers",
    "/api/admin/packages",
    "/api/admin/bookings",
    "/api/admin/categories",
    "/api/admin/transactions",
    "/api/admin/transactions/summary",
    "/api/admin/awaiting-payment",
  ];
  for (const path of adminReadRoutes) {
    const a = await call("GET", path, { token: tAdmin });
    const m = await call("GET", path, { token: tManager });
    const c = await call("GET", path, { token: tCustomer });
    const n = await call("GET", path);
    check(
      `admin guard GET ${path}`,
      a.status === 200 && m.status === 403 && c.status === 403 && n.status === 401,
      `admin=${a.status} manager=${m.status} customer=${c.status} none=${n.status}`
    );
  }

  // Write guards (role + auth) before any state changes
  r = await call("POST", "/api/admin/categories", { token: tManager, body: { name: "Manager Cat" } });
  check("manager cannot write admin categories", r.status === 403);
  r = await call("PATCH", `/api/admin/packages/${pkg.id}/featured`, { token: tCustomer, body: { isFeatured: true } });
  check("customer cannot feature packages", r.status === 403);
  r = await call("PATCH", `/api/admin/bookings/${booking.id}/flag`, { token: tManager, body: { flagged: true, reason: "not mine" } });
  check("manager cannot flag bookings", r.status === 403);
  r = await call("POST", "/api/admin/categories", { body: { name: "No Token Cat" } });
  check("no token on admin write -> 401", r.status === 401);

  // Settled transaction so list/detail/summary have data
  const paymentsCol = await collection(COLLECTIONS.PAYMENT);
  const txnInsert = await paymentsCol.insertOne({
    transactionId: "TXN-TEST-ADMIN-1",
    bookingId: String(booking.id),
    customerId: String(customer._id),
    managerId: String(manager._id),
    customerName: "Customer Carl Jr",
    packageSnapshotName: pkg.name,
    amount: 1500,
    currency: "usd",
    method: "card",
    status: "Succeeded",
    paidAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const txnId = String(txnInsert.insertedId);

  // A. Stats + analytics
  r = await call("GET", "/api/admin/stats", { token: tAdmin });
  check(
    "admin stats totals + revenue",
    r.status === 200 && r.json.data.bookings >= 2 && r.json.data.completedEvents === 1 && r.json.data.totalRevenue === 1500,
    JSON.stringify(r.json.data)
  );

  r = await call("GET", "/api/admin/analytics", { token: tAdmin });
  const an = r.json.data;
  check(
    "admin analytics: 12 zero-filled months, distribution, top5, per-manager, awaiting list",
    r.status === 200 &&
      an.monthlyRevenue.length === 12 &&
      Array.isArray(an.bookingStatusDistribution) &&
      an.mostPopularPackages.length >= 1 &&
      an.mostPopularPackages.length <= 5 &&
      an.bookingsPerManager.length >= 1 &&
      typeof an.completedAwaitingPayment.count === "number" &&
      Array.isArray(an.completedAwaitingPayment.data),
    JSON.stringify({ months: an.monthlyRevenue.length, popular: an.mostPopularPackages.length, perManager: an.bookingsPerManager.length, awaiting: an.completedAwaitingPayment.count })
  );

  // B. Managers
  r = await call("GET", "/api/admin/managers?search=Mike&status=active", { token: tAdmin });
  check("admin managers search + status filter", r.status === 200 && r.json.data.data.length === 1 && r.json.data.data[0].name === "Manager Mike", JSON.stringify(r.json.data).slice(0, 200));

  r = await call("GET", `/api/admin/managers/${manager._id}`, { token: tAdmin });
  check("admin manager detail: packages + bookings + revenue", r.status === 200 && Array.isArray(r.json.data.packages) && typeof r.json.data.totalBookings === "number" && r.json.data.revenue.total === 1500, JSON.stringify(r.json.data.revenue));

  r = await call("POST", "/api/admin/managers", { token: tAdmin, body: { name: "Admin Made Manager", email: "amm@test.com" } });
  check("admin creates manager via /api/admin/managers", r.status === 201 && r.json.data.role === "manager", r.json && r.json.message);

  r = await call("POST", "/api/admin/managers", { token: tAdmin, body: { name: "Admin Made Manager", email: "amm@test.com" } });
  check("duplicate manager email -> 409", r.status === 409);

  // Last-admin protection
  r = await call("PATCH", `/api/admin/managers/${admin._id}/status`, { token: tAdmin, body: { status: "inactive" } });
  check("admin cannot deactivate themselves", r.status === 403, r.json.message);

  r = await call("PATCH", `/api/admin/users/${admin._id}/role`, { token: tAdmin, body: { role: "customer" } });
  check("admin cannot change their own role", r.status === 403, r.json.message);

  r = await call("PATCH", `/api/admin/users/${admin._id}/role`, { token: tManager, body: { role: "admin" } });
  check("manager cannot use the role endpoint", r.status === 403);

  // Deactivate manager -> blocked immediately + packages hidden publicly
  r = await call("PATCH", `/api/admin/managers/${manager._id}/status`, { token: tAdmin, body: { status: "inactive" } });
  check("admin deactivates manager", r.status === 200 && r.json.data.status === "inactive");

  r = await call("GET", "/api/users/profile", { token: tManager });
  check("deactivated manager blocked immediately", r.status === 403, r.json.message);

  r = await call("GET", "/api/packages?search=deluxe");
  check("deactivated manager's package hidden from public list", r.status === 200 && !r.json.data.data.some((p) => p.id === pkg.id), `found=${r.json.data.data.length}`);

  r = await call("GET", `/api/packages/${pkg.id}`);
  check("hidden package detail -> 404 for public", r.status === 404);

  r = await call("PATCH", `/api/admin/managers/${manager._id}/status`, { token: tAdmin, body: { status: "active" } });
  check("admin reactivates manager", r.status === 200 && r.json.data.status === "active");

  r = await call("GET", "/api/packages?search=deluxe");
  check("package visible again after reactivation", r.status === 200 && r.json.data.data.some((p) => p.id === pkg.id));

  // C. Customers
  r = await call("GET", "/api/admin/customers?search=Carl", { token: tAdmin });
  check("admin customers search", r.status === 200 && r.json.data.data.length === 1);

  r = await call("GET", `/api/admin/customers/${customer._id}`, { token: tAdmin });
  check("admin customer detail + booking summary", r.status === 200 && typeof r.json.data.bookingSummary.total === "number" && r.json.data.bookingSummary.total >= 2 && Array.isArray(r.json.data.recentBookings), JSON.stringify(r.json.data.bookingSummary));

  // D. Packages
  r = await call("GET", "/api/admin/packages?search=deluxe&visibility=published", { token: tAdmin });
  check("admin package list: search + visibility filter", r.status === 200 && r.json.data.data.length === 1);

  r = await call("GET", `/api/admin/packages/${pkg.id}`, { token: tAdmin });
  check("admin package detail with menu items", r.status === 200 && r.json.data.menuItems.length === 3);

  r = await call("PATCH", `/api/admin/packages/${pkg.id}/featured`, { token: tAdmin, body: { isFeatured: true } });
  check("admin features a package", r.status === 200 && r.json.data.featured === true);

  r = await call("PATCH", `/api/admin/packages/${pkg.id}/visibility`, { token: tAdmin, body: { visibility: "hidden" } });
  check("admin hides a package", r.status === 200 && r.json.data.visibility === "hidden" && r.json.data.status === "hidden");

  r = await call("GET", "/api/packages?search=deluxe");
  check("hidden package excluded from public listing", r.status === 200 && r.json.data.data.length === 0);

  r = await call("PATCH", `/api/admin/packages/${pkg.id}/visibility`, { token: tAdmin, body: { visibility: "published" } });
  check("admin republishes package", r.status === 200 && r.json.data.visibility === "published");

  r = await call("PATCH", `/api/admin/packages/${pkg.id}`, { token: tAdmin, body: { pricePerPerson: 52 } });
  check("admin updates package", r.status === 200 && r.json.data.pricePerPerson === 52);
  await call("PATCH", `/api/admin/packages/${pkg.id}`, { token: tAdmin, body: { pricePerPerson: 50 } });

  // F. Bookings
  r = await call("GET", "/api/admin/bookings?search=Carl", { token: tAdmin });
  check("admin booking search by customer", r.status === 200 && r.json.data.data.length >= 2, `total=${r.json.data.total}`);

  const rangeFrom = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const rangeTo = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  r = await call("GET", `/api/admin/bookings?eventDateFrom=${rangeFrom}&eventDateTo=${rangeTo}`, { token: tAdmin });
  check("admin booking event-date range filter", r.status === 200 && r.json.data.total >= 2, `total=${r.json.data.total}`);

  r = await call("GET", "/api/admin/bookings?eventDateFrom=2020-01-01&eventDateTo=2020-12-31", { token: tAdmin });
  check("admin booking date range with no matches", r.status === 200 && r.json.data.total === 0);

  r = await call("GET", "/api/admin/bookings?status=Completed&paymentStatus=Unpaid", { token: tAdmin });
  check("admin booking status + payment filters", r.status === 200 && r.json.data.data.length === 1 && r.json.data.data[0].id === booking.id);

  r = await call("GET", `/api/admin/bookings?managerId=${manager._id}`, { token: tAdmin });
  check("admin booking manager filter", r.status === 200 && r.json.data.total >= 2 && r.json.data.data.every((b) => b.managerId === String(manager._id)));

  r = await call("GET", `/api/admin/bookings/${booking.id}`, { token: tAdmin });
  check("admin booking detail with customer/manager/transactions", r.status === 200 && r.json.data.customer && r.json.data.manager && r.json.data.transactions.length === 1, JSON.stringify({ customer: r.json.data.customer.name, manager: r.json.data.manager.name }));

  r = await call("PATCH", `/api/admin/bookings/${booking.id}/flag`, { token: tAdmin, body: { flagged: true, reason: "Suspicious repeated bookings" } });
  check("admin flags booking", r.status === 200 && r.json.data.flagged === true && r.json.data.flag.reason === "Suspicious repeated bookings");

  r = await call("GET", "/api/admin/bookings?flagged=true", { token: tAdmin });
  check("admin flagged filter", r.status === 200 && r.json.data.total === 1);

  r = await call("PATCH", `/api/admin/bookings/${booking.id}/resolve`, { token: tAdmin, body: { note: "Verified legitimate customer" } });
  check("admin resolves flag", r.status === 200 && r.json.data.flagged === false && r.json.data.flag.resolved === true);

  r = await call("GET", "/api/admin/bookings?flagged=false", { token: tAdmin });
  check("admin unflagged filter", r.status === 200 && r.json.data.data.every((b) => b.flagged !== true));

  // Admin must NEVER be able to mark a booking Paid
  r = await call("PATCH", `/api/bookings/${booking.id}/status`, { token: tAdmin, body: { status: "Paid" } });
  check("admin cannot mark a booking Paid", r.status === 400, r.json.message);

  // Fraudulent cancel needs a Pending booking (booking2 is already Cancelled)
  r = await call("POST", "/api/bookings", {
    token: tCustomer,
    body: { packageId: pkg.id, eventType: "Birthday", eventDate: futureDate, location: "9 Mint Lane", guestCount: 25 },
  });
  check("setup: pending booking for fraudulent cancel", r.status === 201, r.json && r.json.message);
  const pendingBooking = r.json.data;

  r = await call("PATCH", `/api/admin/bookings/${pendingBooking.id}/cancel`, { token: tAdmin, body: { reason: "Stolen card pattern detected" } });
  check("admin cancels fraudulent pending booking", r.status === 200 && r.json.data.status === "Cancelled" && r.json.data.cancellation.reason === "Stolen card pattern detected", JSON.stringify(r.json.data.cancellation));

  r = await call("PATCH", `/api/admin/bookings/${booking2.id}/cancel`, { token: tAdmin, body: { reason: "too late" } });
  check("cannot fraud-cancel a non-Pending/Confirmed booking", r.status === 409, r.json.message);

  r = await call("PATCH", `/api/admin/bookings/${pendingBooking.id}/flag`, { token: tCustomer, body: { flagged: true, reason: "x" } });
  check("customer cannot flag bookings", r.status === 403);

  // G. Transactions
  r = await call("GET", "/api/admin/transactions", { token: tAdmin });
  check("admin transactions list (enriched)", r.status === 200 && r.json.data.data.length === 1 && r.json.data.data[0].method === "card" && r.json.data.data[0].customer.name.includes("Carl") && r.json.data.data[0].manager.name === "Manager Mike", JSON.stringify(r.json.data.data[0]).slice(0, 300));

  r = await call("GET", "/api/admin/transactions?status=Paid", { token: tAdmin });
  check("admin transactions status=Paid alias", r.status === 200 && r.json.data.data.length === 1);

  r = await call("GET", "/api/admin/transactions?status=Refunded", { token: tAdmin });
  check("admin transactions status=Refunded filter", r.status === 200 && r.json.data.data.length === 0);

  r = await call("GET", "/api/admin/transactions?search=TXN-TEST", { token: tAdmin });
  check("admin transactions search by transactionId", r.status === 200 && r.json.data.data.length === 1);

  r = await call("GET", `/api/admin/transactions/${txnId}`, { token: tAdmin });
  check("admin transaction detail with booking + parties", r.status === 200 && r.json.data.booking && r.json.data.booking.id === String(booking.id) && r.json.data.customer && r.json.data.manager, JSON.stringify(r.json.data).slice(0, 300));

  r = await call("GET", `/api/admin/transactions/${txnId}`, { token: tCustomer });
  check("customer cannot use admin transaction route", r.status === 403);

  r = await call("GET", "/api/admin/transactions/summary", { token: tAdmin });
  check("admin transaction summary", r.status === 200 && r.json.data.totalRevenue === 1500 && r.json.data.counts.Paid === 1 && r.json.data.totalTransactions === 1, JSON.stringify(r.json.data));

  r = await call("GET", "/api/admin/awaiting-payment", { token: tAdmin });
  check("admin awaiting-payment list", r.status === 200 && r.json.data.total === 1 && r.json.data.data[0].paymentStatusLabel === "Awaiting Payment" && r.json.data.data[0].amountDue === 1500, JSON.stringify(r.json.data).slice(0, 300));

  // E. Categories
  r = await call("POST", "/api/admin/categories", { token: tAdmin, body: { name: "Popups", description: "Pop-up events" } });
  check("admin creates category under /api/admin", r.status === 201, JSON.stringify(r.json));
  const popupsCat = r.json.data;

  r = await call("PATCH", `/api/admin/categories/${popupsCat.id}`, { token: tAdmin, body: { name: "Pop-ups" } });
  check("admin updates category", r.status === 200 && r.json.data.name === "Pop-ups");

  r = await call("DELETE", `/api/admin/categories/${corporateCat.id}`, { token: tAdmin });
  check("delete category in use -> 409", r.status === 409, r.json.message);

  r = await call("DELETE", `/api/admin/categories/${popupsCat.id}`, { token: tAdmin });
  check("admin deletes unused category", r.status === 200);

  r = await call("POST", "/api/admin/categories", { token: tCustomer, body: { name: "Sneaky" } });
  check("customer cannot create category via admin route", r.status === 403);

  // Package delete: hard when no bookings, soft (archive) when bookings exist
  r = await call("DELETE", `/api/admin/packages/${pkg2.id}`, { token: tAdmin });
  check("admin hard-deletes package without bookings", r.status === 200 && r.json.data.softDeleted === false, r.json && r.json.message);

  r = await call("DELETE", `/api/admin/packages/${pkg.id}`, { token: tAdmin });
  check("admin soft-deletes (archives) package with bookings", r.status === 200 && r.json.data.softDeleted === true, r.json && r.json.message);

  r = await call("GET", `/api/admin/packages/${pkg.id}`, { token: tAdmin });
  check("admin can still view archived package", r.status === 200 && r.json.data.deleted === true);

  r = await call("GET", `/api/packages/${pkg.id}`);
  check("archived package hidden from public", r.status === 404);

  r = await call("DELETE", `/api/admin/packages/${pkg.id}`, { token: tAdmin });
  check("double delete -> 404", r.status === 404);

  /* --------------------------- Summary ---------------------------------- */
  const failed = results.filter((x) => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log("FAILED:");
    failed.forEach((f) => console.log(`  - ${f.name} ${f.extra}`));
  }

  api.close();
  jwksServer.close();
  await mongod.stop();
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
