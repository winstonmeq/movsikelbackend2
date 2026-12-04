import { NextRequest, NextResponse } from 'next/server';

export function middleware(request: NextRequest) {
  const origin = request.headers.get('origin');
  const allowed = (process.env.CORS_ORIGIN || 'https://movsikel.com').split(',').map(s => s.trim()).filter(s => s && s !== '*');
  const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' });
  if (origin && allowed.includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    headers.set('Access-Control-Max-Age', '86400');
  }
  if (request.method === 'OPTIONS') return new NextResponse(null, { status: origin && !allowed.includes(origin) ? 403 : 204, headers });
  const response = NextResponse.next();
  headers.forEach((value, key) => response.headers.set(key, value));
  return response;
}
export const config = { matcher: '/api/:path*' };
