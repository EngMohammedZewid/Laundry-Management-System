import './src/db/load-env';
import { defineConfig } from 'drizzle-kit';

// The database address comes from .env.local (see .env.example), never from this file.
const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is not set. Put it in .env.local (see .env.example).');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  dbCredentials: { url },
});
