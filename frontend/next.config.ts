import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

function buildConnectSrc(): string {
  const sources = new Set<string>(["'self'"]);
  if (!isProd) {
    sources.add("http://localhost:8000");
    sources.add("http://127.0.0.1:8000");
    sources.add("ws://localhost:3001");
    sources.add("ws://127.0.0.1:3001");
  }
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (apiUrl) {
    try {
      sources.add(new URL(apiUrl).origin);
    } catch {
      // Ignore malformed build-time URL; fallback remains 'self'
    }
  }
  return Array.from(sources).join(" ");
}

// Note: Next.js injects inline bootstrap scripts unless dynamic per-request nonces are enabled;
// 'unsafe-eval' is restricted strictly to development (Fast Refresh).
const scriptSrc = isProd ? "'self' 'unsafe-inline'" : "'self' 'unsafe-inline' 'unsafe-eval'";

const nextConfig: NextConfig = {
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
  ],
  async headers() {
    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
      {
        key: "Content-Security-Policy",
        value: `default-src 'self'; script-src ${scriptSrc}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src ${buildConnectSrc()}; font-src 'self' data:; frame-ancestors 'none'`,
      },
    ];
    if (isProd) {
      securityHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains",
      });
    }
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
