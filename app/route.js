// Staff-only app: customers book by phone, WhatsApp or at the counter, so there's no public site. `/` goes to the admin.
export const GET = (req) => Response.redirect(new URL('/admin', req.url), 307);
