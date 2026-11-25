// ESM: package.json has "type": "module".
export default {
  experimental: {
    // keep a visited (or prefetched) dynamic page for 30 s, so hopping between admin tabs doesn't wait for the server
    staleTimes: { dynamic: 30 },
  },
};
