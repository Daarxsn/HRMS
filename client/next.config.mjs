/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ['127.0.0.1', '127.0.0.1:3000', 'localhost', 'localhost:3000'],
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination:
          process.env.NODE_ENV === 'development'
            ? `${process.env.INTERNAL_API_ORIGIN || 'http://127.0.0.1:3001'}/api/:path*`
            : '/api/:path*',
      },
    ];
  },
};

export default nextConfig;
