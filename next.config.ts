import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 開發時讓區網其他裝置（手機、桌電）連進來，例如 DEV_ALLOWED_ORIGINS=192.168.1.195
  allowedDevOrigins: process.env.DEV_ALLOWED_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean),
};

export default nextConfig;
