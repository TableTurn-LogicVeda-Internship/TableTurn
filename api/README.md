# TableTurn API (`api/`)

Backend service for **TableTurn** (Node.js 22, TypeScript, Express, Prisma ORM, PostgreSQL, and Redis). Built for multi-tenant cafe operations, bounded health checks, and integration testing.

---

## Quick Start (Fresh `git clone`)

### 1. Prerequisites

- **Node.js 22+** and **npm**
- **PostgreSQL** (local service or Docker)
- **Redis** (local service or Docker)

### 2. Install Dependencies

```bash
cd api
npm ci
```

### 3. Configure Environment Variables

Copy the team's template (never commit real secrets) and set your local values:

```bash
cp .env.example .env
# Edit DATABASE_URL, REDIS_URL, and PORT in api/.env
DATABASE_URL="postgresql://user:password@localhost:5432/tableturn_dev"
REDIS_URL="redis://localhost:6379"
PORT=5000
```

> Note: Keep real CI/CD credentials in GitHub Actions Secrets, and document placeholders in .env.example.

### 4. Generate Client, Migrate & Run

```bash
npx prisma generate
npx prisma migrate dev
npm run dev
```

#### For a production-like build

```bash
npm run build
npm start
```

## Scripts & Verification

| Command               | Purpose                                                                    |
| :-------------------- | :------------------------------------------------------------------------- |
| `npm run dev`         | Starts API in watch mode using `tsx`                                       |
| `npx prisma generate` | Generates Prisma Client from `prisma/schema.prisma` and `prisma.config.ts` |
| `npm run build`       | Compiles TypeScript (`tsc`) into `dist/`                                   |
| `npm test`            | Runs Jest integration suite (`jest --runInBand`)                           |
| `npm start`           | Runs compiled output (`node dist/server.js`)                               |

## How It Works Under the Hood

### Prisma 7 + PostgreSQL Driver Adapter

- `src/lib/prisma.ts` initializes `PrismaClient` using `@prisma/adapter-pg` and `DATABASE_URL`.
- Always run `npx prisma generate` before `npm run build` (and in Docker builds after copying `prisma/` and `prisma.config.ts`).

### Health Checks & Rate Limiting

- Health endpoints (`GET /health` and `GET /api/v1/health`) are guarded with `express-rate-limit`.
- PostgreSQL health checks use a bounded timeout and safe client release/error cleanup so hung or reset connections do not poison the pool.
- Redis readiness is verified independently before reporting a healthy `200` response.

### Testing Strategy (Jest + Supertest)

- Keep Express `app` exportable separately from `listen()` so Supertest can exercise routes without port conflicts.
- Run `npm test` with `--runInBand` when tests share database or Redis state.

## Project Layout (api/)

```text
api/
├── prisma/
│   └── schema.prisma       # Multi-tenant models (Company, Outlet, Station, Staff)
├── src/
│   ├── lib/
│   │   └── prisma.ts         # PrismaClient + PrismaPg adapter
│   └── server.ts           # Express app, rate-limited health checks, startup
├── test/
│   └── *.test.ts           # Jest + Supertest integration tests
├── Dockerfile              # Multi-step build including prisma/ and prisma.config.ts
├── jest.config.js          # ts-jest Node configuration
├── prisma.config.ts        # Prisma CLI configuration
└── package.json
```

## Troubleshooting for Reviewers & Clients

- TS2305 on PrismaClient: Run npx prisma generate so generated types exist before tsc.

- Health returns 503 locally: Confirm PostgreSQL and Redis are reachable at DATABASE_URL and REDIS_URL.

- Docker build fails during prisma generate: Verify Dockerfile copies prisma/ and prisma.config.ts prior to npm run build.
