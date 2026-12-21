# CaterPro Server

Backend API for **CaterPro – Catering Service Management Platform**. Express.js + MongoDB, deployed serverless (Vercel-ready).

**Live URL:** `https://caterpro-server.vercel.app` *(placeholder — replace with your deployment)*

> Authentication is handled by **Better Auth in the Next.js client app** (same MongoDB database, JWT plugin). This server never issues tokens — it only **verifies** the Better Auth JWT via the client's JWKS endpoint (`CLIENT_URL/api/auth/jwks`) using [`jose`](https://github.com/panva/jose). Role and status are always **re-checked against the database** on every request, so deactivated users are blocked immediately.

## Purpose

Provides the complete API for the CaterPro platform: public package discovery, manager package management, booking lifecycle, pay-after-service payments, admin user management, analytics, reviews, an AI catering assistant, and contact/newsletter endpoints.

## Key Features

- **JWT verification only** — `createRemoteJWKSet` + `jwtVerify` with issuer/audience checks, JWKS cached
- **Role-based access control** — `admin` / `manager` / `customer`, enforced in middleware *and* in every query
- **Never trust the client** — prices, totals, roles, statuses and payment state are always computed/validated server-side
- **Bookings** — server-side `totalAmount = pricePerPerson × guestCount`, package snapshot at booking time, strict status flow (`Pending → Confirmed → Preparation → In Progress → Completed`), soft-delete-safe packages
- **Payments (pay after service)** — Stripe Checkout sessions only for `Completed` bookings, amount recomputed from DB, webhook (raw-body signature) + `verify-session`, unique `transactionId`, no endpoint can manually mark Paid
- **Analytics** — MongoDB aggregation pipelines per role
- **Admin API** — complete `/api/admin/*` module (stats, analytics, managers, customers, packages, categories, bookings flag/resolve/fraud-cancel, transactions + summary + awaiting-payment) with **last-admin lockout protection** and immediate deactivation (packages of deactivated managers are hidden from public listings)
- **AI assistant** — Gemini grounded strictly in real published packages + FAQ, rate-limited, key server-side
- **Production ready** — CORS from `CLIENT_URL`, helmet, morgan, cached serverless Mongo connection, health route, global 404, central error handler `{ success, message, data | errors }`, zod validation on every write route

## Tech Stack / npm Packages

| Package | Purpose |
| --- | --- |
| `express` (v5) | HTTP server |
| `mongodb` | Native driver, same DB as Better Auth |
| `jose` | Verify Better Auth JWT via JWKS |
| `zod` | Input validation on every write route |
| `cors`, `helmet`, `morgan` | Security & logging |
| `stripe` | Checkout sessions + webhook verification |
| `@google/genai` | Gemini AI assistant |
| `express-rate-limit` | AI & contact rate limiting |
| `dotenv` | Environment variables |
| `nodemon`, `mongodb-memory-server` | Dev server & integration tests |

## Environment Variables

Copy `.env.example` to `.env` and fill it in. **Never commit `.env`.**

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | yes | Server port (default `5000`) |
| `MONGODB_URI` | yes | MongoDB connection string (same DB as Better Auth) |
| `DB_NAME` | yes | Database name |
| `CLIENT_URL` | yes | Next.js app origin — used for **CORS** and the **JWKS** endpoint |
| `BETTER_AUTH_JWT_ISSUER` | yes | Expected JWT `iss` |
| `BETTER_AUTH_JWT_AUDIENCE` | yes | Expected JWT `aud` |
| `GEMINI_API_KEY` | for AI | Google Gemini key (server-side only) |
| `GEMINI_MODEL` | no | Defaults to `gemini-2.0-flash` |
| `STRIPE_SECRET_KEY` | for payments | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | for payments | Stripe webhook signing secret |
| `STRIPE_CURRENCY` | no | Defaults to `usd` |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | no | First admin created by `npm run seed` |

## Scripts

