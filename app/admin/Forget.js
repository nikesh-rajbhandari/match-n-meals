'use client';
import { useEffect } from 'react';
import { forgetAll } from './memory';

// On the login page (after logging out, or a session that ended): nobody is logged in on this phone, so the saved
// screens, remembered views and drafts of the last session go. With a mouse (desktop), the username field takes focus;
// on a phone that would pop the keyboard over the page.
export default function Forget() {
  useEffect(() => {
    forgetAll();
    if (matchMedia('(pointer: fine)').matches) document.getElementById('username')?.focus();
  }, []);
  return null;
}
