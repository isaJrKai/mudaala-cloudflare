import type { NextConfig } from "next";

// Security headers. The nonce-bearing CSP and matching frame headers are
// generated per request in proxy.ts so runtime deployment vars are respected.

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), payment=()" },
]

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: [
    "@prisma/client",
    ".prisma/client",
    "pg",
    "pg-cloudflare",
  ],
  outputFileTracingIncludes: {
    "**/*": [
      "./node_modules/pg-cloudflare/dist/**",
      "./node_modules/pg-cloudflare/esm/**",
    ],
  },
  turbopack: {
    rules: {
      '*.md': {
        condition: { not: 'foreign' },
        type: 'text',
      },
    },
  },
  devIndicators: false,
  // Cloudflare sandbox previews are served from this development origin family.
  allowedDevOrigins: ["*.space-z.ai"],
  typescript: { ignoreBuildErrors: false },
  reactStrictMode: false,
  experimental: { authInterrupts: true },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
