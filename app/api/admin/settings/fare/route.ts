import { NextRequest } from 'next/server';
import { z } from 'zod';
import { fail, ok } from '@/lib/http';
import { withAdmin } from '@/lib/admin';
import { getFareConfig, saveFareConfig } from '@/lib/fare';

/**
 * Admin fare settings (dashboard → Pricing tab).
 *
 *   GET /api/admin/settings/fare   → current settings
 *   PUT /api/admin/settings/fare   → replace all settings (send the full object)
 */

const bracketSchema = z.object({
  minFuelPrice: z.number().min(0).max(1000),
  baseFare: z.number().min(0).max(1000),
  succeedingKmRate: z.number().min(0).max(1000)
});

const settingsSchema = z
  .object({
    activeFuelPrice: z.number().min(0).max(1000).nullable(), // null = use the standard rate
    baseDistanceMeters: z.number().int().min(0).max(10000),
    roundUpSucceedingKm: z.boolean(),
    fuelBrackets: z.array(bracketSchema).min(1, 'Add at least one fuel bracket.').max(10)
  })
  .refine(
    (s) => new Set(s.fuelBrackets.map((b) => b.minFuelPrice)).size === s.fuelBrackets.length,
    { message: 'Each fuel bracket must have a different minimum fuel price.' }
  );

export async function GET(req: NextRequest) {
  return withAdmin(req, async () => ok({ settings: await getFareConfig() }));
}

export async function PUT(req: NextRequest) {
  return withAdmin(req, async (admin) => {
    const raw = await req.json().catch(() => null);
    const parsed = settingsSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(parsed.error.issues.map((i) => i.message).join(' '), 400);
    }

    const settings = await saveFareConfig(
      { ...parsed.data, activeFuelPrice: parsed.data.activeFuelPrice ?? null },
      admin.sub
    );
    return ok({ settings });
  });
}
