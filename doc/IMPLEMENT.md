# Free Concert Tickets — Implementation Guide

อ้างอิง: [DESIGN.md](./DESIGN.md)

---

## ลำดับการ Implement

```
Phase 1: Infrastructure  →  Phase 2: Core Entities & DB  →  Phase 3: Business Logic  →  Phase 4: API Layer  →  Phase 5: Cross-cutting
```

---

## Phase 1 — Infrastructure & Project Setup

### 1.1 ติดตั้ง Dependencies

```bash
pnpm add @nestjs/config @nestjs/typeorm typeorm pg
pnpm add class-validator class-transformer
```

### 1.2 เพิ่ม Migration Scripts ใน `package.json`

```json
"migration:generate": "typeorm migration:generate -d dist/config/database.config.js",
"migration:create":   "typeorm migration:create",
"migration:run":      "typeorm migration:run -d dist/config/database.config.js",
"migration:revert":   "typeorm migration:revert -d dist/config/database.config.js",
"migration:show":     "typeorm migration:show -d dist/config/database.config.js"
```

### 1.3 สร้างไฟล์ Config

- [ ] สร้าง `.env.example` ตาม DESIGN.md §5.1
- [ ] สร้าง `.env` จาก `.env.example` (git-ignored)
- [ ] สร้าง `src/config/database.config.ts` — TypeORM DataSource factory

### 1.4 Docker

- [ ] สร้าง `docker-compose.yml` (services: `postgres`, `app`)
- [ ] สร้าง `Dockerfile` (multi-stage: `base` → `development` → `builder` → `production`)
- [ ] สร้าง `docker/postgres/init.sql` — `CREATE EXTENSION IF NOT EXISTS "pgcrypto"`
- [ ] ทดสอบ `docker compose up postgres` แล้ว connect ได้

### 1.5 ตั้งค่า AppModule

- [ ] แก้ `src/app.module.ts` — เพิ่ม `ConfigModule.forRoot()` และ `TypeOrmModule.forRootAsync()`
- [ ] แก้ `src/main.ts` — เพิ่ม global prefix `api/v1`, `ValidationPipe`, exception filter

---

## Phase 2 — Database: Entities & Migrations

> สร้าง Entity ก่อน แล้วค่อย generate migration จาก Entity

### 2.1 สร้าง Entities

ลำดับการสร้างสำคัญ เพราะ Migration มี dependency กัน:

**ขั้นที่ 1 — `src/users/entities/user.entity.ts`**
- Fields: `id`, `name`, `email`, `role` (enum: `admin | user`), `created_at`, `updated_at`
- Unique constraint บน `email`

**ขั้นที่ 2 — `src/concerts/entities/concert.entity.ts`**
- Fields: `id`, `name`, `description`, `total_seats`, `reserved_seats`, `created_at`, `updated_at`, `deleted_at`
- `deleted_at` ใช้ `@DeleteDateColumn()` สำหรับ soft-delete
- CHECK constraints: `total_seats > 0`, `reserved_seats >= 0`

**ขั้นที่ 3 — `src/reservations/entities/reservation.entity.ts`**
- Fields: `id`, `user_id` (FK), `concert_id` (FK), `status` (enum: `active | cancelled`), `reserved_at`, `cancelled_at`
- Relations: `@ManyToOne` → User, `@ManyToOne` → Concert

### 2.2 สร้าง Migrations

```bash
pnpm build
pnpm migration:generate -- src/migrations/CreateUsersTable
pnpm migration:generate -- src/migrations/CreateConcertsTable
pnpm migration:generate -- src/migrations/CreateReservationsTable
```

หลัง generate ให้แก้ migration `CreateReservationsTable` เพิ่ม partial unique index ด้วย raw SQL:

```typescript
await queryRunner.query(`
  CREATE UNIQUE INDEX uq_reservation_user_concert
    ON reservations (user_id, concert_id)
   WHERE status = 'active';
`);
```

และใน `down()`:

```typescript
await queryRunner.query('DROP INDEX IF EXISTS uq_reservation_user_concert');
```

