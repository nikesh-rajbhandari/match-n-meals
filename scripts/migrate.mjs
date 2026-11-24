// npm run migrate: applies migrations/*.sql that aren't recorded in schema_migrations yet, in filename order, each file
// in one transaction. Uses the same database switch as the app (lib/db.js): DB_ENV=local in .env.local -> Docker;
// production: DB_ENV=production npm run migrate (a variable set on the command line wins over .env.local).
// Never run from the Vercel build: preview builds would migrate production.
import { readdirSync, readFileSync } from 'node:fs';
import { query } from '../lib/db.js';

const dir = new URL('../migrations/', import.meta.url);
const files = readdirSync(dir).filter((f) => /^\d{3}-.+\.sql$/.test(f)).sort();
// ponytail: splits on ";" at line end; fine for plain DDL, use a real splitter if a migration ever needs a function body
const statements = (text) => text.split(/;\s*$/m).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);

await query`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
const done = new Set((await query`select name from schema_migrations`).map((r) => r.name));
// databases made before migration files already have the baseline: record it instead of running it
if (!done.size && (await query`select to_regclass('bookings') is not null as has`)[0].has) {
  await query`insert into schema_migrations (name) values (${files[0]})`;
  done.add(files[0]);
  console.log(`recorded ${files[0]} (existing database)`);
}

const todo = files.filter((f) => !done.has(f));
for (const f of todo) {
  const sqls = statements(readFileSync(new URL(f, dir), 'utf8'));
  await query.transaction([...sqls.map((s) => query.query(s)), query`insert into schema_migrations (name) values (${f})`]);
  console.log(`applied ${f} (${sqls.length} statements)`);
}
console.log(todo.length ? 'done' : 'up to date');
