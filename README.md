# TableTurn — Ordering & Kitchen Core (Release 1.0)

Multi-tenant ordering, Kitchen Display System (KDS), and real-time station coordination platform for **Kettle & Crumb Cafes LLP** (5 outlets: Koregaon Park, Baner, Kothrud, Viman Nagar, and Aundh).

---

## Project Overview & Goals

**TableTurn** streamlines high-volume cafe operations (~1,400 orders/day, up to 3 orders/min at Koregaon Park peak).

### Key Goals (Release 1.0)

- **Strict Multi-Tenant Isolation:** Every query is scoped by `companyId`. Requesting another tenant's resource returns `404 Not Found` (never `403`, avoiding ID existence leaks).
- **Server-Side Pricing Engine:** Authoritative calculation of modifiers, **Happy Hour** (Monday–Friday, 16:00–18:59, 20% off excluding Koregaon Park, locked at payment time), and **5% GST** (DL-001).
- **Allergen Safety:** High-contrast callouts for critical allergens (e.g., oat milk removing dairy) on KDS screens and 58 mm cup stickers.
- **Real-Time Sync + Offline Recovery:** Socket.io KDS tickets (`< 2s` latency) paired with HTTP catch-up recovery across flaky cafe Wi-Fi.
- **Atomic Sold-Out Controls:** Atomic item or modifier availability toggles per outlet to prevent overselling.
- **Idempotent Menu Ingestion:** Asynchronous import of `KC_ITEMS_MODIFIERS_10DEC.xlsx` (503 rows: 83 items + 420 modifiers) with zero duplicates and row-level audit logs (`LOADED`, `CORRECTED`, `SKIPPED`).
- **Immutable Day Close:** Aggregated per-outlet and group-wide closure reports with immutability locks.

### Out of Scope (Release 1.0)

Loyalty point programs, native guest mobile apps, direct payment gateway webhooks, automated GST portal invoicing, central bakery batch planning, and third-party aggregator integrations (Zomato, Swiggy).

---

## Tech Stack

| Layer                     | Technologies                                                                             |
| :------------------------ | :--------------------------------------------------------------------------------------- |
| **Frontend (**`web/`**)** | React 18, TypeScript, Vite                                                               |
| **Backend (**`api/`**)**  | Node.js 22, TypeScript, Express (Modular Monolith)                                       |
| **Database & ORM**        | PostgreSQL 16, Prisma ORM                                                                |
| **Real-Time**             | Socket.io (rooms scoped by `company:outlet:station`)                                     |
| **Queues & Workers**      | Redis 7, BullMQ                                                                          |
| **Validation & Security** | Zod, JWT, bcrypt, RBAC                                                                   |
| **Testing & Quality**     | Jest, Supertest, ESLint, Prettier, Husky, Commitlint                                     |
| **CI/CD & Security**      | GitHub Actions (Postgres 16 / Redis 7), CodeQL, Dependency Review, Gitleaks, `npm audit` |

---

## Getting Started

### 1. Clone the Repository

```bash
git clone <REPOSITORY_URL>
cd tableturn
```

### 2. Install DependenciesInstall dependencies for both the API and the web client:Bash# Backend

```bash
cd api
npm install
```

#### Frontend

```bash
cd ../web
npm install
```

### 3. Configure Environment Variables

Create a .env file inside api/ (and web/ if needed) with your local PostgreSQL 16, Redis 7, and JWT settings:Code snippetDATABASE_URL="postgresql://user:password@localhost:5432/tableturn"

```bash
REDIS_URL="redis://localhost:6379"
JWT_SECRET="replace-with-a-strong-secret"
PORT=3000
```

### 4. Run Migrations & Start the Project

Make sure PostgreSQL 16 and Redis 7 are running locally (or via Docker).Bash# In api/

```bash
# in api/
npx prisma generate
npx prisma migrate dev
# Start API + worker in dev mode
npm run dev
#### In a second terminal, in web/
npm run dev
```

### 5. Health Check & Tests

Health endpoint: GET /api/v1/health (independent DB and Redis checks with bounded timeouts).

Test suite: npm test (inside api/, running Jest + Supertest without --passWithNoTests).

## Folder Structure (api/src/)

