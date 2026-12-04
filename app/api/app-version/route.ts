import { NextRequest } from 'next/server';
import { fail, okNoStore } from '@/lib/http';

import { minimumBuild } from '@/lib/appVersion';
export async function GET(req: NextRequest) {
  const app=req.nextUrl.searchParams.get('app');
  if(app !== 'passenger' && app !== 'driver') return fail('Invalid app',400);
  try { return okNoStore({app, minBuild: minimumBuild(app)}); }
  catch { return fail('Version check temporarily unavailable',503); }
}
