import type { RideStatus, RideType } from '@/models/Ride';

export function transitionPredecessors(rideType: RideType, requested: RideStatus): RideStatus[] {
  switch (requested) {
    case 'arrived': return ['accepted']; // Shared rides complete on arrival.
    case 'in_progress': return rideType === 'book' ? ['arrived'] : [];
    case 'completed': return rideType === 'book' ? ['in_progress'] : ['accepted'];
    case 'cancelled': return ['accepted', 'arrived'];
    default: return [];
  }
}
