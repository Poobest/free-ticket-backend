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
  entities: ['dist/**/*.entity.js'],
  synchronize: false,
});

async function main() {
  const name = process.env.ADMIN_NAME ?? 'Admin';
  const email = process.env.ADMIN_EMAIL ?? 'admin@example.com';
  const password = process.env.ADMIN_PASSWORD;

  if (!password) {
    console.error('Error: ADMIN_PASSWORD environment variable is required');
    process.exit(1);
  }

  await ds.initialize();

  const existing = await ds.query(
    `SELECT id FROM users WHERE email = $1`,
    [email],
  );

  if (existing.length > 0) {
    console.log(`Admin with email "${email}" already exists`);
    await ds.destroy();
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);

  await ds.query(
    `INSERT INTO users (id, name, email, password_hash, role)
     VALUES (uuid_generate_v4(), $1, $2, $3, 'admin')`,
    [name, email, passwordHash],
  );

  console.log(`Admin created: ${name} <${email}>`);
  await ds.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
