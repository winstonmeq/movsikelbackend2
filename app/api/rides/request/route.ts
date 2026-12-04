import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { connectDb } from '@/lib/db';
import { requireActiveUser, statusForAuthError } from '@/lib/account';
import { fail, ok } from '@/lib/http';
import { isValidLatLng } from '@/lib/geo';
import { onlineDriverFilter } from '@/lib/account';
import { emitToUsers } from '@/lib/realtime';
import { startDispatch, buildDispatchQueueWithExpansion, dispatchSearchRadiusMeters } from '@/lib/dispatch';
import '@/lib/dispatchWorker'; // self-starts the background progression timer (VPS)
import { User } from '@/models/User';
import { Ride } from '@/models/Ride';
import { calculateFare, getFareConfig } from '@/lib/fare';
import { findRoadRoute, RoutingError } from '@/lib/routing';
import { applyLandmarkToLocation } from '@/lib/landmarks';

import { withLogger } from '@/lib/logger';

const locSchema = z.object({
  label: z.string().optional(),
  name: z.string().optional(),
  placeId: z.string().optional(),
  address: z.string().min(1),
  lat: z.number(),
  lng: z.number()
});

const schema = z.object({
  pickup: locSchema,
  destination: locSchema,
  rideType: z.enum(['shared', 'book']).default('book'),
  offeredFare: z.number().positive().optional(),
  passengerCount: z.number().int().min(1, 'Number of passengers must be at least 1.').optional(),
  passengerNote: z.string().trim().max(200).optional(),
  distanceMeters: z.number().nonnegative().optional(),
  durationSeconds: z.number().nonnegative().optional(),
  searchRadiusMeters: z.number().min(100).max(50000).optional()
});

function cleanMoney(value: number) {
  return Math.round(value * 100) / 100;
}

async function findNearbyRealDrivers(pickup: { lat: number; lng: number }, radiusMeters: number) {
  return User.find({
    role: 'driver',
    ...onlineDriverFilter(),
    currentLocation: {
      $near: {
        $geometry: { type: 'Point', coordinates: [pickup.lng, pickup.lat] },
        $maxDistance: radiusMeters
      }
    }
  })
    .select('name phone vehicleType plateNumber tricycleNumber currentLocation heading')
    .limit(10);
}

async function findAnyOnlineRealDrivers() {
  return User.find({
    role: 'driver',
    ...onlineDriverFilter(),
    currentLocation: { $exists: true }
  })
    .select('name phone vehicleType plateNumber tricycleNumber currentLocation heading')
    .sort({ updatedAt: -1 })
    .limit(10);
}

