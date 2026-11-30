import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The self-hosted server (Oracle Cloud) runs a build that carries its own
  // dependencies: `.next/standalone` with a small `server.js`. Only the
  // workflow that deploys there sets this; Hostinger and Vercel build
  // without it, exactly as before (docs/architecture/configuration-and-deployment.md).
  output: process.env.BUILD_OUTPUT === "standalone" ? "standalone" : undefined,
  reactStrictMode: true,
  poweredByHeader: false,
  // Links are checked against the routes that exist (see src/lib/routes.ts).
  typedRoutes: true,
  // Product and category pictures come from the API as ready-made WebP
  // variants under immutable addresses. They are shown with a plain <img>,
  // so the Next.js image optimizer is not involved.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          // The panel is a private tool: no search engine may list it.
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          // Ignored on plain http (local development).
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          {
            key: "Permissions-Policy",
            value:
              "camera=(), microphone=(), geolocation=(), browsing-topics=()",
          },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ],
      },
      {
        // The logo and the feather are on every page and change rarely:
        // a day without asking, a week of showing the kept copy while
        // asking again. Their names carry no hash, so not "immutable".
        source: "/brand/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