```bash
npm run dev        # nodemon local server
npm start          # node index.js
npm run dev:test   # server against an in-memory MongoDB (port 27017)
npm run seed       # seed first admin + default categories + demo packages (idempotent)
npm run test:flows # end-to-end smoke test (157 checks)
```

## API Endpoints

Legend: **Public** = no auth · **Auth** = any valid JWT · Roles in brackets.

### Health
| Method | Path | Role |
| --- | --- | --- |
| GET | `/` | Public (health) |
| GET | `/api/health` | Public (db ping) |

### Categories
| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/categories` | Public |
| GET | `/api/categories/:id` | Public |
| POST | `/api/categories` | admin |
| PATCH | `/api/categories/:id` | admin |
| DELETE | `/api/categories/:id` | admin |

### Packages
| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/packages` | Public — `search` (case-insensitive), `category` (id or name), `minPrice`, `maxPrice`, `sort=price_asc\|price_desc\|newest\|oldest`, `page`, `limit` → `{ data, total, page, totalPages }` |
| GET | `/api/packages/featured` | Public |
| GET | `/api/packages/:id` | Public (optional auth) — includes manager business info |
| GET | `/api/packages/mine` | manager, admin |
| GET | `/api/packages/admin` | admin — all packages incl. hidden/archived |
| POST | `/api/packages` | manager, admin |
| PATCH | `/api/packages/:id` | owner manager, admin |
| DELETE | `/api/packages/:id` | owner manager, admin — soft delete (archive) when bookings exist |

### Bookings
| Method | Path | Role |
| --- | --- | --- |
| POST | `/api/bookings` | customer — total calculated server-side; `eventDate` must be future; `guestCount ≥ minGuests` |
| GET | `/api/bookings` | Auth — customer=own, manager=own packages, admin=all (`search`, `status`, `paymentStatus`, `managerId`, `eventDate`, `page`, `limit`) |
| GET | `/api/bookings/events` | manager, admin — active event pipeline |
| GET | `/api/bookings/:id` | owner (customer/owning manager/admin) |
| PATCH | `/api/bookings/:id/status` | see status flow below |
| POST | `/api/bookings/:id/report` | admin — flag a booking |

**Status flow:** `Pending → Confirmed | Rejected` (manager) · `Pending → Cancelled` (customer) · `Confirmed → Preparation → In Progress → Completed` (manager, strictly sequential — no skips, no backwards).

### Notifications
| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/notifications` | Auth — own only (`unreadOnly`, `page`, `limit`) |
| PATCH | `/api/notifications/:id/read` | Auth — own only |
| PATCH | `/api/notifications/read-all` | Auth |

Created on: booking accept/reject, every status change, payment success.

### Payments (pay after service completion)
| Method | Path | Role |
| --- | --- | --- |
| POST | `/api/payments/create-session` | customer (booking owner, `status === Completed`, not yet Paid) — amount recomputed from DB, unique `transactionId`, duplicate/parallel payments blocked |
| POST | `/api/payments/verify-session` | customer — server-side Stripe session check; settles only if actually paid |
| POST | `/api/payments/webhook` | Stripe (raw body + signature verification) |
| GET | `/api/payments` | customer=own, manager=own bookings, admin=all (`status`, `bookingId`, `search`, `page`, `limit`) |
| GET | `/api/payments/:id` | scoped by role |

> There is **no endpoint** that lets anyone manually set `Paid`. Booking `paymentStatus` flips only after webhook/session verification. `paymentStatus` renders as **"Awaiting Payment"** when `status === Completed`.

### Users / Admin / Profile
| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/users/profile` | Auth |
| PATCH | `/api/users/profile` | Auth — name, image, phone; managers also businessInfo. **role/status are stripped and can never be self-changed** |
| GET | `/api/users/managers` | admin (`search`, `status`, `page`, `limit`) |
| POST | `/api/users/managers` | admin — promote existing user or authorize a new manager |
| GET | `/api/users/managers/:id` | admin — detail incl. packages + bookings |
| GET | `/api/users/customers` | admin — search by name/email |
| PATCH | `/api/users/:id/role` | admin — customer/manager/admin (**never your own role**; last-admin protected) |
| PATCH | `/api/users/:id/status` | admin — active/inactive (**never yourself**; last-admin protected) |

