# Free Concert Tickets — API Design Document

**Version:** 1.0.0
**Date:** 2026-03-11
**Stack:** NestJS 11 · TypeScript 5 · TypeORM · PostgreSQL 16 · Docker Compose · pnpm

---

## Table of Contents

1. [System Architecture Overview](#1-system-architecture-overview)
2. [Database Schema](#2-database-schema)
3. [API Endpoints](#3-api-endpoints)
4. [Project Folder Structure](#4-project-folder-structure)
5. [Docker & Infrastructure Setup](#5-docker--infrastructure-setup)
6. [Key Business Rules and Constraints](#6-key-business-rules-and-constraints)
7. [Migration Strategy](#7-migration-strategy)

---

## 1. System Architecture Overview

```
┌──────────────────────────────────────────────────────────────────┐
│                        Client Layer                              │
│         Admin Client (CLI / Postman)   User Client (App / Web)  │
└────────────────────────┬─────────────────────────┬──────────────┘
                         │ HTTP/REST                │ HTTP/REST
                         ▼                         ▼
┌──────────────────────────────────────────────────────────────────┐
│                    NestJS Application (Port 3000)                │
│                                                                  │
│  ┌─────────────┐  ┌─────────────────────┐  ┌─────────────────┐  │
│  │  Auth Guard │  │  Request Validation │  │  Role Guard     │  │
│  │  (API Key)  │  │  (class-validator)  │  │  (Admin/User)   │  │
│  └─────────────┘  └─────────────────────┘  └─────────────────┘  │
│                                                                  │
│  ┌────────────────────────┐  ┌──────────────────────────────┐   │
│  │   Admin Module         │  │   Concerts Module            │   │
│  │   /admin/concerts      │  │   /concerts                  │   │
│  │   /admin/reservations  │  │   /reservations              │   │
│  └────────────────────────┘  └──────────────────────────────┘   │
│                                                                  │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                   TypeORM Data Layer                     │   │
│  │  ConcertRepository  ReservationRepository  UserRepo      │   │
│  └──────────────────────────────────────────────────────────┘   │
└──────────────────────────────┬───────────────────────────────────┘
                               │ TCP (pg driver)
                               ▼
┌──────────────────────────────────────────────────────────────────┐
│                  PostgreSQL 16 (Docker container)                │
│                  Database: free_ticket                           │
│                  Port: 5432                                      │
└──────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Layer | Technology | Responsibility |
|---|---|---|
| HTTP Transport | NestJS + Express | Route matching, middleware, guards |
| Validation | class-validator + class-transformer | DTO validation on all incoming payloads |
| Business Logic | NestJS Services | Seat availability checks, reservation rules |
| Data Access | TypeORM Repositories | All DB reads/writes, transactions |
| Database | PostgreSQL 16 | Persistent storage, unique constraints, row locking |
| Migrations | TypeORM CLI | Schema versioning and evolution |
| Auth | API-Key header (`X-Api-Key`) | Separates admin and user identity |
| Containerisation | Docker Compose | Local dev + production parity |

### Authentication Strategy

For simplicity this API uses **API-key-based authentication** rather than full JWT/OAuth. Two key roles exist:

- **Admin** — identified by the `X-Admin-Key` header matching `ADMIN_API_KEY` env variable.
- **User** — identified by the `X-User-Id` header (a UUID). In a real system this would be a JWT sub claim, but for this API the user ID is passed directly to keep scope focused on the concert domain.

---

## 2. Database Schema

### Entity Relationship Diagram

```
┌─────────────┐         ┌──────────────────┐         ┌─────────────────┐
│    users    │         │   reservations   │         │    concerts     │
├─────────────┤         ├──────────────────┤         ├─────────────────┤
│ id (PK)     │◄────────│ user_id (FK)     │────────►│ id (PK)         │
│ name        │  1    * │ id (PK)          │ *    1  │ name            │
│ email       │         │ concert_id (FK)  │         │ description     │
│ role        │         │ status           │         │ total_seats     │
│ created_at  │         │ reserved_at      │         │ reserved_seats  │
│ updated_at  │         │ cancelled_at     │         │ created_at      │
└─────────────┘         └──────────────────┘         │ updated_at      │
                                                      │ deleted_at      │
                                                      └─────────────────┘
```

### Table: `users`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, DEFAULT gen_random_uuid() | |
| `name` | `varchar(255)` | NOT NULL | |
| `email` | `varchar(255)` | NOT NULL, UNIQUE | |
| `role` | `enum('admin','user')` | NOT NULL, DEFAULT 'user' | |
| `created_at` | `timestamptz` | NOT NULL, DEFAULT now() | |
| `updated_at` | `timestamptz` | NOT NULL, DEFAULT now() | |

### Table: `concerts`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, DEFAULT gen_random_uuid() | |
| `name` | `varchar(255)` | NOT NULL | |
| `description` | `text` | NULLABLE | |
| `total_seats` | `integer` | NOT NULL, CHECK (> 0) | Set at creation, immutable |
| `reserved_seats` | `integer` | NOT NULL, DEFAULT 0, CHECK (>= 0) | Incremented/decremented atomically |
| `created_at` | `timestamptz` | NOT NULL, DEFAULT now() | |
| `updated_at` | `timestamptz` | NOT NULL, DEFAULT now() | |
| `deleted_at` | `timestamptz` | NULLABLE | Soft-delete for admin delete operation |

**Computed field (derived at query time, not stored):**
- `available_seats = total_seats - reserved_seats`
- `is_fully_booked = (reserved_seats >= total_seats)`

### Table: `reservations`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, DEFAULT gen_random_uuid() | |
| `user_id` | `uuid` | NOT NULL, FK → users.id | |
| `concert_id` | `uuid` | NOT NULL, FK → concerts.id | |
| `status` | `enum('active','cancelled')` | NOT NULL, DEFAULT 'active' | |
| `reserved_at` | `timestamptz` | NOT NULL, DEFAULT now() | |
| `cancelled_at` | `timestamptz` | NULLABLE | Set when status → cancelled |

**Indexes & Unique Constraints:**

| Name | Columns | Type | Purpose |
|---|---|---|---|
| `uq_reservation_user_concert` | `(user_id, concert_id)` WHERE `status='active'` | UNIQUE partial index | One active reservation per user per concert |
| `idx_reservations_user_id` | `user_id` | BTREE | Fast user history lookups |
| `idx_reservations_concert_id` | `concert_id` | BTREE | Fast concert reservation lookups |
| `idx_concerts_deleted_at` | `deleted_at` | BTREE | Efficient soft-delete filtering |

---

## 3. API Endpoints

### Base URL

```
http://localhost:3000/api/v1
```

### Auth Headers

| Header | Required By | Value |
|---|---|---|
| `X-Admin-Key` | Admin endpoints | Value of `ADMIN_API_KEY` env var |
| `X-User-Id` | User endpoints | UUID of the acting user |

---

### 3.1 Endpoint Summary Table

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/admin/concerts` | X-Admin-Key | Create a concert |
| `DELETE` | `/api/v1/admin/concerts/:id` | X-Admin-Key | Delete (soft) a concert |
| `GET` | `/api/v1/admin/reservations` | X-Admin-Key | View all reservation history |
| `GET` | `/api/v1/concerts` | X-User-Id | List all concerts (incl. fully booked) |
| `GET` | `/api/v1/concerts/:id` | X-User-Id | Get concert details |
| `POST` | `/api/v1/reservations` | X-User-Id | Reserve a seat |
| `DELETE` | `/api/v1/reservations/:id` | X-User-Id | Cancel a reservation |
| `GET` | `/api/v1/reservations` | X-User-Id | View own reservation history |

---

### 3.2 Admin Endpoints — Concerts

#### `POST /admin/concerts` — Create a concert

**Request Body:**
```json
{
  "name": "Rock Under the Stars",
  "description": "An outdoor rock concert featuring local bands.",
  "totalSeats": 200
}
```

**Response `201 Created`:**
```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "name": "Rock Under the Stars",
  "description": "An outdoor rock concert featuring local bands.",
  "totalSeats": 200,
  "reservedSeats": 0,
  "availableSeats": 200,
  "isFullyBooked": false,
  "createdAt": "2026-03-11T08:00:00.000Z",
  "updatedAt": "2026-03-11T08:00:00.000Z"
}
```

**Errors:**
- `400 Bad Request` — validation failure (missing name, totalSeats <= 0)
- `401 Unauthorized` — missing or invalid admin key

---

#### `DELETE /admin/concerts/:id` — Delete a concert (soft delete)

**Response `200 OK`:**
```json
{
  "message": "Concert deleted successfully.",
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
}
```

**Business behaviour:** All active reservations for this concert are also cancelled atomically. `reserved_seats` is decremented accordingly.

**Errors:**
- `401 Unauthorized`
- `404 Not Found` — concert does not exist or already deleted

---

#### `GET /admin/reservations` — View all users' reservation history

**Query Parameters:**

| Param | Type | Required | Description |
|---|---|---|---|
| `concertId` | uuid | No | Filter by concert |
| `userId` | uuid | No | Filter by user |
| `status` | `active` \| `cancelled` | No | Filter by reservation status |
| `page` | integer | No | Page number, default 1 |
| `limit` | integer | No | Page size, default 20, max 100 |

**Response `200 OK`:**
```json
{
  "data": [
    {
      "id": "res-uuid-1",
      "user": {
        "id": "user-uuid-1",
        "name": "Jane Doe",
        "email": "jane@example.com"
      },
      "concert": {
        "id": "concert-uuid-1",
        "name": "Rock Under the Stars"
      },
      "status": "active",
      "reservedAt": "2026-03-11T09:00:00.000Z",
      "cancelledAt": null
    }
  ],
  "meta": {
    "total": 42,
    "page": 1,
    "limit": 20,
    "totalPages": 3
  }
}
```

---

### 3.3 User Endpoints — Concerts

#### `GET /concerts` — List all concerts

**Query Parameters:**

| Param | Type | Required | Description |
|---|---|---|---|
| `page` | integer | No | Page number, default 1 |
| `limit` | integer | No | Page size, default 20, max 100 |

**Response `200 OK`:**
```json
{
  "data": [
    {
      "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      "name": "Rock Under the Stars",
      "description": "An outdoor rock concert featuring local bands.",
      "totalSeats": 200,
      "reservedSeats": 198,
      "availableSeats": 2,
      "isFullyBooked": false
    },
    {
      "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
      "name": "Jazz in the Park",
      "description": "Smooth jazz evening.",
      "totalSeats": 50,
      "reservedSeats": 50,
      "availableSeats": 0,
      "isFullyBooked": true
    }
  ],
  "meta": {
    "total": 2,
    "page": 1,
    "limit": 20,
    "totalPages": 1
  }
}
```

**Notes:**
- Fully booked concerts are **included** — callers check `isFullyBooked`.
- Soft-deleted concerts are **excluded**.

---

#### `GET /concerts/:id` — Get a single concert

**Response `200 OK`:**
```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "name": "Rock Under the Stars",
  "description": "An outdoor rock concert featuring local bands.",
  "totalSeats": 200,
  "reservedSeats": 198,
  "availableSeats": 2,
  "isFullyBooked": false
}
```

**Errors:** `404 Not Found`

---

### 3.4 User Endpoints — Reservations

#### `POST /reservations` — Reserve a seat

**Request Body:**
```json
{
  "concertId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
}
```

**Response `201 Created`:**
```json
{
  "id": "res-uuid-new",
  "userId": "user-uuid-1",
  "concert": {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "name": "Rock Under the Stars"
  },
  "status": "active",
  "reservedAt": "2026-03-11T10:00:00.000Z",
  "cancelledAt": null
}
```

**Errors:**
- `400 Bad Request` — missing concertId
- `401 Unauthorized` — missing X-User-Id
- `404 Not Found` — concert not found
- `409 Conflict` — user already has an active reservation for this concert
- `422 Unprocessable Entity` — concert is fully booked

---

#### `DELETE /reservations/:id` — Cancel a reservation

**Response `200 OK`:**
```json
{
  "id": "res-uuid-1",
  "status": "cancelled",
  "cancelledAt": "2026-03-11T11:00:00.000Z",
  "message": "Reservation cancelled successfully."
}
```

**Business behaviour:** Decrements `concerts.reserved_seats` atomically inside a transaction.

**Errors:**
- `401 Unauthorized`
- `403 Forbidden` — reservation does not belong to the requesting user
- `404 Not Found` — reservation not found
- `409 Conflict` — reservation is already cancelled

---

#### `GET /reservations` — View own reservation history

**Query Parameters:**

| Param | Type | Required | Description |
|---|---|---|---|
| `status` | `active` \| `cancelled` | No | Filter by status |
| `page` | integer | No | Default 1 |
| `limit` | integer | No | Default 20, max 100 |

**Response `200 OK`:**
```json
{
  "data": [
    {
      "id": "res-uuid-1",
      "concert": {
        "id": "concert-uuid-1",
        "name": "Rock Under the Stars"
      },
      "status": "active",
      "reservedAt": "2026-03-11T10:00:00.000Z",
      "cancelledAt": null
    },
    {
      "id": "res-uuid-2",
      "concert": {
        "id": "concert-uuid-2",
        "name": "Jazz in the Park"
      },
      "status": "cancelled",
      "reservedAt": "2026-03-10T15:00:00.000Z",
      "cancelledAt": "2026-03-10T20:00:00.000Z"
    }
  ],
  "meta": {
    "total": 2,
    "page": 1,
    "limit": 20,
    "totalPages": 1
  }
}
```

---

## 4. Project Folder Structure

```
free-ticket/
├── doc/
│   └── DESIGN.md                       # This document
├── docker/
│   └── postgres/
│       └── init.sql                    # Enable pgcrypto extension
├── src/
│   ├── main.ts                         # Bootstrap: global pipes, prefix, Swagger
│   ├── app.module.ts                   # Root module: TypeORM, ConfigModule wiring
│   │
│   ├── config/
│   │   └── database.config.ts          # TypeORM DataSource factory (reads env)
│   │
│   ├── common/
│   │   ├── guards/
│   │   │   ├── admin.guard.ts          # Validates X-Admin-Key header
│   │   │   └── user.guard.ts           # Validates X-User-Id header (UUID check)
│   │   ├── decorators/
│   │   │   └── current-user.decorator.ts  # @CurrentUserId() param decorator
│   │   ├── dto/
│   │   │   └── pagination.dto.ts       # Shared page/limit query DTO
│   │   ├── interceptors/
│   │   │   └── transform.interceptor.ts   # Wrap responses in { data, meta }
│   │   └── filters/
│   │       └── http-exception.filter.ts   # Uniform error shape
│   │
│   ├── concerts/
│   │   ├── concerts.module.ts
│   │   ├── concerts.controller.ts      # GET /concerts, GET /concerts/:id
│   │   ├── concerts.service.ts
│   │   ├── concerts.repository.ts
│   │   ├── entities/
│   │   │   └── concert.entity.ts
│   │   └── dto/
│   │       ├── create-concert.dto.ts
│   │       └── concert-response.dto.ts
│   │
│   ├── reservations/
│   │   ├── reservations.module.ts
│   │   ├── reservations.controller.ts  # POST/DELETE/GET /reservations
│   │   ├── reservations.service.ts     # Core seat-locking logic
│   │   ├── reservations.repository.ts
│   │   ├── entities/
│   │   │   └── reservation.entity.ts
│   │   └── dto/
│   │       ├── create-reservation.dto.ts
│   │       └── reservation-response.dto.ts
│   │
│   ├── admin/
│   │   ├── admin.module.ts
│   │   └── admin.controller.ts         # POST/DELETE /admin/concerts
│   │                                   # GET /admin/reservations
│   │                                   # (delegates to ConcertsService & ReservationsService)
│   │
│   └── users/
│       ├── users.module.ts
│       ├── users.service.ts
│       ├── users.repository.ts
│       └── entities/
│           └── user.entity.ts
│
├── migrations/
│   ├── 1741651200000-CreateUsersTable.ts
│   ├── 1741651260000-CreateConcertsTable.ts
│   └── 1741651320000-CreateReservationsTable.ts
│
├── test/
│   ├── jest-e2e.json
│   └── app.e2e-spec.ts
│
├── .env                                # Local env vars (git-ignored)
├── .env.example                        # Committed template
├── docker-compose.yml
├── Dockerfile
├── nest-cli.json
├── package.json
├── pnpm-lock.yaml
├── tsconfig.json
└── tsconfig.build.json
```

---

## 5. Docker & Infrastructure Setup

### 5.1 Environment Variables (`.env.example`)

```dotenv
# Application
PORT=3000
NODE_ENV=development
API_PREFIX=api/v1

# Auth
ADMIN_API_KEY=super-secret-admin-key-change-me

# Database
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=postgres
DB_DATABASE=free_ticket

# TypeORM
TYPEORM_SYNCHRONIZE=false
TYPEORM_LOGGING=true
```

### 5.2 `docker-compose.yml`

```yaml
version: '3.9'

services:
  postgres:
    image: postgres:16-alpine
    container_name: free_ticket_db
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${DB_USERNAME:-postgres}
      POSTGRES_PASSWORD: ${DB_PASSWORD:-postgres}
      POSTGRES_DB: ${DB_DATABASE:-free_ticket}
    ports:
      - '${DB_PORT:-5432}:5432'
    volumes:
      - postgres_data:/var/lib/postgresql/data
      - ./docker/postgres/init.sql:/docker-entrypoint-initdb.d/init.sql:ro
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U ${DB_USERNAME:-postgres}']
      interval: 10s
      timeout: 5s
      retries: 5

  app:
    build:
      context: .
      target: development
    container_name: free_ticket_app
    restart: unless-stopped
    env_file: .env
    environment:
      DB_HOST: postgres
    ports:
      - '${PORT:-3000}:3000'
    volumes:
      - ./src:/app/src
    depends_on:
      postgres:
        condition: service_healthy
    command: pnpm start:dev

volumes:
  postgres_data:
```

### 5.3 `Dockerfile` (Multi-stage)

```dockerfile
# ── Stage 1: Base ────────────────────────────────────────────────────────
FROM node:22-alpine AS base
RUN npm install -g pnpm
WORKDIR /app
COPY package.json pnpm-lock.yaml ./

# ── Stage 2: Development ─────────────────────────────────────────────────
FROM base AS development
RUN pnpm install
COPY . .
CMD ["pnpm", "start:dev"]

# ── Stage 3: Builder ─────────────────────────────────────────────────────
FROM base AS builder
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# ── Stage 4: Production ──────────────────────────────────────────────────
FROM node:22-alpine AS production
RUN npm install -g pnpm
WORKDIR /app

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/migrations ./migrations

ENV NODE_ENV=production
EXPOSE 3000

CMD ["node", "dist/main"]
```

### 5.4 `docker/postgres/init.sql`

```sql
-- Enable UUID generation extension
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
```

---

## 6. Key Business Rules and Constraints

### 6.1 Seat Reservation Rules

| Rule | Enforcement |
|---|---|
| 1 active reservation per user per concert | Partial unique index + service-layer check |
| Cannot reserve if `reserved_seats >= total_seats` | Service check inside DB transaction with pessimistic lock |
| `reserved_seats` never below 0 | `CHECK (reserved_seats >= 0)` + service guard |
| `active → cancelled` only; no reactivation | Status FSM; no reverse transition in service |
| User cannot cancel another user's reservation | Ownership check: `reservation.userId === currentUserId` |

### 6.2 Concert Lifecycle Rules

| Rule | Enforcement |
|---|---|
| `total_seats` is immutable after creation | No PATCH/PUT endpoint; field excluded from all update paths |
| Deleting a concert cancels all active reservations atomically | `ConcertsService.delete()` uses a single DB transaction |
| Deleted concerts excluded from public listing | TypeORM `@DeleteDateColumn` + `softDelete()` |
| Deleted concerts still visible in reservation history | Reservation records retain `concert_id`; history uses LEFT JOIN |

### 6.3 Concurrency Safety

The critical race condition — two users reserving the last seat simultaneously — is handled by:

1. **Pessimistic row-level lock** (`SELECT ... FOR UPDATE`) on the concert row during reservation:

```typescript
// Inside ReservationsService.create(), wrapped in a DataSource transaction
const concert = await manager.findOne(Concert, {
  where: { id: concertId },
  lock: { mode: 'pessimistic_write' },
});
if (concert.reservedSeats >= concert.totalSeats) {
  throw new UnprocessableEntityException('Concert is fully booked.');
}
concert.reservedSeats += 1;
await manager.save(concert);
// then insert the reservation record
```

2. The **partial unique index** `uq_reservation_user_concert` acts as a database-level backstop against duplicate active reservations.

### 6.4 HTTP Status Code Conventions

| Scenario | HTTP Code |
|---|---|
| Successful creation | 201 Created |
| Successful read / cancel | 200 OK |
| Validation failure | 400 Bad Request |
| Missing / invalid auth header | 401 Unauthorized |
| Action on another user's resource | 403 Forbidden |
| Resource not found | 404 Not Found |
| Duplicate active reservation | 409 Conflict |
| Concert fully booked | 422 Unprocessable Entity |
| Internal server error | 500 Internal Server Error |

---

## 7. Migration Strategy

### 7.1 Tooling

TypeORM CLI migrations are the only way schema changes are applied. `synchronize: false` is enforced in all environments.

### 7.2 DataSource Config (`src/config/database.config.ts`)

```typescript
import { DataSource, DataSourceOptions } from 'typeorm';
import { config } from 'dotenv';

config(); // load .env for CLI usage outside NestJS bootstrap

export const dataSourceOptions: DataSourceOptions = {
  type: 'postgres',
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT ?? '5432', 10),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  entities: ['dist/**/*.entity.js'],
  migrations: ['dist/migrations/*.js'],
  synchronize: false,
  logging: process.env.NODE_ENV !== 'production',
};

// Used by TypeORM CLI
export default new DataSource(dataSourceOptions);
```

### 7.3 NPM Scripts (`package.json`)

```json
{
  "migration:generate": "typeorm migration:generate -d dist/config/database.config.js",
  "migration:create":   "typeorm migration:create",
  "migration:run":      "typeorm migration:run -d dist/config/database.config.js",
  "migration:revert":   "typeorm migration:revert -d dist/config/database.config.js",
  "migration:show":     "typeorm migration:show -d dist/config/database.config.js"
}
```

### 7.4 Migration Files Overview

| File | Creates |
|---|---|
| `1741651200000-CreateUsersTable.ts` | `users` table with unique email constraint |
| `1741651260000-CreateConcertsTable.ts` | `concerts` table with CHECK constraints and `deleted_at` index |
| `1741651320000-CreateReservationsTable.ts` | `reservations` table, FKs, indexes, and partial unique index |

Each migration implements both `up()` and `down()` methods. The partial unique index (`uq_reservation_user_concert`) requires raw SQL in `up()` since TypeORM's `TableIndex` API does not support `WHERE` clauses:

```typescript
await queryRunner.query(`
  CREATE UNIQUE INDEX uq_reservation_user_concert
    ON reservations (user_id, concert_id)
   WHERE status = 'active';
`);
```

### 7.5 Developer Workflow

```
1. pnpm build
2. pnpm migration:generate -- src/migrations/DescribeYourChange
3. Review the generated migration file
4. pnpm migration:run
5. Commit migrations/ together with src/ changes
```

### 7.6 Rules for Migration Authors

1. Every migration **must** have a working `down()` method.
2. Migrations are **never edited** after being applied to any shared environment — create a new one instead.
3. Destructive column changes use a **two-step migration**: add new column → deploy → drop old column.
4. `synchronize: false` is verified at application startup; the app refuses to start if this is overridden in non-development environments.

---

*End of document.*
