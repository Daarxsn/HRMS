/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ['127.0.0.1', '127.0.0.1:3000', 'localhost', 'localhost:3000'],
  env: {
    NEXT_PUBLIC_GOOGLE_CLIENT_ID: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '',
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || process.env.VITE_API_URL || '',
    VITE_GOOGLE_CLIENT_ID: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '',
    VITE_API_URL: process.env.NEXT_PUBLIC_API_URL || process.env.VITE_API_URL || '',
    // Whose copy this is (src/lib/company.ts).
    COMPANY_KEY: process.env.COMPANY_KEY || '',
    COMPANY_NAME: process.env.COMPANY_NAME || '',
    COMPANY_SHORT_NAME: process.env.COMPANY_SHORT_NAME || '',
    COMPANY_REPORT_NAME: process.env.COMPANY_REPORT_NAME || '',
    COMPANY_CITY: process.env.COMPANY_CITY || '',
    COMPANY_COLOUR: process.env.COMPANY_COLOUR || '',
    COMPANY_HIGHLIGHT: process.env.COMPANY_HIGHLIGHT || '',
    COMPANY_TIME_ZONE: process.env.COMPANY_TIME_ZONE || '',
  },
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
