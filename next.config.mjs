/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  reactStrictMode: true,
  // Jobs became Discover (Phase 1a). Keep old links and bookmarks working.
  async redirects() {
    return [{ source: "/jobs", destination: "/discover", permanent: false }];
  },
  // OAuth discovery for MCP connectors (RFC 8414 / RFC 9728) lives under /api/oauth.
  async rewrites() {
    return [
      { source: "/.well-known/oauth-authorization-server", destination: "/api/oauth/metadata" },
      { source: "/.well-known/oauth-authorization-server/:path*", destination: "/api/oauth/metadata" },
      { source: "/.well-known/oauth-protected-resource", destination: "/api/oauth/resource" },
      { source: "/.well-known/oauth-protected-resource/:path*", destination: "/api/oauth/resource" },
    ];
  },
  // Ensure the service worker and generated icons are served with correct MIME types.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        // Force a fresh load for every visitor: never cache the app's HTML, so
        // a deploy always shows up on the next page load (no stale shell).
        source: "/((?!api|_next|sw\\.js|favicon|icon-|manifest\\.webmanifest|android-chrome).*)",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, max-age=0, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
