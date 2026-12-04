import mongoose from 'mongoose';
import { connectDb } from '@/lib/db';
import { FareSettings, type IFuelBracket } from '@/models/FareSettings';

/**
 * Tricycle fare computation — Kidapawan City Ordinance No. 1347 s. 2022.
 *
 *   farePerPassenger = baseFare + extraKm × succeedingKmRate
 *   totalFare        = farePerPassenger × passengerCount
 *
 * - baseFare covers the first 1 km (baseDistanceMeters).
 * - extraKm is the distance after that, rounded UP to whole km
 *   (e.g. 2.4 km trip → 1.4 km extra → 2 km billed).
 * - baseFare and succeedingKmRate come from the fuel price bracket that
 *   matches the admin-set activeFuelPrice. The fuel price is OPTIONAL: when it
 *   is not set, the standard rate (the lowest bracket: ₱15 + ₱2/km) is used.
 *
 * The fare is a SUGGESTION shown to the passenger; they can still offer any
 * amount (Ride.offeredFare).
 */

export type FareConfig = {
  /** null = no fuel price set → standard rate (lowest bracket). */
  activeFuelPrice: number | null;
  baseDistanceMeters: number;
  roundUpSucceedingKm: boolean;
  fuelBrackets: IFuelBracket[];
  updatedAt: Date | null;
};

/** Used until an admin saves the Pricing tab for the first time. */
export const DEFAULT_FARE_CONFIG: FareConfig = {
  activeFuelPrice: null,
  baseDistanceMeters: 1000,
  roundUpSucceedingKm: true,
  fuelBrackets: [
    { minFuelPrice: 0, baseFare: 15, succeedingKmRate: 2 },
    { minFuelPrice: 71, baseFare: 16, succeedingKmRate: 2.5 },
    { minFuelPrice: 81, baseFare: 17, succeedingKmRate: 3 }
  ],
  updatedAt: null
};

/** Current fare settings from the database (or the defaults if never saved). */
export async function getFareConfig(): Promise<FareConfig> {
  await connectDb();
  const saved = await FareSettings.findOne({ key: 'default' }).lean();
  if (!saved) return DEFAULT_FARE_CONFIG;

  return {
    activeFuelPrice: saved.activeFuelPrice ?? null,
    baseDistanceMeters: saved.baseDistanceMeters,
    roundUpSucceedingKm: saved.roundUpSucceedingKm,
    fuelBrackets: saved.fuelBrackets.map((b) => ({
      minFuelPrice: b.minFuelPrice,
      baseFare: b.baseFare,
      succeedingKmRate: b.succeedingKmRate
    })),
    updatedAt: saved.updatedAt
  };
}

/** Saves the fare settings (creates the single settings document if needed). */
export async function saveFareConfig(
  config: Omit<FareConfig, 'updatedAt'>,
  adminId: string
): Promise<FareConfig> {
  await connectDb();
  await FareSettings.findOneAndUpdate(
    { key: 'default' },
    {
      $set: {
        ...config,
        fuelBrackets: sortBrackets(config.fuelBrackets),
        updatedBy: new mongoose.Types.ObjectId(adminId)
      }
    },
    { upsert: true }
  );
  return getFareConfig();
}

function sortBrackets(brackets: IFuelBracket[]) {
  return [...brackets].sort((a, b) => a.minFuelPrice - b.minFuelPrice);
}

/**
 * The bracket for a fuel price: the highest bracket whose minFuelPrice is at or
 * below the price. No fuel price (null), or a price below every bracket, uses
 * the lowest bracket — the standard rate.
 */
export function findBracket(fuelPrice: number | null, brackets: IFuelBracket[]): IFuelBracket {
  const sorted = sortBrackets(brackets);
  let match = sorted[0];
  if (fuelPrice == null) return match;
  for (const bracket of sorted) {
    if (fuelPrice >= bracket.minFuelPrice) match = bracket;
  }
  return match;
}

/** Bracket list with a display-only maxFuelPrice (null = no upper limit). */
export function bracketsWithRanges(brackets: IFuelBracket[]) {
  const sorted = sortBrackets(brackets);
  return sorted.map((bracket, i) => ({
    ...bracket,
    maxFuelPrice: i < sorted.length - 1 ? roundMoney(sorted[i + 1].minFuelPrice - 0.01) : null
  }));
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

export type FareQuote = {
  /** null = no fuel price was set, so the standard rate was used. */
  appliedFuelPrice: number | null;
  isCustomFuelUsed: boolean;
  baseFare: number;
  baseDistanceMeters: number;
  billableExtraKm: number;
  succeedingKmRate: number;
  perPassengerFare: number;
  passengerCount: number;
  totalFare: number;
};

/**
 * Computes the fare for a trip.
 * `fuelPrice` is optional and only used for "what if" previews; rides always
 * use the admin-set activeFuelPrice.
 */
export function calculateFare(
  input: { distanceMeters: number; passengerCount?: number; fuelPrice?: number | null },
  config: FareConfig
): FareQuote {
  const isCustomFuelUsed = input.fuelPrice != null;
  const fuelPrice = isCustomFuelUsed ? Number(input.fuelPrice) : config.activeFuelPrice; // may be null
  const bracket = findBracket(fuelPrice, config.fuelBrackets);

  // Work in whole meters to avoid floating point surprises (e.g. 2.0000001 km).
  const extraMeters = Math.max(0, Math.round(input.distanceMeters) - config.baseDistanceMeters);
  const billableExtraKm = config.roundUpSucceedingKm
    ? Math.ceil(extraMeters / 1000)
    : extraMeters / 1000;

  const passengerCount = Math.max(1, Math.floor(input.passengerCount ?? 1));
  const perPassengerFare = roundMoney(bracket.baseFare + billableExtraKm * bracket.succeedingKmRate);

  return {
    appliedFuelPrice: fuelPrice,
    isCustomFuelUsed,
    baseFare: bracket.baseFare,
    baseDistanceMeters: config.baseDistanceMeters,
    billableExtraKm,
    succeedingKmRate: bracket.succeedingKmRate,
    perPassengerFare,
    passengerCount,
    totalFare: roundMoney(perPassengerFare * passengerCount)
  };
}
