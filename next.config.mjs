/** @type {import('next').NextConfig} */
export default {
  // A second, configured build (Issue #278) writes to its own folder so it never overwrites the default one.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Legacy Studio deep links keep working under /studio (query strings are preserved).
  async redirects() {
    return [
      { source: "/discover", destination: "/studio/discover", permanent: true },
      { source: "/drops", destination: "/studio/drops", permanent: true },
      // The confirm route is canonical at /confirm; a studio-prefixed path redirects back (query string preserved).
      { source: "/studio/confirm", destination: "/confirm", permanent: true },
    ];
  },
  // `/d/:id` rewrites to the Studio preview shell at /d; the static segment
  // app/d/fuzzys-taco-shop-drop-1 (Issue #226) wins for Drop #1 (afterFiles).
  async rewrites() {
    return [{ source: "/d/:id", destination: "/d" }];
  },
};
