import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
    ] }];
  },
  outputFileTracingIncludes: {
    '/api/admin/roads': ['./data/routing/kidapawan.graph.json'],
    '/api/directions': ['./data/routing/kidapawan.graph.json'],
    '/api/rides/request': ['./data/routing/kidapawan.graph.json']
  }
};

export default nextConfig;
