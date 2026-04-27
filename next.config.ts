import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            // unsafe-eval is needed by Turbopack in dev for source maps only
            value: isDev
              ? "script-src 'self' 'unsafe-eval' 'unsafe-inline';"
              : "script-src 'self';",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
