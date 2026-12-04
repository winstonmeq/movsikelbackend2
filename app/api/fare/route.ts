import { NextRequest } from 'next/server';
import { fail, okNoStore } from '@/lib/http';
import { bracketsWithRanges, calculateFare, findBracket, getFareConfig } from '@/lib/fare';

/**
 * Public fare endpoint for the mobile apps (no login needed).
 *
 *   GET /api/fare
 *     → current fare rules (rate card)
 *
 *   GET /api/fare?distanceMeters=2400&passengerCount=2[&fuelPrice=75]
 *     → rate card + `quote`, the suggested fare for that trip.
 *       fuelPrice is optional and only for previews; rides always use the
 *       admin-set fuel price.
 *
 * See docs/mobile-fare-api.md for the full contract.
 */
export async function GET(req: NextRequest) {
  try {
    const params = new URL(req.url).searchParams;
    const config = await getFareConfig();

    const data: Record<string, unknown> = {
      currency: 'PHP',
      activeFuelPrice: config.activeFuelPrice,
      baseDistanceMeters: config.baseDistanceMeters,
      roundUpSucceedingKm: config.roundUpSucceedingKm,
      activeBracket: findBracket(config.activeFuelPrice, config.fuelBrackets),
      fuelBrackets: bracketsWithRanges(config.fuelBrackets),
      updatedAt: config.updatedAt
    };

    if (params.has('distanceMeters')) {
      const distanceMeters = Number(params.get('distanceMeters'));
      const passengerCount = params.has('passengerCount') ? Number(params.get('passengerCount')) : 1;
      const fuelPrice = params.has('fuelPrice') ? Number(params.get('fuelPrice')) : null;

      if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
        return fail('distanceMeters must be a number of 0 or more');
      }
      if (!Number.isInteger(passengerCount) || passengerCount < 1) {
        return fail('passengerCount must be a whole number of 1 or more');
      }
      if (fuelPrice !== null && (!Number.isFinite(fuelPrice) || fuelPrice < 0)) {
        return fail('fuelPrice must be a number of 0 or more');
      }

      data.quote = {
        distanceMeters,
        ...calculateFare({ distanceMeters, passengerCount, fuelPrice }, config)
      };
    }

    return okNoStore(data);
  } catch (err: unknown) {
    return fail(err instanceof Error ? err.message : 'Could not load fare', 500);
  }
}
