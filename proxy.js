import { NextResponse } from 'next/server';

// Keeps staff logged in: every admin page load sends the login cookie back with a fresh 400-day life (see lib/admin.js,
// which renews the session row too). Page loads only: on a form post (an action) the action may be logging out and
// deleting the cookie, and this must not put it back. Kept tiny on purpose: no database here.
const MAX_AGE = 60 * 60 * 24 * 400; // = SESSION_DAYS in lib/admin.js

export function proxy(request) {
  const res = NextResponse.next();
  const token = request.cookies.get('admin')?.value;
  if (token && request.method === 'GET') {
    res.cookies.set('admin', token, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: MAX_AGE, path: '/' });
  }
  return res;
}

export const config = { matcher: ['/admin', '/admin/:path*'] };
