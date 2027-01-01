import { assertDeployment } from "./lib/env/deployment.mjs";
assertDeployment(process.env);
function isStaging() {
  const canonical = process.env.HELLODROP_ENV;
  const legacy = process.env.DEALSPRO_ENV;
  return process.env.HELLODROP_STAGING === "1" && process.env.VERCEL_ENV !== "production" && canonical === "staging" && (legacy === undefined || canonical === legacy);
}

/** @type {import('next').NextConfig} */
const publicBuild = process.env.NODE_ENV === "production" && !isStaging();
export default {
  serverExternalPackages: ["@electric-sql/pglite"],
  pageExtensions: publicBuild ? ["live.tsx","live.ts"] : ["tsx","ts","jsx","js"],
  async headers() {
    if (publicBuild) return [];
    return [{
      source: "/",
      headers: [
        { key: "Cache-Control", value: "private, no-store, max-age=0" },
        { key: "Vercel-CDN-Cache-Control", value: "no-store" },
      ],
    }];
  },
  // Legacy Studio deep links keep working under /studio (query strings are preserved).
  async redirects() {
    if (publicBuild) return [];
    const customerSite = "https://staging-site.hellodrop.ai";
    const stagingHost = [{ type: "host", value: "staging\\.hellodrop\\.ai" }];
    const customerRoutes = [
      { source: "/", missing: [{type: "query", key: "p1a"}], destination: customerSite + "/prosper" },
      { source: "/from/:creator(maya|leo)", destination: customerSite + "/from/:creator" },
      { source: "/prosper/saffron-table/biryani", destination: customerSite + "/prosper/saffron-table/biryani" },
    ];
    return [
      ...(isStaging() ? customerRoutes.map(route => ({
        ...route, has: stagingHost, permanent: false,
      })) : []),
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
    const area = "/:area(frisco|prosper|mckinney|plano|celina|little-elm|allen|dallas|fort-worth|arlington|austin|round-rock|cedar-park|houston|katy|sugar-land|san-antonio|new-braunfels)";
    // P1a: query-gated fixture preview at the existing root, staging only.
    // Keep the legacy static homepage and deep links intact (S-2/S-3).

    return {
      beforeFiles: isStaging() ? [{source:"/nearby",destination:"/p1a-preview?nearby=1"},
        { source: "/", has: [{ type: "query", key: "p1a", value: "(?<fixture>taco|thali|biryani|scheduled|sold-out|closed|held|paused|single|area-frisco|area-prosper|area-last|motion|motion-fail|motion-paused|motion-sold|motion-closed|empty|menu-long)" }], destination: "/p1a-preview?fixture=:fixture" },
        {source:"/other-city/studio/:drop",destination:"/p1a-preview?area=other-city&restaurant=studio&drop=:drop"},
        {source:area+"/:restaurant/:drop",destination:"/p1a-preview?area=:area&restaurant=:restaurant&drop=:drop"},
        {source:area+"/:restaurant",destination:"/p1a-preview?area=:area&restaurant=:restaurant"},
        {source:area,destination:"/p1a-preview?area=:area"}] : [],
      afterFiles: [{ source: "/d/:id", destination: "/d" }],
      fallback: [],
    };
  },
};
