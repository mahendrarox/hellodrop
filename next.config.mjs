/** @type {import('next').NextConfig} */
const publicBuild = process.env.NODE_ENV === "production";
export default {
  devIndicators: false,
  // Only explicitly public entry points are compiled into the release.
  pageExtensions: publicBuild ? ["live.tsx", "live.ts"] : ["tsx", "ts", "jsx", "js"],
  // Legacy Studio deep links keep working under /studio (query strings are preserved).
  async redirects() {
    if (publicBuild) return [];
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
    if (publicBuild) return [];
    return [{ source: "/d/:id", destination: "/d" }];
  },
};
