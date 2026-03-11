import { DataSource, DataSourceOptions } from 'typeorm';
import { config } from 'dotenv';

// Load .env for TypeORM CLI usage (outside NestJS bootstrap)
config();

export const dataSourceOptions: DataSourceOptions = {
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: parseInt(process.env.DB_PORT ?? '5432', 10),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_DATABASE ?? 'free_ticket',
  // Glob pattern — used by AppModule (runtime, resolved from dist/)
  entities: ['dist/**/*.entity.js'],
  migrations: ['dist/migrations/*.js'],
  synchronize: false,
  logging: process.env.NODE_ENV !== 'production',
};

// Used by TypeORM CLI (migration:run, migration:generate, etc.)
export default new DataSource(dataSourceOptions);
