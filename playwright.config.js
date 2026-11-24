import { defineConfig } from '@playwright/test';

// npm run e2e: drives the running dev server (npm run dev, :3000) at phone size. Local Docker database only.
process.loadEnvFile('.env.local');
if (process.env.DB_ENV !== 'local') throw new Error('e2e only runs against the local Docker database: set DB_ENV=local in .env.local');

export default defineConfig({
  testDir: 'tests',
  workers: 1,
  use: { baseURL: 'http://localhost:3000', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
});
