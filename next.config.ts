import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server in .next/standalone (copy public/ and .next/static next to it; see DEPLOY.md).
  output: "standalone",
  poweredByHeader: false,
  // Product photos use plain <img> (uploads are served by /api/media), so next/image only
  // handles our own files and needs no remotePatterns.
  experimental: {
    // Form uploads (staff profile photos) are up to 5 MB; the default limit is 1 MB.
    serverActions: { bodySizeLimit: "6mb" },
  },
};

export default nextConfig;
