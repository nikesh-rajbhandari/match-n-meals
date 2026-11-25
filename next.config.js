// ESM: package.json has "type": "module".
export default {
  experimental: {
    // keep a visited (or prefetched) dynamic page for 30 s, so hopping between admin tabs doesn't wait for the server
    staleTimes: { dynamic: 30 },
  },
  env: {
    // Names the service worker's caches (Refresher.js registers /sw.js?v=APP_VERSION). A new deploy gets a new value,
    // which installs a new worker that drops the old build's saved screens and files. Inlined at build time.
    APP_VERSION: process.env.VERCEL_DEPLOYMENT_ID ?? Date.now().toString(36),
  },
};