The backend is organized by business domain rather than file type:

```text
├── config/                    # Env validation (Zod), DB pool, Redis client
├── middleware/                # JWT auth guard, tenantScope (companyId), errorHandler
├── modules/
│   ├── auth/                  # Login, password hashing (bcrypt), role checks
│   ├── orgs/                  # Companies, outlets, stations, staff
│   ├── menu/                  # Items, variants, shared ChoiceGroups, timed rules
│   ├── orders/                # Server-side pricing engine, order creation, status FSM
│   ├── kitchen/               # FIFO tickets, ready transitions, Socket.io emitter
│   ├── inventory/             # Atomic sold-out toggles (item or modifier per outlet)
│   ├── reports/               # Day-close aggregation and immutability lock
│   └── imports/               # Upload endpoint and BullMQ job producer
├── workers/
│   └── menuImport.worker.ts   # BullMQ consumer for 503-row XLSX ingestion
├── app.ts                     # Express app setup (exported separately for Supertest)
└── server.ts                  # HTTP + Socket.io server startup
```

> Why separate app.ts and server.ts? Exporting app without calling app.listen() lets Supertest run HTTP integration tests immediately without port collisions.

## Software Architecture & System Design

TableTurn uses a Modular Monolith + Background Worker + Real-Time WebSocket architecture.
+---------------------------------------------------------------------------------+
| CLIENT LAYER (React 18 + Vite — web/) |
| Counter POS | Table-QR (KP/VMN) | Bar KDS (15" Touch) | Kitchen Tablet | Admin |
+---------------------------------------------------------------------------------+
| ^
HTTPS | JSON | Socket.io WebSocket
v | (company:outlet:station)
+---------------------------------------------------------------------------------+
| API GATEWAY & DOMAIN MODULES (Node.js 22 + TypeScript + Express — api/) |
| [auth] [orgs] [menu] [orders] [kitchen] [inventory] [reports] [imports] |
| _Tenant Scoping Middleware (companyId from JWT) |
|_ RBAC: ADMIN | MANAGER | CASHIER | BAR_STATION | KITCHEN_STATION | VIEWER |
+---------------------------------------------------------------------------------+
| |
Prisma | Read/Write BullMQ | Enqueue Jobs
v v
+----------------------------------+ +----------------------------------------+
| PERSISTENCE LAYER | | WORKER RUNTIME |
| PostgreSQL 16 | | BullMQ + Redis 7 |
| _Multi-tenant foreign keys | |_ Async XLSX menu import |
| _Row-level companyId isolation | |_ Aggregated day-close analytics |
+----------------------------------+ +----------------------------------------+

## Request Lifecycle

1. Auth Middleware: Verifies the JWT and attaches { userId, companyId, outletId, role } to req.user.
2. Tenant Scope: Every service receives companyId from req.user (never from req.body or query params).
3. Validation (Zod): Strictly parses payloads before touching the database.
4. Domain Service: Executes business logic and Prisma queries inside $transaction when mutating multiple tables.
5. Side Effects: Emits a Socket.io event to a scoped room (company:{cId}:outlet:{oId}:station:{s}) or enqueues a BullMQ job.

## Design Patterns

- Tenant-Scoped Service / Repository: Enforces companyId on every query; returns 404 outside the tenant scope.
- Strategy Pattern (Pricing): Pure server-side functions for Happy Hour, modifier deltas, and 5% GST.
- State Machine (Orders & Tickets): Enforces legal transitions (WAITING -> IN_PROGRESS -> READY); rejects invalid jumps or unapproved cancellations.
- Idempotency (Menu Import): Prisma upsert keyed on [companyId, normalizedCode] so re-running imports yields identical state.
- Offline Recovery (KDS): Persists Order and KitchenTicket rows in PostgreSQL before emitting ticket:created; clients call GET /api/v1/kitchen/tickets on reconnect to recover missed tickets.

### Fixed Endpoints (Test Contract)

**Do not rename these routes:**

- POST /api/v1/auth/login
- GET /api/v1/outlets/{id}/menu
- POST /api/v1/orders
- GET /api/v1/kitchen/tickets
- POST /api/v1/imports/menu
- GET /api/v1/reports/day
- GET /api/v1/health
