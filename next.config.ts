import path from 'path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // 显式指定 workspace root，避免上级目录的 lockfile 干扰 Next.js 的根推断
  turbopack: { root: path.resolve(__dirname) },
  allowedDevOrigins: ['*.dev.coze.site'],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*',
        pathname: '/**',
      },
    ],
  },
};

export default nextConfig;
