import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["better-sqlite3", "exceljs"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