### Admin API (`/api/admin/*`)

Every route: `verifyJWT` (fresh DB status re-check) → `requireRole("admin")` → zod validation on writes → `{ success, message, data }`. Lists are paginated (`{ data, total, page, totalPages }`).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/admin/stats` | Platform totals: customers, managers, packages, bookings, completed events, revenue (sum of Paid transactions) |
| GET | `/api/admin/analytics` | Monthly revenue last 12 months (**zero-filled**), booking status distribution, top-5 popular packages, bookings per manager, completed-awaiting-payment `{ count, data }` |
| GET | `/api/admin/managers` | List managers — `search` (name/email), `status`, `page`, `limit` |
| POST | `/api/admin/managers` | Create a manager (Better Auth credential if `password` given) or promote an existing user by email → 409 on duplicate active manager |
| GET | `/api/admin/managers/:id` | Manager detail: profile + packages + bookings + **revenue** |
| PATCH | `/api/admin/managers/:id/status` | `{ status: "active" \| "inactive" }` — deactivating **hides their packages from public listings** (restored on reactivate); admin cannot deactivate self |
| GET | `/api/admin/customers` | List customers — `search`, `status`, `page`, `limit` |
| GET | `/api/admin/customers/:id` | Customer detail + booking summary (`total`, `byStatus`, `totalSpent`) + recent bookings |
| PATCH | `/api/admin/users/:id/role` | `{ role: "admin" \| "manager" \| "customer" }` — **cannot change your own role**; demoting the last active admin → 409 |
| GET | `/api/admin/packages` | All packages (incl. hidden/archived) — `search`, `category`, `managerId`, `visibility`, `page`, `limit` |
| GET | `/api/admin/packages/:id` | Full package detail incl. menu items (admins can view archived) |
| PATCH | `/api/admin/packages/:id` | Update package info (shared manager schema) |
| PATCH | `/api/admin/packages/:id/visibility` | `{ visibility: "published" \| "hidden" }` |
| PATCH | `/api/admin/packages/:id/featured` | `{ isFeatured: boolean }` |
| DELETE | `/api/admin/packages/:id` | Hard delete when no bookings; **soft delete (archive)** when bookings exist so history stays intact |
| GET | `/api/admin/categories` | Categories (writes share `/api/admin/categories` CRUD) |
| POST | `/api/admin/categories` | Create — unique name → 409 |
| PATCH | `/api/admin/categories/:id` | Update name/description/image/icon |
| DELETE | `/api/admin/categories/:id` | **409 when packages still use it** |
| GET | `/api/admin/bookings` | Bookings — `search` (customer name/email), `managerId`, `customerId`, `eventDate` or `eventDateFrom`/`eventDateTo` range, `paymentStatus`, `status`, `flagged`, `page`, `limit` |
| GET | `/api/admin/bookings/:id` | Complete detail: booking + customer + manager + transactions |
| PATCH | `/api/admin/bookings/:id/flag` | `{ flagged: true, reason }` — mark fraudulent/needs review |
| PATCH | `/api/admin/bookings/:id/resolve` | `{ note? }` — clear a flag (history kept) |
| PATCH | `/api/admin/bookings/:id/cancel` | `{ reason }` — cancel a **fraudulent Pending/Confirmed** booking (409 otherwise). Admin can **never** mark a booking Paid |
| GET | `/api/admin/transactions` | Transactions — `status` (`Paid`\|`Pending`\|`Failed`\|`Refunded`), `search` (transactionId/customer), `customerId`, `managerId`, paginated; rows include customer, manager, amount, method, status |
| GET | `/api/admin/transactions/summary` | `{ totalRevenue, totalTransactions, counts: { Paid, Pending, Failed, Refunded } }` |
| GET | `/api/admin/transactions/:id` | Full detail incl. booking, customer, manager |
| GET | `/api/admin/awaiting-payment` | Completed bookings with unpaid balance — paginated `{ data, total, page, totalPages }` with `amountDue` |

### Analytics
| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/analytics` | Auth — response shaped by role (admin/manager/customer dashboards, aggregation pipelines) |

