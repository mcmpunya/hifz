import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // type errors must fail the build: silent breakage is worse than a red CI
  reactStrictMode: true,
  allowedDevOrigins: ["hifz.alwadykitchen.biz"],
};

export default nextConfig;
