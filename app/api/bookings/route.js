import { sql } from '@/lib/db';
import { isAdmin } from '@/lib/admin';
import { COURTS } from '@/lib/config';
import { isDate } from '@/lib/dates';

// GET /api/bookings?court=pickleball&date=2026-10-01 -> { taken: [7], held: [], closed: [12] }, staff only.
// taken = booked; held = old website requests still pending; closed = blocked by the venue. None are free.
// Used by the Change Date / Time popup (MoveForm.js) to offer only free hours.
export async function GET(req) {
  if (!(await isAdmin())) return Response.json({ error: 'Log in first' }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const court = searchParams.get('court');
  const date = searchParams.get('date');
  if (!COURTS[court] || !isDate(date)) return Response.json({ error: 'Invalid court or date' }, { status: 400 });

  const rows = await sql`select hour, status from bookings where court = ${court} and date = ${date}`;
  const hoursWhere = (st) => rows.filter((r) => r.status === st).map((r) => r.hour);
  return Response.json({ taken: hoursWhere('approved'), held: hoursWhere('pending'), closed: hoursWhere('blocked') });
}
