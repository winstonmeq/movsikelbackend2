import type { NextRequest } from 'next/server';
import { getAuthUser } from './auth';
import { fail, tooManyRequests } from './http';
import { rateLimit } from './rateLimit';

export async function guardPlacesRequest(req: NextRequest) {
  let auth;
  try { auth = await getAuthUser(req); } catch { return fail('Authentication required', 401); }
  const budget = await rateLimit(`places-user:${auth.sub}`, 60, 60);
  return budget.allowed ? null : tooManyRequests('Too many map searches. Please wait.', budget.retryAfterSeconds);
}
