// Route-level Suspense fallback (e.g. /admin while bookings load). Neon's free plan sleeps after a few idle minutes, so
// the first load can take seconds: after 2.5 s the note fades in (CSS only, .wake).
export default function Loading() {
  return (
    <section className="section admin" role="status" aria-label="Loading">
      <span className="skeleton" style={{ width: 220, height: 40 }} />
      <span className="skeleton" style={{ height: 320, marginTop: 24 }} />
      <p className="wake">Waking up the database… the first load after a quiet spell takes a few seconds.</p>
    </section>
  );
}
