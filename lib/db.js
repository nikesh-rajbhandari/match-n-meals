import { neon, neonConfig } from '@neondatabase/serverless';

// DB_ENV=local (in .env.local) -> the Docker database from compose.yaml; anything else -> DATABASE_URL (production).
// Never local on Vercel, even if the variable leaks into the project settings.
export const local = process.env.DB_ENV === 'local' && !process.env.VERCEL; // tests refuse to run unless this is true
if (local) neonConfig.fetchEndpoint = () => 'http://localhost:4444/sql'; // the neon-proxy service
export const query = neon(local ? 'postgres://postgres:postgres@db.localtest.me:5432/main' : process.env.DATABASE_URL); // raw driver: query.query(text), query.transaction([...]) (scripts/migrate.mjs)

// Free-plan Neon suspends after ~5 min idle; the first request while it wakes can fail to connect.
// Retry connection failures once after a short pause. Every query goes through here, so all pages get it.
// ponytail: a retried insert whose first attempt actually landed reports "slot taken" (the unique
// constraint still prevents double-booking); add idempotency keys if that ever confuses customers.
// Activity log (`activity` table, migrations/001-baseline.sql): one line per change. A failed log line is reported but never fails the change itself.
export const log = (who, ref, text, correction = false) =>
  sql`insert into activity (who, ref, text, correction) values (${who ?? null}, ${ref ?? null}, ${text}, ${correction})`
    .catch((e) => console.error('activity not logged', ref, text, e.message));

export const sql = (strings, ...values) =>
  query(strings, ...values).catch(async (e) => {
    if (!/fetch failed|Error connecting/i.test(e.message)) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    return query(strings, ...values);
  });
