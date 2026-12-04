import mongoose from 'mongoose';

/**
 * Tricycle fare settings, edited by admins in the dashboard's Pricing tab.
 *
 * There is only ever ONE document (key: 'default'). Until an admin saves the
 * Pricing tab, no document exists and the defaults in lib/fare.ts are used.
 * See lib/fare.ts for how these values turn into a fare.
 */
export interface IFuelBracket {
  /** This bracket applies when the fuel price is at or above this value (PHP/L). */
  minFuelPrice: number;
  /** Fare for the first `baseDistanceMeters` of the trip (PHP). */
  baseFare: number;
  /** Fare for each additional km after the base distance (PHP). */
  succeedingKmRate: number;
}

export interface IFareSettings {
  key: string;
  /**
   * Optional. The fuel price the city currently uses to pick a bracket (PHP/L).
   * null = no fuel price set → the standard rate (lowest bracket, ₱15 + ₱2/km) is used.
   */
  activeFuelPrice: number | null;
  /** Distance covered by the base fare, in meters (1000 = first 1 km). */
  baseDistanceMeters: number;
  /** true = any part of an extra km is charged as a full km (standard taripa). */
  roundUpSucceedingKm: boolean;
  fuelBrackets: IFuelBracket[];
  updatedBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const fuelBracketSchema = new mongoose.Schema<IFuelBracket>(
  {
    minFuelPrice: { type: Number, required: true, min: 0 },
    baseFare: { type: Number, required: true, min: 0 },
    succeedingKmRate: { type: Number, required: true, min: 0 }
  },
  { _id: false }
);

const fareSettingsSchema = new mongoose.Schema<IFareSettings>(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    activeFuelPrice: { type: Number, min: 0, default: null },
    baseDistanceMeters: { type: Number, required: true, min: 0 },
    roundUpSucceedingKm: { type: Boolean, required: true },
    fuelBrackets: { type: [fuelBracketSchema], required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

export const FareSettings =
  (mongoose.models.FareSettings as mongoose.Model<IFareSettings>) ||
  mongoose.model<IFareSettings>('FareSettings', fareSettingsSchema);