### Reviews
| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/reviews` | Public testimonials |
| GET | `/api/reviews/package/:id` | Public — per package + `averageRating` |
| GET | `/api/reviews/mine` | customer |
| POST | `/api/reviews` | customer — own **Completed** booking only, one review per booking |

### AI Assistant
| Method | Path | Role |
| --- | --- | --- |
| POST | `/api/ai/chat` | Public — `{ messages: [{ role: "user"\|"assistant", content }] }`; grounded in real published packages; rate-limited (20 req / 5 min / IP) |

### Contact
| Method | Path | Role |
| --- | --- | --- |
| POST | `/api/contact` | Public — name, email, subject?, message (rate-limited) |
| POST | `/api/contact/newsletter` | Public — email (409 on duplicate) |

### Response shape

```jsonc
// success
{ "success": true, "message": "Packages fetched", "data": { /* ... */ } }
// failure
{ "success": false, "message": "Validation failed", "errors": [{ "field": "email", "message": "..." }] }
```

Status codes used: `400` validation · `401` unauthenticated · `403` forbidden/inactive · `404` not found · `409` conflict · `502/503` upstream not configured.

## Project Structure

```
src/
  config/          env.js, db.js (cached serverless connection)
  middlewares/     verifyJWT, requireRole, ownership, validate (zod), errorHandler
  modules/
    categories/ packages/ bookings/ payments/ users/
    reviews/ notifications/ analytics/ ai/ contact/ admin/
      └ routes.js · controller.js · service.js (+ schemas.js)
  utils/           AppError, responses, ensureIndexes
  seed/            seed.js (npm run seed)
  app.js           express app factory (exported for Vercel)
scripts/           dev-server.js (in-memory mongo), test-flows.js
api/index.js       Vercel entrypoint (vercel.json routes all traffic here)
```

## Database

Collections: `user` (Better Auth + `role`, `status`, `phone`, `businessInfo`), `categories`, `packages`, `bookings`, `payments`, `notifications`, `reviews`, `contacts`, `newsletter`.

Indexes (created idempotently at startup): text/regex support on package name, `categoryId`, `pricePerPerson`, `managerId`, `visibility`; bookings by customer/manager/status/paymentStatus/eventDate/packageId + `{ status, paymentStatus }` (admin filters, awaiting-payment) + `flagged`; payments by `customerId`/`managerId`/`status` + `{ status, paidAt }` (monthly revenue window); users by `{ role, status }` / `{ role, createdAt }` (paginated admin lists); **unique `transactionId`**; **unique sparse `activeBookingKey`** (one live payment per booking); **unique `bookingId` on reviews**; unique category name & newsletter email.

## Testing

```bash
npm run test:flows
```

Boots an in-memory MongoDB + a mock Better Auth JWKS server, signs real RS256 JWTs, and runs 157 assertions across auth, RBAC, ownership isolation, booking totals/status flow, payment guards, admin management, analytics, reviews, notifications, contact, AI validation — plus the full **admin API** (auth matrix: admin 200 / manager 403 / customer 403 / no token 401, self-lockout guards, manager deactivation hiding packages, flag/resolve/fraud-cancel, transaction summary and awaiting-payment).

Manual `curl` smoke checks against a live server confirm the same guarantees: admin token → 200, manager/customer token → 403, no token → 401, and a deactivated manager is blocked immediately (until reactivated).