### 2.3 รัน Migration

```bash
pnpm migration:run
```

ตรวจสอบด้วย `pnpm migration:show` — ทุก migration ต้องมีสถานะ `[X]`

---

## Phase 3 — Modules, Services & Repositories

### 3.1 UsersModule

ใช้ภายใน เพื่อให้ Guard ดึง user จาก DB ได้

- [ ] `src/users/users.module.ts` — export `UsersService`
- [ ] `src/users/users.service.ts`
  - `findById(id: string): Promise<User | null>`
  - `findByEmail(email: string): Promise<User | null>`

### 3.2 ConcertsModule

- [ ] `src/concerts/concerts.module.ts` — export `ConcertsService`
- [ ] `src/concerts/concerts.service.ts`
  - `findAll(page, limit): Promise<[Concert[], number]>`
  - `findOne(id: string): Promise<Concert>`
  - `create(dto: CreateConcertDto): Promise<Concert>`
  - `softDelete(id: string): Promise<void>` — ต้องใช้ transaction ยกเลิก active reservations ด้วย

### 3.3 ReservationsModule

- [ ] `src/reservations/reservations.module.ts` — export `ReservationsService`
- [ ] `src/reservations/reservations.service.ts`
  - `findAllByUser(userId, page, limit, status?): Promise<[Reservation[], number]>`
  - `findAll(filters, page, limit): Promise<[Reservation[], number]>` — สำหรับ Admin
  - `create(userId, dto: CreateReservationDto): Promise<Reservation>` — **ต้องใช้ pessimistic lock**
  - `cancel(id, userId): Promise<Reservation>` — ตรวจ ownership + atomically decrement `reserved_seats`

---

## Phase 4 — Controllers & DTOs

### 4.1 DTOs

**concerts:**
- [ ] `src/concerts/dto/create-concert.dto.ts`
  - `name: string` — `@IsString()`, `@IsNotEmpty()`
  - `description?: string` — `@IsOptional()`, `@IsString()`
  - `totalSeats: number` — `@IsInt()`, `@Min(1)`

**reservations:**
- [ ] `src/reservations/dto/create-reservation.dto.ts`
  - `concertId: string` — `@IsUUID()`

**shared:**
- [ ] `src/common/dto/pagination.dto.ts`
  - `page?: number` — `@IsOptional()`, `@IsInt()`, `@Min(1)`, default `1`
  - `limit?: number` — `@IsOptional()`, `@IsInt()`, `@Min(1)`, `@Max(100)`, default `20`

### 4.2 Controllers

**User-facing:**
- [ ] `src/concerts/concerts.controller.ts`
  - `GET /concerts` → `ConcertsService.findAll()`
  - `GET /concerts/:id` → `ConcertsService.findOne()`
- [ ] `src/reservations/reservations.controller.ts`
  - `POST /reservations` → `ReservationsService.create()`
  - `DELETE /reservations/:id` → `ReservationsService.cancel()`
  - `GET /reservations` → `ReservationsService.findAllByUser()`

**Admin-facing:**
- [ ] `src/admin/admin.controller.ts`
  - `POST /admin/concerts` → `ConcertsService.create()`
  - `DELETE /admin/concerts/:id` → `ConcertsService.softDelete()`
  - `GET /admin/reservations` → `ReservationsService.findAll()`

---

## Phase 5 — Cross-cutting Concerns

### 5.1 Guards

- [ ] `src/common/guards/admin.guard.ts`
  - ดึง `X-Admin-Key` header เทียบกับ `process.env.ADMIN_API_KEY`
  - ถ้าไม่ตรง → throw `UnauthorizedException`

- [ ] `src/common/guards/user.guard.ts`
  - ดึง `X-User-Id` header ตรวจว่าเป็น UUID ที่ valid
  - ถ้าไม่มี/ไม่ valid → throw `UnauthorizedException`

### 5.2 Decorator

- [ ] `src/common/decorators/current-user.decorator.ts`
  - `@CurrentUserId()` — ดึง userId จาก request object (ที่ Guard inject ไว้)

