/** @type {import('next').NextConfig} */
export default {
  // `/d/:id` is served by the static shell at /d (see app/d/page.tsx): no per-request server function.
  async rewrites() {
    return [{ source: "/d/:id", destination: "/d" }];
  },
};
