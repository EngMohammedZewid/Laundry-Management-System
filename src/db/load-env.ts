import { config } from 'dotenv';

/**
 * Loads the same env files `npm start` reads, for scripts run outside Next.js
 * (the seed). Earlier files win; real environment variables win over all.
 */
for (const file of ['.env.production.local', '.env.local', '.env']) {
  config({ path: file, quiet: true });
}
