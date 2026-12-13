'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import Icon from '@/app/Icon';
import { recall, remember } from './memory';

// The tab bar. Each tab reopens the view staff last had on it (court; payment filters), but never the date: a tab
// tap lands on today. The other tabs are prefetched in full (data too) so switching is instant; the default
// prefetch stops at app/loading.js and would still wait for the server.
// One bar, icon over label (a floating pill on phones); Menu at its end opens the menu: Refresh, then `menu` (server-rendered: notifications, log out). The menu stays mounted
// while closed, so the notifications code keeps listening.
// [tab, label, icon, params it remembers]
const TABS = [['bookings', 'Bookings', 'calendar', ['court']], ['payments', 'Payments', 'wallet', ['period', 'show', 'court']], ['staff', 'Settings', 'tune', []]];

export default function Tabs({ tab, owner, menu }) {
  const params = useSearchParams();
  const [views, setViews] = useState({});
  useEffect(() => {
    const all = recall('views') ?? {};
    // remember this tab's view, but only from a URL that sets it: a bare tab link (or the app's start page) keeps it
    const view = {};
    for (const k of TABS.find(([t]) => t === tab)[3]) if (params.has(k)) view[k] = params.get(k);
    if (Object.keys(view).length) all[tab] = view;
    remember('views', all);
    setViews(all);
  }, [tab, params]);

  const router = useRouter();
  const sheet = useRef(null);
  const [refreshing, start] = useTransition();
  const [asked, setAsked] = useState(false); // Refresh was tapped: close the menu once the fresh data is in
  useEffect(() => { if (asked && !refreshing) { setAsked(false); sheet.current?.close(); } }, [asked, refreshing]);

  const tabs = TABS.filter(([t]) => owner || t !== 'staff');
  return (
    <>
    <nav className="tabbar" aria-label="Section" style={{ '--n': tabs.length + 1, '--at': tabs.findIndex(([t]) => t === tab) }}>
      {tabs.map(([t, label, icon]) => {
        const q = new URLSearchParams({ ...(t !== 'bookings' && { tab: t }), ...views[t] });
        return (
          <Link key={t} className="tab" href={q.size ? `/admin?${q}` : '/admin'} prefetch={t !== tab} transitionTypes={['tab']} aria-current={t === tab ? 'page' : undefined}>
            <Icon name={icon} /><span>{label}</span>
          </Link>
        );
      })}
      <button type="button" className="tab" aria-haspopup="dialog" onClick={() => sheet.current.showModal()}>
        <Icon name="menu" /><span>Menu</span>
      </button>
    </nav>
    <dialog ref={sheet} className="popup menu-sheet" aria-label="Menu" onClick={(e) => e.target === sheet.current && sheet.current.close()}>
      <div className="popup-body admin-pop">
        <button type="button" className="menu-item" disabled={refreshing} onClick={() => { setAsked(true); start(() => router.refresh()); }}>
          <Icon name="refresh" /><span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
        </button>
        {menu}
        <form method="dialog"><button className="btn ghost">Close</button></form>
      </div>
    </dialog>
    </>
  );
}
