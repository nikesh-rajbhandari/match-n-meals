'use client';
import { useEffect } from 'react';
import { forgetAll } from './memory';

// On the login page (after logging out, or a session that ended): nobody is logged in on this phone, so the saved
// screens, remembered views and drafts of the last session go.
export default function Forget() {
  useEffect(() => { forgetAll(); }, []);
  return null;
}