### 5.3 Exception Filter

- [ ] `src/common/filters/http-exception.filter.ts` — format error response ให้สม่ำเสมอ:

```json
{
  "statusCode": 409,
  "message": "You already have an active reservation for this concert.",
  "error": "Conflict",
  "timestamp": "2026-03-11T10:00:00.000Z",
  "path": "/api/v1/reservations"
}
```

### 5.4 ลงทะเบียน Guard & Filter

แก้ `src/main.ts`:
```typescript
app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
app.useGlobalFilters(new HttpExceptionFilter());
app.setGlobalPrefix('api/v1');
```

Guard ลงทะเบียนระดับ Controller ด้วย `@UseGuards(AdminGuard)` / `@UseGuards(UserGuard)`

---

## Checklist สรุป

### Infrastructure
- [ ] Dependencies ติดตั้งครบ
- [ ] `.env.example` และ `.env` พร้อม
- [ ] `database.config.ts` — DataSource ถูกต้อง
- [ ] `docker-compose.yml` + `Dockerfile` — build และ run ได้
- [ ] `docker/postgres/init.sql` — pgcrypto extension

### Database
- [ ] Entity: `User`, `Concert`, `Reservation`
- [ ] Migration: CreateUsersTable
- [ ] Migration: CreateConcertsTable
- [ ] Migration: CreateReservationsTable (รวม partial unique index)
- [ ] `pnpm migration:run` — สำเร็จ

### Modules & Services
- [ ] `UsersModule` + `UsersService`
- [ ] `ConcertsModule` + `ConcertsService`
- [ ] `ReservationsModule` + `ReservationsService` (พร้อม pessimistic lock)

### DTOs & Validation
- [ ] `CreateConcertDto`
- [ ] `CreateReservationDto`
- [ ] `PaginationDto`

### Controllers
- [ ] `ConcertsController` — `GET /concerts`, `GET /concerts/:id`
- [ ] `ReservationsController` — `POST`, `DELETE`, `GET /reservations`
- [ ] `AdminController` — `POST`, `DELETE /admin/concerts`, `GET /admin/reservations`

### Cross-cutting
- [ ] `AdminGuard`
- [ ] `UserGuard`
- [ ] `CurrentUserId` decorator
- [ ] `HttpExceptionFilter`
- [ ] Global prefix `api/v1` + `ValidationPipe`

---

## ลำดับ Business Logic ที่ต้องระวัง

### `ReservationsService.create()` — Critical Path

```
1. เริ่ม Transaction
2. SELECT concert FOR UPDATE (pessimistic lock)
3. ตรวจ concert ยังไม่ถูก soft-delete
4. ตรวจ reserved_seats < total_seats  → ถ้าไม่ → 422
5. ตรวจ user ไม่มี active reservation concert นี้อยู่แล้ว → ถ้ามี → 409
6. INSERT reservation (status: active)
7. UPDATE concert SET reserved_seats = reserved_seats + 1
8. Commit
```

### `ConcertsService.softDelete()` — Critical Path

```
1. เริ่ม Transaction
2. ตรวจ concert มีอยู่และยังไม่ถูกลบ → ถ้าไม่ → 404
3. UPDATE reservations SET status = 'cancelled', cancelled_at = now()
   WHERE concert_id = :id AND status = 'active'
4. UPDATE concerts SET reserved_seats = 0 WHERE id = :id
5. Soft-delete concert (SET deleted_at = now())
6. Commit
```

### `ReservationsService.cancel()` — Critical Path

```
1. หา reservation ด้วย id → ถ้าไม่เจอ → 404
2. ตรวจ reservation.userId === currentUserId → ถ้าไม่ → 403
3. ตรวจ status === 'active' → ถ้าไม่ → 409
4. เริ่ม Transaction
5. UPDATE reservation SET status = 'cancelled', cancelled_at = now()
6. UPDATE concert SET reserved_seats = reserved_seats - 1
7. Commit
```
