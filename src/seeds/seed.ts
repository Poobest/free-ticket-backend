import 'reflect-metadata';
import { config } from 'dotenv';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';

config();

const ds = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: parseInt(process.env.DB_PORT ?? '5432', 10),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_DATABASE ?? 'free_ticket',
  synchronize: false,
});

// ─── Seed Data ────────────────────────────────────────────────────────────────

const CONCERTS = [
  {
    name: 'Rock Under the Stars',
    description: 'An outdoor rock concert featuring local bands performing classic and modern rock hits.',
    totalSeats: 200,
    reservedSeats: 0,
  },
  {
    name: 'Jazz in the Park',
    description: 'A smooth jazz evening with renowned artists in a relaxed park setting.',
    totalSeats: 50,
    reservedSeats: 50, // fully booked
  },
  {
    name: 'EDM Night Fever',
    description: 'An electrifying EDM night with top DJs and stunning light shows.',
    totalSeats: 500,
    reservedSeats: 120,
  },
  {
    name: 'Classical Symphony Evening',
    description: 'An elegant evening of classical music performed by the National Symphony Orchestra.',
    totalSeats: 300,
    reservedSeats: 0,
  },
  {
    name: 'Indie Folk Showcase',
    description: 'A collection of indie and folk artists performing original compositions.',
    totalSeats: 100,
    reservedSeats: 80,
  },
];

const USERS = [
  { name: 'Alice Johnson',  email: 'alice@example.com',  password: 'alice1234',  role: 'user'  },
  { name: 'Bob Smith',      email: 'bob@example.com',    password: 'bob12345',   role: 'user'  },
  { name: 'Carol White',    email: 'carol@example.com',  password: 'carol1234',  role: 'user'  },
  { name: 'David Brown',    email: 'david@example.com',  password: 'david1234',  role: 'user'  },
  { name: 'Eve Martinez',   email: 'eve@example.com',    password: 'eve12345',   role: 'user'  },
];

const ADMIN = {
  name: 'Admin',
  email: 'admin@example.com',
  password: process.env.ADMIN_PASSWORD ?? 'admin1234',
  role: 'admin',
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function upsertUser(
  email: string,
  name: string,
  password: string,
  role: string,
): Promise<string> {
  const existing = await ds.query<{ id: string }[]>(
    `SELECT id FROM users WHERE email = $1`,
    [email],
  );
  if (existing.length > 0) {
    console.log(`  skip: user "${email}" already exists`);
    return existing[0].id;
  }
  const hash = await bcrypt.hash(password, 12);
  const result = await ds.query<{ id: string }[]>(
    `INSERT INTO users (id, name, email, password_hash, role)
     VALUES (uuid_generate_v4(), $1, $2, $3, $4)
     RETURNING id`,
    [name, email, hash, role],
  );
  console.log(`  created: ${role} "${email}"`);
  return result[0].id;
}

async function upsertConcert(
  name: string,
  description: string,
  totalSeats: number,
  reservedSeats: number,
): Promise<string> {
  const existing = await ds.query<{ id: string }[]>(
    `SELECT id FROM concerts WHERE name = $1 AND deleted_at IS NULL`,
    [name],
  );
  if (existing.length > 0) {
    console.log(`  skip: concert "${name}" already exists`);
    return existing[0].id;
  }
  const result = await ds.query<{ id: string }[]>(
    `INSERT INTO concerts (id, name, description, total_seats, reserved_seats)
     VALUES (uuid_generate_v4(), $1, $2, $3, $4)
     RETURNING id`,
    [name, description, totalSeats, reservedSeats],
  );
  console.log(`  created: concert "${name}" (${totalSeats} seats, ${reservedSeats} reserved)`);
  return result[0].id;
}

async function upsertReservation(
  userId: string,
  concertId: string,
  status: 'active' | 'cancelled',
  cancelledAt: string | null = null,
): Promise<void> {
  const existing = await ds.query(
    `SELECT id FROM reservations WHERE user_id = $1 AND concert_id = $2 AND status = $3`,
    [userId, concertId, status],
  );
  if (existing.length > 0) {
    console.log(`  skip: reservation already exists`);
    return;
  }
  await ds.query(
    `INSERT INTO reservations (id, user_id, concert_id, status, cancelled_at)
     VALUES (uuid_generate_v4(), $1, $2, $3, $4)`,
    [userId, concertId, status, cancelledAt],
  );
  console.log(`  created: reservation user=${userId.slice(0, 8)}… concert=${concertId.slice(0, 8)}… status=${status}`);
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  await ds.initialize();
  console.log('Connected to database\n');

  // ── 1. Users ──────────────────────────────────────────────────────────────
  console.log('=== Seeding Users ===');
  const adminId = await upsertUser(ADMIN.email, ADMIN.name, ADMIN.password, ADMIN.role);
  const userIds: string[] = [];
  for (const u of USERS) {
    const id = await upsertUser(u.email, u.name, u.password, u.role);
    userIds.push(id);
  }

  // ── 2. Concerts ───────────────────────────────────────────────────────────
  console.log('\n=== Seeding Concerts ===');
  const concertIds: string[] = [];
  for (const c of CONCERTS) {
    const id = await upsertConcert(c.name, c.description, c.totalSeats, c.reservedSeats);
    concertIds.push(id);
  }

  // ── 3. Reservations ───────────────────────────────────────────────────────
  // concertIds[0] = Rock Under the Stars (0 reserved → will become 3 after seeding)
  // concertIds[1] = Jazz in the Park     (50/50 fully booked)
  // concertIds[2] = EDM Night Fever      (120 reserved)
  // concertIds[3] = Classical Symphony   (0 reserved → will become 2 after seeding)
  // concertIds[4] = Indie Folk Showcase  (80 reserved)

  console.log('\n=== Seeding Reservations ===');

  // Alice: active reservation at Rock, cancelled at Jazz
  await upsertReservation(userIds[0], concertIds[0], 'active');
  await upsertReservation(userIds[0], concertIds[1], 'cancelled', new Date().toISOString());

  // Bob: active at Rock, active at EDM
  await upsertReservation(userIds[1], concertIds[0], 'active');
  await upsertReservation(userIds[1], concertIds[2], 'active');

  // Carol: active at Rock, active at Classical
  await upsertReservation(userIds[2], concertIds[0], 'active');
  await upsertReservation(userIds[2], concertIds[3], 'active');

  // David: active at Classical, cancelled at Indie Folk
  await upsertReservation(userIds[3], concertIds[3], 'active');
  await upsertReservation(userIds[3], concertIds[4], 'cancelled', new Date().toISOString());

  // Eve: active at Indie Folk, cancelled at EDM
  await upsertReservation(userIds[4], concertIds[4], 'active');
  await upsertReservation(userIds[4], concertIds[2], 'cancelled', new Date().toISOString());

  // ── 4. Sync reserved_seats to match actual active reservations ─────────────
  console.log('\n=== Syncing reserved_seats ===');
  await ds.query(`
    UPDATE concerts c
    SET reserved_seats = (
      SELECT COUNT(*) FROM reservations r
      WHERE r.concert_id = c.id AND r.status = 'active'
    )
    WHERE c.deleted_at IS NULL
      AND c.name IN ('Rock Under the Stars', 'Classical Symphony Evening', 'Indie Folk Showcase', 'EDM Night Fever')
  `);
  console.log('  reserved_seats synced for seeded concerts');

  console.log('\n✓ Seed complete');
  await ds.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
