import { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { fail, okNoStore, tooManyRequests } from '@/lib/http';
import { rateLimit } from '@/lib/rateLimit';
import { findRoadRoute, RoutingError } from '@/lib/routing';

export const runtime = 'nodejs';
const coordinate = z.string().min(1).transform(Number).pipe(z.number().finite());
const schema = z.object({
  originLat: coordinate.pipe(z.number().min(-90).max(90)),
  originLng: coordinate.pipe(z.number().min(-180).max(180)),
  destinationLat: coordinate.pipe(z.number().min(-90).max(90)),
  destinationLng: coordinate.pipe(z.number().min(-180).max(180))
});
export async function GET(req: NextRequest) {
  let auth;
  try { auth = await getAuthUser(req); } catch { return fail('Authentication required',401); }
  const parsed=schema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if(!parsed.success) return fail('Valid originLat, originLng, destinationLat and destinationLng are required.',400);
  const limit=await rateLimit(`directions:${auth.sub}`,30,60);
  if(!limit.allowed) return tooManyRequests('Please wait before requesting another route.',limit.retryAfterSeconds);
  try {
    const p=parsed.data;
    const route=await findRoadRoute({lat:p.originLat,lng:p.originLng},{lat:p.destinationLat,lng:p.destinationLng});
    return okNoStore({route});
  } catch(error) {
    if(error instanceof RoutingError) return fail(error.message,error.status);
    console.error('[directions]',error);
    return fail('Road routing is temporarily unavailable.',503);
  }
}
