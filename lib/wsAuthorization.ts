import { jwtVerify } from 'jose';
import mongoose from 'mongoose';
import { Ride } from '../models/Ride';
import { User } from '../models/User';

const encoder = new TextEncoder();
function getSecret() {
  const JWT_SECRET = process.env.JWT_SECRET;
  if (!JWT_SECRET) throw new Error('Missing JWT_SECRET');
  return encoder.encode(JWT_SECRET);
}

export async function verifyAuthToken(token: string) {
  const { payload } = await jwtVerify(token, getSecret(), { algorithms: ['HS256'] });
  if (!payload.sub || !mongoose.isValidObjectId(payload.sub) || !payload.exp) {
    throw new Error('Invalid token');
  }
  const user = await User.findById(payload.sub).select('status').lean();
  if (!user || user.status !== 'active') throw new Error('Account unavailable');
  return payload;
}

export async function authorizeRide(token: string, rideId: string) {
  const auth = await verifyAuthToken(token);
  if (!mongoose.isValidObjectId(rideId)) throw new Error('Invalid ride');
  const ride = await Ride.exists({
    _id: rideId,
    $or: [{ passengerId: auth.sub }, { driverId: auth.sub }]
  });
  if (!ride) throw new Error('Forbidden');
}

