/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  experimental: {
    serverComponentsExternalPackages: ["mongoose", "bcryptjs", "jsonwebtoken"],
    outputFileTracingExcludes: {
      "*": [
        "node_modules/ffmpeg-static/**",
        "node_modules/node-media-server/**",
        "stream_runtime/**",
      ],
    },
  },
  webpack: (config) => {
    config.externals = config.externals || [];
    return config;
  },
};

module.exports = nextConfig;
