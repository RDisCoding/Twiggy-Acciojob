/**
 * Delivery ETA, as defined by the brief and the dataset README:
 *
 *   travel_minutes = ceil(haversine_km(user, restaurant) / RIDER_SPEED_KMPH * 60)
 *   dish ETA       = dish.prep_minutes + travel_minutes
 *   order ETA      = max(prep_minutes of the items) + travel_minutes
 *
 * Deterministic on purpose: no randomness, no time-of-day multiplier, so anyone can recompute it.
 */

export const RIDER_SPEED_KMPH = 20;

export type LatLng = { lat: number; lng: number };

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function travelMinutes(distanceKm: number): number {
  return Math.ceil((distanceKm / RIDER_SPEED_KMPH) * 60);
}

export type EtaBreakdown = { eta_minutes: number; prep_minutes: number; travel_minutes: number; distance_km: number };

export function computeEta(prepMinutes: number, from: LatLng, to: LatLng): EtaBreakdown {
  const distance = haversineKm(from, to);
  const travel = travelMinutes(distance);
  return {
    eta_minutes: prepMinutes + travel,
    prep_minutes: prepMinutes,
    travel_minutes: travel,
    distance_km: Math.round(distance * 10) / 10,
  };
}
