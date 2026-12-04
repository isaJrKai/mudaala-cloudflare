import type { NextConfig } from "next";

// Security headers. The nonce-bearing CSP is generated per request in proxy.ts
// and forwarded to Next.js so framework scripts can receive the nonce.
const frameAncestors = process.env.FRAME_ANCESTORS ?? "'self'"
const xFrameOptions =
  frameAncestors.trim() === "'none'" ? "DENY" : frameAncestors.trim() === "'self'" ? "SAMEORIGIN" : undefined

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), payment=()" },
  ...(xFrameOptions ? [{ key: "X-Frame-Options", value: xFrameOptions }] : []),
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
  devIndicators: false,
  typescript: { ignoreBuildErrors: false },
  reactStrictMode: false,
  experimental: { authInterrupts: true },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
