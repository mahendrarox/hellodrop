/** @type {import('next').NextConfig} */
export default {
  // Legacy Studio deep links keep working under /studio (query strings are preserved).
  async redirects() {
    return [
      { source: "/discover", destination: "/studio/discover", permanent: true },
      { source: "/drops", destination: "/studio/drops", permanent: true },
      // The confirm route is canonical at /confirm; a studio-prefixed path redirects back (query string preserved).
      { source: "/studio/confirm", destination: "/confirm", permanent: true },
    ];
  },
  // `/d/:id` is served by the static shell at /d (see app/d/page.tsx): no per-request server function.
  async rewrites() {
    return [{ source: "/d/:id", destination: "/d" }];
  },
};
