import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    // Voor de melding dat er een nieuwe versie is (zie /api/version).
    NEXT_PUBLIC_APP_VERSION: process.env.VERCEL_GIT_COMMIT_SHA ?? "",
  },
};

export default nextConfig;
