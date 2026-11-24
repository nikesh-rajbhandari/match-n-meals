import Link from 'next/link';
import { Geist } from 'next/font/google';
import { SpeedInsights } from '@vercel/speed-insights/next';
import './globals.css';

const geist = Geist({ subsets: ['latin'], display: 'swap' });

export const metadata = {
  title: 'Match & Meals Admin',
  description: 'Staff app for court bookings, payments and water sales.',
  robots: { index: false, follow: false }, // staff only: keep it out of search results
};

// matches --bg in globals.css
export const viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5f7f6' },
    { media: '(prefers-color-scheme: dark)', color: '#0c100f' },
  ],
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={geist.className}>
      <body>
        <a href="#main" className="skip">Skip to content</a>
        <header className="nav">
          <Link href="/" className="logo" translate="no">Match <span>&amp;</span> Meals</Link>
        </header>
        <main id="main">{children}</main>
        <SpeedInsights />
        <footer className="footer">© {new Date().getFullYear()} <span translate="no">Match &amp; Meals</span></footer>
      </body>
    </html>
  );
}
