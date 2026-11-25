'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { recall, remember } from './memory';

// The tab bar. Each tab reopens the view staff last had on it (court; payment filters), but never the date: a tab
// tap lands on today. The other tabs are prefetched in full (data too) so switching is instant; the default
// prefetch stops at app/loading.js and would still wait for the server.
const TABS = [['bookings', 'Bookings', ['court']], ['payments', 'Payments', ['period', 'show', 'court']], ['staff', 'Settings', []]];

export default function Tabs({ tab, owner }) {
  const params = useSearchParams();
  const [views, setViews] = useState({});
  useEffect(() => {
    const all = recall('views') ?? {};
    // remember this tab's view, but only from a URL that sets it: a bare tab link (or the app's start page) keeps it
    const view = {};
    for (const k of TABS.find(([t]) => t === tab)[2]) if (params.has(k)) view[k] = params.get(k);
    if (Object.keys(view).length) all[tab] = view;
    remember('views', all);
    setViews(all);
  }, [tab, params]);

  return (
    <nav className={`seg admin-tabs${owner ? ' three' : ''}`} aria-label="Section">
      {TABS.filter(([t]) => owner || t !== 'staff').map(([t, label]) => {
        const q = new URLSearchParams({ ...(t !== 'bookings' && { tab: t }), ...views[t] });
        return (
          <Link key={t} href={q.size ? `/admin?${q}` : '/admin'} prefetch={t !== tab} aria-current={t === tab ? 'page' : undefined}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