export const POST = withLogger(async function POST(req: NextRequest) {
  try {
    await connectDb();
    let auth;
    try {
      ({ auth } = await requireActiveUser(req));
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Unauthorized', statusForAuthError(err));
    }
    if (auth.role !== 'passenger') return fail('Only passengers can request rides', 403);

    const body = schema.parse(await req.json());
    if (!isValidLatLng(body.pickup) || !isValidLatLng(body.destination)) {
      return fail('Invalid pickup or destination coordinates');
    }

    const radiusMeters = body.searchRadiusMeters || dispatchSearchRadiusMeters();

    // The dispatch QUEUE (who actually gets offered the ride) is built from the
    // SAME Redis-first source as every later dispatch stage, so the initial offer
    // wave can't drift from the live presence set. This is the fast path: an
    // in-memory Redis read + a single Mongo eligibility check, no $near.
    let candidateDriverIds = await buildDispatchQueueWithExpansion(body.pickup, radiusMeters, [], body.destination);

    // The `nearbyDrivers` payload below is COSMETIC only (the passenger's "X
    // drivers nearby" hint + initial markers). It can stay on Mongo $near; it
    // does not drive who is offered the ride.
    const driversForRequest = [...(await findNearbyRealDrivers(body.pickup, radiusMeters))];
    let searchExpanded = false;

    // Escape hatch: if nobody is within radius, optionally widen to ALL online
    // drivers. Applies to BOTH the offer queue and the cosmetic payload so the
    // ride can still be matched outside the normal radius.
    if (
      candidateDriverIds.length === 0 &&
      String(process.env.DISPATCH_ALL_ONLINE_DRIVERS_IF_NONE_NEARBY || 'false').toLowerCase() === 'true'
    ) {
      const onlineDrivers = await findAnyOnlineRealDrivers();
      driversForRequest.push(...onlineDrivers);
      candidateDriverIds = onlineDrivers.map((d) => d._id as mongoose.Types.ObjectId);
      searchExpanded = onlineDrivers.length > 0;
    }

    if (body.rideType === 'book' && (!body.offeredFare || body.offeredFare <= 0)) {
      return fail('Fare offer is required for Booking Ride.');
    }
    if (!body.passengerCount || body.passengerCount < 1) {
      return fail('Number of passengers is required (at least 1).');
    }
    const offeredFare = body.rideType === 'book' && body.offeredFare ? cleanMoney(body.offeredFare) : undefined;
    const passengerCount = body.passengerCount;

    // Booking distances are recomputed from coordinates on the server; never
    // trust a client-provided distance for the authoritative fare estimate.
    const roadRoute = body.rideType === 'book'
      ? await findRoadRoute(body.pickup, body.destination) : null;
    const distanceMeters = roadRoute?.distanceMeters ?? body.distanceMeters ?? 0;
    const durationSeconds = roadRoute?.durationSeconds ?? body.durationSeconds;

    // Suggested fare from the admin-set fare rules (see lib/fare.ts).
    const fareBreakdown = calculateFare(
      { distanceMeters, passengerCount },
      await getFareConfig()
    );
    const fareEstimate = fareBreakdown.totalFare;

    const dispatchQueue = candidateDriverIds;

    const [resolvedPickup, resolvedDestination] = await Promise.all([
      applyLandmarkToLocation(body.pickup),
      applyLandmarkToLocation(body.destination)
    ]);

    const ride = await Ride.create({
      passengerId: new mongoose.Types.ObjectId(auth.sub),
      pickup: resolvedPickup,
      destination: resolvedDestination,
      status: 'requested',
      rideType: body.rideType,
      passengerCount,
      passengerNote: body.passengerNote || undefined,
      fareEstimate,
      fareBreakdown,
      offeredFare,
      distanceMeters,
      durationSeconds,
      routeSource: roadRoute?.source,
      graphVersion: roadRoute?.graphVersion,
      candidateDriverIds: [],
      dispatchQueue,
      dispatchIndex: 0,
      currentOfferDriverIds: [],
      dispatchMetrics: {
        dispatchStartedAt: new Date(),
        dispatchStageCount: 0,
        offeredDriverCount: 0
      }
    });

    // Offer to the first batch (or mark no_drivers if the queue is empty).
    const dispatched = await startDispatch(String(ride._id));
    const offeredRide = dispatched || ride;

    const payload = {
      ride: offeredRide,
      passenger: { id: auth.sub, name: auth.name, phone: auth.phone },
      nearbyDrivers: driversForRequest,
      searchExpanded
    };

    // startDispatch already notified the currently-offered drivers; this keeps
    // the richer payload (passenger info) flowing to them too.
    const offeredNow = (offeredRide as any).currentOfferDriverIds || [];
    if (offeredNow.length > 0) {
      emitToUsers(offeredNow.map(String), 'ride:request', payload);
    }

    return ok(
      {
        ride: offeredRide,
        notifiedDrivers: offeredNow.length,
        searchExpanded
      },
      201
    );
  } catch (err: unknown) {
    return fail(err instanceof Error ? err.message : 'Ride request failed', err instanceof RoutingError ? err.status : 400);
  }
});
