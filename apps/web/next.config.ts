import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/*": ["../../docs/*.csv", "../../docs/*.txt", "./prisma/data/breeds.csv", "./prisma/data/breed_color_*.csv"],
  },
};

export default nextConfig;
